import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchJson } from './api';

// Live Yahoo Finance quotes and daily closes through the FIN/AI Flask server
// (/api/quote and /api/history), mirroring the website's useLiveQuotes / fetchHistory.

export type QuoteDetails = { price: number; changePercent: number | null };
export type PriceHistory = { times: number[]; prices: number[] };

const QUOTE_TTL_MS = 60_000;
const HISTORY_TTL_MS = 10 * 60_000;

// Shared across screens so switching tabs doesn't refetch every quote.
const quoteCache = new Map<string, { ts: number; quote: QuoteDetails | null }>();
const historyCache = new Map<string, { ts: number; history: PriceHistory | null }>();

export async function fetchQuote(symbol: string): Promise<QuoteDetails | null> {
  const key = symbol.toUpperCase();
  const result = await fetchJson<{ success?: boolean; price?: unknown; changePercent?: unknown }>(
    `/api/quote?symbol=${encodeURIComponent(key)}`,
    8_000,
  );
  const price = result.kind === 'ok' ? result.data.price : undefined;
  const change = result.kind === 'ok' ? result.data.changePercent : undefined;
  const quote =
    typeof price === 'number' && Number.isFinite(price) && price > 0
      ? { price, changePercent: typeof change === 'number' && Number.isFinite(change) ? change : null }
      : null;
  // Remember misses too (briefly) so an unknown symbol doesn't get hammered on every render.
  quoteCache.set(key, { ts: Date.now(), quote });
  return quote;
}

export type QuotesState = {
  /** Quotes that loaded, keyed by upper-case symbol. */
  quotes: Record<string, QuoteDetails>;
  /** Symbols whose quote couldn't be fetched (unknown symbol, server offline...). */
  failed: Record<string, true>;
  /** True while the first round of quotes is still loading. */
  pending: boolean;
  refresh: () => Promise<void>;
};

function fromCache(symbols: string[]) {
  const quotes: Record<string, QuoteDetails> = {};
  const failed: Record<string, true> = {};
  for (const s of symbols) {
    const hit = quoteCache.get(s);
    if (!hit) continue;
    if (hit.quote) quotes[s] = hit.quote;
    else failed[s] = true;
  }
  return { quotes, failed };
}

/** Live quotes for several symbols, refreshed every minute. */
export function useLiveQuotes(symbols: string[]): QuotesState {
  const key = Array.from(new Set(symbols.map((s) => s.toUpperCase()).filter(Boolean))).sort().join(',');
  const list = key ? key.split(',') : [];
  const [state, setState] = useState(() => fromCache(list));
  const [pending, setPending] = useState(() => list.some((s) => !quoteCache.has(s)));
  const keyRef = useRef(key);
  keyRef.current = key;

  const load = useCallback(
    async (force: boolean) => {
      const wanted = key ? key.split(',') : [];
      if (!wanted.length) {
        setState({ quotes: {}, failed: {} });
        setPending(false);
        return;
      }
      const now = Date.now();
      await Promise.all(
        wanted.map(async (s) => {
          const hit = quoteCache.get(s);
          if (!force && hit && now - hit.ts < QUOTE_TTL_MS) return;
          await fetchQuote(s);
        }),
      );
      if (keyRef.current !== key) return; // symbols changed while we were fetching
      setState(fromCache(wanted));
      setPending(false);
    },
    [key],
  );

  useEffect(() => {
    setState(fromCache(key ? key.split(',') : []));
    setPending((key ? key.split(',') : []).some((s) => !quoteCache.has(s)));
    load(false);
    const timer = setInterval(() => load(false), QUOTE_TTL_MS);
    return () => clearInterval(timer);
  }, [key, load]);

  const refresh = useCallback(() => load(true), [load]);
  return { quotes: state.quotes, failed: state.failed, pending, refresh };
}

/** Daily closes for the last `days` days; null if the symbol has no history. */
export async function fetchHistory(symbol: string, days: number): Promise<PriceHistory | null> {
  const cacheKey = `${symbol.toUpperCase()}:${days}`;
  const hit = historyCache.get(cacheKey);
  if (hit && Date.now() - hit.ts < HISTORY_TTL_MS) return hit.history;
  const result = await fetchJson<{ success?: boolean; times?: unknown; prices?: unknown }>(
    `/api/history?symbol=${encodeURIComponent(symbol.toUpperCase())}&days=${days}`,
    10_000,
  );
  let history: PriceHistory | null = null;
  if (result.kind === 'ok' && Array.isArray(result.data.times) && Array.isArray(result.data.prices)) {
    const times: number[] = [];
    const prices: number[] = [];
    result.data.times.forEach((t, i) => {
      const p = (result.data.prices as unknown[])[i];
      if (typeof t === 'number' && typeof p === 'number' && Number.isFinite(t) && Number.isFinite(p) && p > 0) {
        times.push(t);
        prices.push(p);
      }
    });
    if (times.length) history = { times, prices };
  }
  // Don't cache a network failure for long; it may just be the server starting up.
  if (history || result.kind !== 'network') historyCache.set(cacheKey, { ts: Date.now(), history });
  return history;
}
