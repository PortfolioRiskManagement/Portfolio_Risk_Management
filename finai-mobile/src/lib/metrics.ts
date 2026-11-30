import type { IconName, Tone } from '../components/ui';
import { percent, safePct, share } from './format';
import type { QuoteDetails } from './quotes';
import type { AssetType, Holding } from './types';

// Same scoring as the website dashboard (finai-dashboard DashboardPage), so both show matching numbers.

export const TYPE_META: Record<AssetType, { label: string; color: string }> = {
  stock: { label: 'Stocks', color: '#3b82f6' },
  etf: { label: 'ETFs', color: '#6366f1' },
  crypto: { label: 'Crypto', color: '#a855f7' },
  cash: { label: 'Cash', color: '#10b981' },
  bond: { label: 'Bonds', color: '#f59e0b' },
  commodity: { label: 'Commodities', color: '#eab308' },
  other: { label: 'Other', color: '#71717a' },
};

/**
 * Where a position's price came from:
 * - brokerage: SnapTrade's own price and market value
 * - quote:     a live market quote
 * - cash:      manual cash, valued at face value
 * - entry:     no quote (still loading or unavailable), so it's valued at the price paid
 */
export type PriceSource = 'brokerage' | 'quote' | 'cash' | 'entry';

export type Position = Holding & {
  price: number;
  /** Currency of `price`. Market value is always in CAD for brokerage holdings. */
  priceCurrency: string;
  value: number;
  priceSource: PriceSource;
  /** Today's % move from a live quote, or null if there isn't a trustworthy one. */
  changePercent: number | null;
  cost: number | null;
  gain: number | null;
  gainPct: number | null;
  weight: number;
  /** Whether /api/history can be used to chart this position (quote confirmed it's the right security). */
  hasMarketData: boolean;
};

/** Symbols worth asking /api/quote about (cash has no market quote). */
export function quoteSymbols(holdings: Holding[]) {
  return holdings.filter((h) => h.type !== 'cash').map((h) => h.symbol.toUpperCase());
}

/**
 * Brokerage symbols don't always match Yahoo's (e.g. a TSX listing without ".TO"). Only trust a quote
 * for a linked holding when it lands within 10% of the brokerage's own price.
 */
function quoteMatchesBrokerage(quote: QuoteDetails, brokeragePrice: number) {
  return brokeragePrice > 0 && Math.abs(quote.price / brokeragePrice - 1) <= 0.1;
}

function valuate(h: Holding, quotes: Record<string, QuoteDetails>): Omit<Position, 'weight'> {
  const quote = h.type === 'cash' ? undefined : quotes[h.symbol.toUpperCase()];
  let price: number;
  let value: number;
  let priceSource: PriceSource;
  let changePercent: number | null = null;
  let hasMarketData = false;
  let priceCurrency = 'CAD';

  if (h.live) {
    price = h.live.price;
    value = h.live.value;
    priceCurrency = h.live.currency || 'CAD';
    priceSource = 'brokerage';
    if (quote && quoteMatchesBrokerage(quote, h.live.price)) {
      changePercent = quote.changePercent;
      hasMarketData = true;
    }
  } else if (h.type === 'cash') {
    price = h.entry ?? 0;
    value = price * h.quantity;
    priceSource = 'cash';
  } else if (quote) {
    price = quote.price;
    value = quote.price * h.quantity;
    priceSource = 'quote';
    changePercent = quote.changePercent;
    hasMarketData = true;
  } else {
    price = h.entry ?? 0;
    value = price * h.quantity;
    priceSource = 'entry';
  }

  if (!Number.isFinite(value) || value < 0) value = 0;
  const cost = h.entry != null && h.entry > 0 && !h.live ? h.entry * h.quantity : null;
  const gain = cost != null && priceSource !== 'entry' ? value - cost : null;
  const gainPct = gain != null && cost != null ? safePct(gain, cost) : null;
  return { ...h, price, priceCurrency, value, priceSource, changePercent, cost, gain, gainPct, hasMarketData };
}

export function portfolioMetrics(holdings: Holding[], quotes: Record<string, QuoteDetails> = {}) {
  const valued = holdings
    .filter((h) => Number.isFinite(h.quantity) && h.quantity > 0)
    .map((h) => valuate(h, quotes))
    .sort((a, b) => b.value - a.value);
  const totalValue = valued.reduce((sum, p) => sum + p.value, 0);
  const positions: Position[] = valued.map((p) => ({ ...p, weight: safePct(p.value, totalValue) ?? 0 }));

  // All-time gain only over positions where we know both what was paid and what it's worth now.
  const costed = positions.filter((p) => p.gain != null && p.cost != null);
  const investedValue = costed.reduce((sum, p) => sum + (p.cost ?? 0), 0);
  const gain = costed.length ? costed.reduce((sum, p) => sum + (p.gain ?? 0), 0) : null;
  const gainPct = gain != null ? safePct(gain, investedValue) : null;

  // Today's move from live quotes.
  const moving = positions.filter((p) => p.changePercent != null && p.changePercent > -100 && p.value > 0);
  const previous = moving.reduce((sum, p) => sum + p.value / (1 + (p.changePercent ?? 0) / 100), 0);
  const current = moving.reduce((sum, p) => sum + p.value, 0);
  const dayChange = moving.length ? current - previous : null;
  const dayChangePct = dayChange != null ? safePct(dayChange, previous) : null;
  const biggestMover = moving.length
    ? moving.reduce((best, p) => (Math.abs(p.changePercent ?? 0) > Math.abs(best.changePercent ?? 0) ? p : best))
    : null;

  const platforms = new Set(positions.map((p) => p.platform).filter(Boolean)).size;

  const hhi = totalValue > 0 ? positions.reduce((sum, p) => sum + (p.weight / 100) ** 2, 0) : 1;
  const count = positions.filter((p) => p.value > 0).length;
  const diversificationScore =
    count > 1 ? Math.max(0, Math.min(100, Math.round(((1 - hhi) / (1 - 1 / count)) * 100))) : 0;

  const cryptoWeight = positions.filter((p) => p.type === 'crypto').reduce((sum, p) => sum + p.weight, 0) / 100;
  const concentrationPenalty = Math.min(35, Math.max(0, (hhi - 0.2) * 120));
  const cryptoPenalty = Math.min(25, cryptoWeight * 100 * 0.6);
  const riskScore = Math.round(Math.max(1, Math.min(100, 35 + concentrationPenalty + cryptoPenalty)));

  const byType = (Object.keys(TYPE_META) as AssetType[])
    .map((type) => ({ type, weight: positions.filter((p) => p.type === type).reduce((sum, p) => sum + p.weight, 0) }))
    .filter((t) => t.weight > 0)
    .sort((a, b) => b.weight - a.weight);

  return {
    totalValue,
    investedValue,
    gain,
    gainPct,
    /** Share of positions included in the all-time gain. */
    gainCoverage: positions.length ? costed.length / positions.length : 0,
    dayChange,
    dayChangePct,
    dayCoverage: positions.length ? moving.length : 0,
    biggestMover,
    /** Manual holdings still valued at the price paid because no quote is available. */
    unpriced: positions.filter((p) => p.priceSource === 'entry'),
    platforms,
    riskScore,
    diversificationScore,
    hasData: positions.some((p) => p.value > 0),
    positions,
    byType,
  };
}

export type PortfolioMetrics = ReturnType<typeof portfolioMetrics>;

export type Insight = { key: string; tone: Tone; icon: IconName; title: string; body: string };

/** Observations computed from the actual holdings and today's quotes. No canned text. */
export function portfolioInsights(m: PortfolioMetrics, quotesPending: boolean): Insight[] {
  const out: Insight[] = [];
  if (!m.hasData) return out;

  if (m.dayChangePct != null && m.dayCoverage > 0) {
    const up = m.dayChangePct >= 0;
    const covered = m.dayCoverage === m.positions.length ? 'all your holdings' : `${m.dayCoverage} of ${m.positions.length} holdings`;
    out.push({
      key: 'day',
      tone: up ? 'positive' : 'negative',
      icon: up ? 'trending-up' : 'trending-down',
      title: `${up ? 'Up' : 'Down'} ${percent(Math.abs(m.dayChangePct)).replace('+', '')} today`,
      body: `Based on live quotes for ${covered}.`,
    });
  }

  const mover = m.biggestMover;
  if (mover && mover.changePercent != null && Math.abs(mover.changePercent) >= 0.05 && m.dayCoverage > 1) {
    out.push({
      key: 'mover',
      tone: mover.changePercent >= 0 ? 'positive' : 'negative',
      icon: 'pulse-outline',
      title: `Biggest mover: ${mover.symbol} ${percent(mover.changePercent)}`,
      body: `${mover.name} is ${share(mover.weight, 1)} of your portfolio.`,
    });
  }

  const largest = m.positions[0];
  if (largest && m.positions.length > 1) {
    const heavy = largest.weight > 25;
    out.push({
      key: 'concentration',
      tone: heavy ? 'warning' : 'positive',
      icon: heavy ? 'warning-outline' : 'checkmark-circle-outline',
      title: `${largest.symbol} is ${share(largest.weight)} of your portfolio`,
      body: heavy
        ? 'A single position above 25% can swing your total value sharply.'
        : 'No single position is above 25% of your total value.',
    });
  } else if (largest) {
    out.push({
      key: 'concentration',
      tone: 'warning',
      icon: 'warning-outline',
      title: `Everything is in ${largest.symbol}`,
      body: 'Your portfolio is a single position, so its moves are your moves.',
    });
  }

  if (!quotesPending && m.unpriced.length) {
    const names = m.unpriced.slice(0, 3).map((p) => p.symbol).join(', ');
    const more = m.unpriced.length > 3 ? ` and ${m.unpriced.length - 3} more` : '';
    out.push({
      key: 'unpriced',
      tone: 'info',
      icon: 'cloud-offline-outline',
      title: 'Some prices are unavailable',
      body: `No live quote for ${names}${more}, so ${m.unpriced.length === 1 ? 'it is' : 'they are'} valued at the price you paid.`,
    });
  }

  return out;
}

export function riskLabel(score: number) {
  if (score < 40) return { text: 'Low risk', tone: 'positive' as const };
  if (score < 70) return { text: 'Moderate risk', tone: 'warning' as const };
  return { text: 'High risk', tone: 'negative' as const };
}

export function diversificationLabel(score: number) {
  if (score >= 70) return { text: 'Well diversified', tone: 'positive' as const };
  if (score >= 40) return { text: 'Moderately diversified', tone: 'warning' as const };
  return { text: 'Concentrated', tone: 'negative' as const };
}
