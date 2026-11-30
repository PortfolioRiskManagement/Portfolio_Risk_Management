import type { AccountType } from './types';
import { fetchJson } from './api';

export { apiBaseUrl } from './api';

export type SnapTradeAccount = {
  id: string;
  name: string;
  type: AccountType;
  balance: number;
  currency: string;
};

export type SnapTradeHolding = {
  id: string;
  accountId: string;
  accountType: AccountType;
  symbol: string;
  name: string;
  quantity: number;
  price: number;
  value: number;
  currency: string;
  platform: string;
  /** The backend passes SnapTrade's instrument kind through, so this can be any string (often "asset"). */
  kind: string;
};

export type SnapTradePortfolio = {
  success: boolean;
  accountValueCad: number;
  accountCount: number;
  accounts: SnapTradeAccount[];
  holdings: SnapTradeHolding[];
  source: 'live';
};

export type HistoryPoint = { time: number; value: number };

/**
 * 'offline'     — the FIN/AI server couldn't be reached at all.
 * 'unavailable' — the server answered but SnapTrade isn't configured or no brokerage is linked.
 */
export type SnapTradeResult = { ok: true; data: SnapTradePortfolio } | { ok: false; reason: 'offline' | 'unavailable' };

const finite = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : 0);

export async function fetchSnapTradePortfolio(): Promise<SnapTradeResult> {
  const result = await fetchJson<Partial<SnapTradePortfolio>>('/api/snaptrade/portfolio', 20_000);
  if (result.kind === 'network') return { ok: false, reason: 'offline' };
  const payload = result.kind === 'ok' ? result.data : null;
  if (!payload?.success) return { ok: false, reason: 'unavailable' };
  return {
    ok: true,
    data: {
      success: true,
      source: 'live',
      accountValueCad: finite(payload.accountValueCad),
      accountCount: finite(payload.accountCount),
      accounts: Array.isArray(payload.accounts) ? payload.accounts : [],
      holdings: Array.isArray(payload.holdings) ? payload.holdings : [],
    },
  };
}

const HISTORY_TTL_MS = 5 * 60_000;
const historyCache = new Map<number, { ts: number; points: HistoryPoint[] }>();

export async function fetchSnapTradeHistory(days: number): Promise<HistoryPoint[]> {
  const hit = historyCache.get(days);
  if (hit && Date.now() - hit.ts < HISTORY_TTL_MS) return hit.points;
  const points = await loadSnapTradeHistory(days);
  if (points.length) historyCache.set(days, { ts: Date.now(), points });
  return points;
}

async function loadSnapTradeHistory(days: number): Promise<HistoryPoint[]> {
  const result = await fetchJson<{ success?: boolean; points?: HistoryPoint[] }>(`/api/snaptrade/history?days=${days}`, 20_000);
  if (result.kind !== 'ok' || !result.data.success || !Array.isArray(result.data.points)) return [];
  return result.data.points
    .filter((p) => Number.isFinite(p?.time) && Number.isFinite(p?.value))
    .sort((a, b) => a.time - b.time);
}
