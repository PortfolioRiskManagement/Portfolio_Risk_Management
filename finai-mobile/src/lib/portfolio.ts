import { useCallback, useEffect, useMemo, useState } from 'react';
import { portfolioMetrics, quoteSymbols, type Position } from './metrics';
import { fetchHistory, useLiveQuotes, type PriceHistory } from './quotes';
import { fetchSnapTradeHistory, type HistoryPoint } from './snaptrade';
import { useStore } from './store';
import type { Account } from './types';

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEK_MS = 7 * DAY_MS;

/** Store + live quotes + derived metrics: everything a screen needs to show the portfolio. */
export function usePortfolio() {
  const store = useStore();
  const symbols = useMemo(() => quoteSymbols(store.holdings), [store.holdings]);
  const quotes = useLiveQuotes(symbols);
  const m = useMemo(() => portfolioMetrics(store.holdings, quotes.quotes), [store.holdings, quotes.quotes]);

  const manualValue = m.positions.filter((p) => p.source === 'manual').reduce((sum, p) => sum + p.value, 0);
  // The brokerage's account total also counts cash held inside investment accounts, which isn't a position.
  const totalValue = store.liveAccountValue != null ? store.liveAccountValue + manualValue : m.totalValue;

  const { refreshLive } = store;
  const { refresh: refreshQuotes } = quotes;
  const refresh = useCallback(async () => {
    await Promise.all([refreshLive(), refreshQuotes()]);
  }, [refreshLive, refreshQuotes]);

  /** Nothing loaded yet that could still produce data. */
  const initialLoading = !store.loaded || (store.liveStatus === 'loading' && store.holdings.length === 0);

  return { ...store, m, totalValue, manualValue, quotes, quotesPending: quotes.pending, refresh, initialLoading };
}

/** Linked SnapTrade accounts plus one group per platform for manually entered holdings. */
export function deriveAccounts(positions: Position[], liveAccounts: ReturnType<typeof useStore>['liveAccounts']): Account[] {
  const live: Account[] = liveAccounts.map((a) => ({
    id: a.id,
    type: a.type,
    name: a.name,
    balance: a.balance,
    source: 'snaptrade',
    holdingIds: positions.filter((p) => p.live?.accountId === a.id).map((p) => p.id),
  }));
  const groups = new Map<string, Position[]>();
  for (const p of positions) {
    if (p.source !== 'manual') continue;
    groups.set(p.platform, [...(groups.get(p.platform) ?? []), p]);
  }
  const manual: Account[] = [...groups.entries()].map(([platform, list]) => ({
    id: `manual:${platform}`,
    type: 'MANUAL',
    name: platform,
    balance: list.reduce((sum, p) => sum + p.value, 0),
    source: 'manual',
    holdingIds: list.map((p) => p.id),
  }));
  return [...live, ...manual].filter((a) => a.balance > 0).sort((a, b) => b.balance - a.balance);
}

function priceAt(history: PriceHistory, t: number, cursor: { i: number }) {
  while (cursor.i + 1 < history.times.length && history.times[cursor.i + 1] <= t) cursor.i++;
  return history.prices[cursor.i];
}

export type PortfolioHistory = {
  /** null while loading; [] when there isn't enough real data to chart. */
  points: HistoryPoint[] | null;
  source: 'brokerage' | 'quotes' | 'mixed' | null;
  /** Holdings left out of the chart because no price history was available. */
  missing: string[];
};

/**
 * Portfolio value over time. Linked accounts use SnapTrade's balance history; holdings without it are
 * rebuilt from daily closes × today's quantity (like the website's combineHistories), so the line shows
 * how the current positions performed, not past trades.
 */
export function usePortfolioHistory(positions: Position[], days: number, brokerageConnected: boolean): PortfolioHistory {
  const [result, setResult] = useState<PortfolioHistory>({ points: null, source: null, missing: [] });
  const key = positions.map((p) => `${p.id}:${p.symbol}:${p.quantity}:${p.hasMarketData ? 1 : 0}:${p.type === 'cash' ? Math.round(p.value) : ''}`).join('|');

  useEffect(() => {
    let active = true;
    setResult((prev) => ({ ...prev, points: null }));

    (async () => {
      const brokerage = brokerageConnected ? await fetchSnapTradeHistory(days) : [];
      const useBrokerage = brokerage.length >= 2;
      // Positions the brokerage history already covers don't need rebuilding.
      const rebuild = positions.filter((p) => !(useBrokerage && p.source === 'snaptrade'));
      const constant = rebuild.filter((p) => p.type === 'cash').reduce((sum, p) => sum + p.value, 0);
      const charted = rebuild.filter((p) => p.type !== 'cash' && p.hasMarketData);
      const missing = rebuild.filter((p) => p.type !== 'cash' && !p.hasMarketData).map((p) => p.symbol);

      const histories = await Promise.all(charted.map((p) => fetchHistory(p.symbol, days)));
      const series = charted
        .map((p, i) => ({ p, h: histories[i] }))
        .filter((s): s is { p: Position; h: PriceHistory } => {
          if (!s.h) missing.push(s.p.symbol);
          return s.h !== null;
        });

      let times: number[] = [];
      if (useBrokerage) {
        times = brokerage.map((pt) => pt.time);
      } else if (series.length) {
        const end = Math.max(...series.map((s) => s.h.times[s.h.times.length - 1]));
        const start = Math.max(...series.map((s) => s.h.times[0]));
        const step = days <= 90 ? DAY_MS : WEEK_MS;
        for (let t = end; t >= start; t -= step) times.unshift(t);
      }
      // Never backfill: only chart dates every rebuilt series actually has a close for.
      if (series.length) {
        const start = Math.max(...series.map((s) => s.h.times[0]));
        times = times.filter((t) => t >= start);
      }

      const cursors = series.map(() => ({ i: 0 }));
      const brokerageByTime = new Map(brokerage.map((pt) => [pt.time, pt.value]));
      const points = times
        .map((t) => {
          let value = constant + (useBrokerage ? brokerageByTime.get(t) ?? 0 : 0);
          series.forEach((s, i) => {
            value += s.p.quantity * priceAt(s.h, t, cursors[i]);
          });
          return { time: t, value };
        })
        .filter((pt) => Number.isFinite(pt.value));

      if (!active) return;
      const enough = points.length >= 2 && (useBrokerage || series.length > 0);
      setResult({
        points: enough ? points : [],
        source: !enough ? null : useBrokerage ? (series.length || constant ? 'mixed' : 'brokerage') : 'quotes',
        missing: [...new Set(missing)],
      });
    })();

    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- refetch only when positions actually change
  }, [key, days, brokerageConnected]);

  return result;
}
