import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { fetchSnapTradePortfolio, type SnapTradeAccount, type SnapTradeHolding } from './snaptrade';
import { ASSET_TYPES, type AssetType, type Holding, type ManualHoldingInput } from './types';

// Two sources of holdings, never sample data:
// - live: the linked brokerage via SnapTrade (Flask /api/snaptrade/portfolio), fetched on launch and on refresh
// - manual: positions the person typed in, saved on this device in AsyncStorage

const MANUAL_KEY = 'finai_manual_holdings_v2';
// Older versions stored sample data (and a copy of live holdings) here, plus a fake "connected" toggle map.
const LEGACY_HOLDINGS_KEY = 'finai_holdings_v1';
const LEGACY_CONNECTIONS_KEY = 'finai_connections_v1';

/** The sample portfolio older builds seeded, by id → symbol. Dropped on load so fake positions don't linger. */
const LEGACY_SAMPLE: Record<string, string> = { '1': 'AAPL', '2': 'TSLA', '3': 'BTC', '4': 'ETH', '5': 'SPY', '6': 'MSFT', '7': 'NVDA' };

/**
 * 'loading'       first fetch in flight
 * 'connected'     SnapTrade answered with at least one account
 * 'no-accounts'   SnapTrade answered but nothing is linked
 * 'unavailable'   the server answered but SnapTrade isn't set up / errored
 * 'offline'       the FIN/AI server couldn't be reached
 */
export type LiveStatus = 'loading' | 'connected' | 'no-accounts' | 'unavailable' | 'offline';

type StoreValue = {
  /** Everything to show: live holdings, plus manual ones that don't duplicate a live position. */
  holdings: Holding[];
  manualHoldings: Holding[];
  liveHoldings: Holding[];
  liveAccounts: SnapTradeAccount[];
  /** Brokerage total in CAD (includes cash inside investment accounts), or null if not connected. */
  liveAccountValue: number | null;
  liveStatus: LiveStatus;
  /** Set when the most recent refresh failed (status may still be 'connected' from an earlier sync). */
  liveError: 'offline' | 'unavailable' | null;
  /** When SnapTrade last returned data successfully. */
  lastSyncAt: number | null;
  /** True while a refresh is running (including background refreshes after the first load). */
  liveLoading: boolean;
  /** Manual holdings have been read from storage. */
  loaded: boolean;
  refreshLive: () => Promise<void>;
  addHolding: (holding: ManualHoldingInput) => void;
  removeHolding: (id: string) => void;
  clearManualHoldings: () => void;
};

const StoreContext = createContext<StoreValue | null>(null);

function normalizeKind(kind: unknown): AssetType {
  const text = String(kind ?? '').toLowerCase();
  if ((ASSET_TYPES as readonly string[]).includes(text)) return text as AssetType;
  if (text.includes('etf') || text.includes('fund')) return 'etf';
  if (text.includes('crypto')) return 'crypto';
  if (text.includes('bond') || text.includes('fixed')) return 'bond';
  if (text.includes('cash')) return 'cash';
  if (text.includes('equity') || text.includes('stock') || text === 'cs') return 'stock';
  // SnapTrade often reports a generic "asset"; don't pretend we know what it is.
  return 'other';
}

function toLiveHolding(h: SnapTradeHolding): Holding | null {
  const quantity = Number(h.quantity);
  const value = Number(h.value);
  const price = Number(h.price);
  if (!h.symbol || !Number.isFinite(quantity) || quantity <= 0 || !Number.isFinite(value) || value <= 0) return null;
  return {
    id: `live:${h.id}`,
    symbol: String(h.symbol).toUpperCase(),
    name: h.name || h.symbol,
    quantity,
    entry: null, // SnapTrade's portfolio endpoint doesn't report cost basis
    platform: h.platform || 'Linked brokerage',
    type: normalizeKind(h.kind),
    source: 'snaptrade',
    live: {
      price: Number.isFinite(price) && price > 0 ? price : value / quantity,
      value,
      currency: (h.currency || 'CAD').toUpperCase(),
      accountId: h.accountId,
      accountType: h.accountType ?? 'UNKNOWN',
    },
  };
}

/** Parse stored manual holdings defensively, dropping legacy sample rows and stale copies of live data. */
function parseManual(raw: string | null): Holding[] {
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const out: Holding[] = [];
  for (const item of parsed) {
    if (!item || typeof item !== 'object') continue;
    const h = item as Partial<Holding>;
    const id = String(h.id ?? '');
    const symbol = String(h.symbol ?? '').trim().toUpperCase();
    if (!id || !symbol) continue;
    if (LEGACY_SAMPLE[id] === symbol) continue; // sample position from an older build
    if (id.startsWith('account-') || id.startsWith('live:') || h.source === 'snaptrade') continue; // cached live data
    const quantity = Number(h.quantity);
    const entry = Number(h.entry);
    if (!Number.isFinite(quantity) || quantity <= 0 || !Number.isFinite(entry) || entry <= 0) continue;
    out.push({
      id,
      symbol,
      name: String(h.name || symbol),
      quantity,
      entry,
      platform: String(h.platform || 'Other'),
      type: (ASSET_TYPES as readonly string[]).includes(String(h.type)) ? (h.type as AssetType) : 'other',
      source: 'manual',
    });
  }
  return out;
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [manualHoldings, setManualHoldings] = useState<Holding[]>([]);
  const [liveHoldings, setLiveHoldings] = useState<Holding[]>([]);
  const [liveAccounts, setLiveAccounts] = useState<SnapTradeAccount[]>([]);
  const [liveAccountValue, setLiveAccountValue] = useState<number | null>(null);
  const [liveStatus, setLiveStatus] = useState<LiveStatus>('loading');
  const [lastSyncAt, setLastSyncAt] = useState<number | null>(null);
  const [liveLoading, setLiveLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [liveError, setLiveError] = useState<'offline' | 'unavailable' | null>(null);
  const inFlight = useRef<Promise<void> | null>(null);
  const hasSynced = useRef(false);
  // Only write back to storage once we've read it, so a failed read can't wipe saved holdings.
  const canPersist = useRef(false);

  useEffect(() => {
    (async () => {
      try {
        const [current, legacy] = await Promise.all([AsyncStorage.getItem(MANUAL_KEY), AsyncStorage.getItem(LEGACY_HOLDINGS_KEY)]);
        // Prefer the current key; migrate genuine manual holdings from the old one exactly once.
        const manual = parseManual(current ?? legacy);
        setManualHoldings((prev) => [...prev, ...manual]); // keep anything added before storage finished loading
        canPersist.current = true;
        if (legacy !== null) await AsyncStorage.setItem(MANUAL_KEY, JSON.stringify(manual));
        await AsyncStorage.multiRemove([LEGACY_HOLDINGS_KEY, LEGACY_CONNECTIONS_KEY]);
      } catch {
        // Storage unavailable: start empty rather than showing anything made up.
      } finally {
        setLoaded(true);
      }
    })();
  }, []);

  useEffect(() => {
    if (loaded && canPersist.current) AsyncStorage.setItem(MANUAL_KEY, JSON.stringify(manualHoldings)).catch(() => {});
  }, [manualHoldings, loaded]);

  const refreshLive = useCallback(() => {
    if (inFlight.current) return inFlight.current;
    const run = (async () => {
      setLiveLoading(true);
      const result = await fetchSnapTradePortfolio();
      if (result.ok) {
        const accounts = result.data.accounts.filter((a) => Number.isFinite(a.balance) && a.balance > 0);
        setLiveAccounts(accounts);
        setLiveHoldings(result.data.holdings.map(toLiveHolding).filter((h): h is Holding => h !== null));
        setLiveAccountValue(accounts.length ? accounts.reduce((sum, a) => sum + a.balance, 0) : null);
        setLiveStatus(result.data.accountCount > 0 ? 'connected' : 'no-accounts');
        setLiveError(null);
        hasSynced.current = true;
        setLastSyncAt(Date.now());
      } else if (hasSynced.current) {
        // Keep the last good snapshot on screen (with its sync time) and flag that the refresh failed.
        setLiveError(result.reason);
      } else {
        setLiveStatus(result.reason);
        setLiveError(result.reason);
      }
      setLiveLoading(false);
    })();
    inFlight.current = run.finally(() => {
      inFlight.current = null;
    });
    return inFlight.current;
  }, []);

  useEffect(() => {
    refreshLive();
  }, [refreshLive]);

  const addHolding = useCallback((input: ManualHoldingInput) => {
    const symbol = input.symbol.trim().toUpperCase();
    setManualHoldings((prev) => {
      const existing = prev.find((h) => h.symbol === symbol && h.platform === input.platform);
      if (!existing || existing.entry == null) {
        return [{ ...input, symbol, id: `manual:${Date.now()}`, source: 'manual' as const }, ...prev];
      }
      // Same symbol on the same platform again: combine into one position with a weighted average price.
      const quantity = existing.quantity + input.quantity;
      const entry = (existing.entry * existing.quantity + input.entry * input.quantity) / quantity;
      return prev.map((h) => (h.id === existing.id ? { ...h, quantity, entry } : h));
    });
  }, []);

  const holdings = useMemo(() => {
    // Live wins: a manual entry for the same symbol on the same platform as a linked position is a duplicate.
    const liveKeys = new Set(liveHoldings.map((h) => `${h.symbol}|${h.platform.toLowerCase()}`));
    const manual = manualHoldings.filter((h) => !liveKeys.has(`${h.symbol}|${h.platform.toLowerCase()}`));
    return [...liveHoldings, ...manual];
  }, [liveHoldings, manualHoldings]);

  const value: StoreValue = {
    holdings,
    manualHoldings,
    liveHoldings,
    liveAccounts,
    liveAccountValue,
    liveStatus,
    liveError,
    lastSyncAt,
    liveLoading,
    loaded,
    refreshLive,
    addHolding,
    removeHolding: (id) => setManualHoldings((prev) => prev.filter((h) => h.id !== id)),
    clearManualHoldings: () => setManualHoldings([]),
  };

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useStore() {
  const context = useContext(StoreContext);
  if (!context) throw new Error('useStore must be used within a StoreProvider');
  return context;
}
