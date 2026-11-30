// Purpose: Verify the mobile dashboard numbers: valuing holdings, gains, today's move, risk and diversification scores, insights.
import { describe, expect, it } from 'vitest';

import { diversificationLabel, portfolioInsights, portfolioMetrics, quoteSymbols, riskLabel } from './metrics';
import type { Holding } from './types';

function manual(symbol: string, quantity: number, entry: number | null, type: Holding['type'] = 'stock', platform = 'Questrade'): Holding {
  return { id: symbol, symbol, name: `${symbol} Inc.`, quantity, entry, platform, type, source: 'manual' };
}

function linked(symbol: string, price: number, value: number, currency = 'CAD'): Holding {
  return {
    ...manual(symbol, value / price, null, 'etf', 'Wealthsimple'),
    source: 'snaptrade',
    live: { price, value, currency, accountId: 'account-1', accountType: 'TFSA' },
  };
}

const q = (price: number, changePercent: number | null = null) => ({ price, changePercent });

describe('quoteSymbols', () => {
  it('asks for quotes on everything except cash, in upper case', () => {
    expect(quoteSymbols([manual('aapl', 1, 1), manual('CASH', 1, 1, 'cash')])).toEqual(['AAPL']);
  });
});

describe('valuing holdings', () => {
  it('uses the live quote when there is one', () => {
    const [p] = portfolioMetrics([manual('AAPL', 10, 100)], { AAPL: q(150, 2) }).positions;

    expect(p).toMatchObject({ price: 150, value: 1500, priceSource: 'quote', cost: 1000, gain: 500, gainPct: 50, changePercent: 2, hasMarketData: true });
  });

  it('values a holding at the price paid until its quote arrives, without claiming a gain', () => {
    const [p] = portfolioMetrics([manual('NEWCO', 10, 20)]).positions;

    expect(p).toMatchObject({ value: 200, priceSource: 'entry', gain: null, hasMarketData: false });
  });

  it('values cash at face value and never looks up a quote for it', () => {
    const [p] = portfolioMetrics([manual('CASH', 1, 500, 'cash')], { CASH: q(999) }).positions;

    expect(p).toMatchObject({ value: 500, priceSource: 'cash' });
  });

  it("trusts the brokerage's own value for linked holdings", () => {
    const [p] = portfolioMetrics([linked('XEQT', 30, 3000)], { XEQT: q(31, 1.2) }).positions;

    expect(p).toMatchObject({ value: 3000, priceSource: 'brokerage', changePercent: 1.2, hasMarketData: true, cost: null });
  });

  it('ignores a quote that is clearly a different security than the brokerage reports', () => {
    const [p] = portfolioMetrics([linked('XEQT', 30, 3000)], { XEQT: q(45, 5) }).positions;

    expect(p.changePercent).toBeNull();
    expect(p.hasMarketData).toBe(false);
  });

  it('keeps the price currency for linked USD holdings', () => {
    expect(portfolioMetrics([linked('AAPL', 200, 2800, 'USD')]).positions[0].priceCurrency).toBe('USD');
  });

  it('drops zero or invalid quantities', () => {
    const m = portfolioMetrics([manual('A', 0, 1), manual('B', Number.NaN, 1), manual('C', 1, 1)]);

    expect(m.positions.map((p) => p.symbol)).toEqual(['C']);
  });

  it('sorts positions by value and gives each a weight', () => {
    const m = portfolioMetrics([manual('SMALL', 1, 100), manual('BIG', 3, 100)], { SMALL: q(100), BIG: q(100) });

    expect(m.positions.map((p) => [p.symbol, p.weight])).toEqual([
      ['BIG', 75],
      ['SMALL', 25],
    ]);
  });
});

describe('portfolio totals', () => {
  it('adds up value and all-time gain over priced positions only', () => {
    const m = portfolioMetrics([manual('AAPL', 10, 100), manual('NEWCO', 5, 20)], { AAPL: q(120) });

    expect(m.totalValue).toBe(1300);
    expect(m.gain).toBe(200);
    expect(m.gainPct).toBe(20);
    expect(m.gainCoverage).toBe(0.5);
    expect(m.unpriced.map((p) => p.symbol)).toEqual(['NEWCO']);
  });

  it("works out today's move from each quote's daily change", () => {
    const m = portfolioMetrics([manual('UP', 1, 100), manual('DOWN', 1, 100)], { UP: q(110, 10), DOWN: q(90, -10) });

    expect(m.dayChange).toBeCloseTo(110 - 100 + (90 - 100));
    expect(m.biggestMover?.symbol).toBe('UP');
  });

  it("has no day change when no quote reports one", () => {
    const m = portfolioMetrics([manual('AAPL', 1, 100)], { AAPL: q(100) });

    expect(m.dayChange).toBeNull();
    expect(m.biggestMover).toBeNull();
  });

  it('counts distinct platforms', () => {
    const m = portfolioMetrics([manual('A', 1, 1, 'stock', 'Questrade'), manual('B', 1, 1, 'stock', 'Questrade'), linked('C', 1, 1)]);

    expect(m.platforms).toBe(2);
  });

  it('reports no data for an empty portfolio', () => {
    const m = portfolioMetrics([]);

    expect(m.hasData).toBe(false);
    expect(m.totalValue).toBe(0);
    expect(m.gain).toBeNull();
    expect(m.diversificationScore).toBe(0);
  });
});

describe('risk and diversification scores', () => {
  const equal = (n: number, type: Holding['type'] = 'stock') =>
    portfolioMetrics(
      Array.from({ length: n }, (_, i) => manual(`S${i}`, 1, 100, type)),
      Object.fromEntries(Array.from({ length: n }, (_, i) => [`S${i}`, q(100)])),
    );

  it('scores an evenly split portfolio as fully diversified', () => {
    expect(equal(5).diversificationScore).toBe(100);
  });

  it('scores a single holding as concentrated', () => {
    expect(equal(1).diversificationScore).toBe(0);
  });

  it('raises the risk score for concentration and crypto', () => {
    const spread = equal(10).riskScore;
    const single = equal(1).riskScore;
    const crypto = equal(10, 'crypto').riskScore;

    expect(spread).toBe(35);
    expect(single).toBeGreaterThan(spread);
    expect(crypto).toBe(35 + 25);
  });

  it('keeps the risk score between 1 and 100', () => {
    const all = equal(1, 'crypto').riskScore;

    expect(all).toBeLessThanOrEqual(100);
    expect(all).toBeGreaterThanOrEqual(1);
  });

  it('breaks the portfolio down by asset type, largest first', () => {
    const m = portfolioMetrics([manual('VFV', 3, 100, 'etf'), manual('BTC', 1, 100, 'crypto')], { VFV: q(100), BTC: q(100) });

    expect(m.byType).toEqual([
      { type: 'etf', weight: 75 },
      { type: 'crypto', weight: 25 },
    ]);
  });

  it.each([
    [20, 'Low risk'],
    [55, 'Moderate risk'],
    [85, 'High risk'],
  ])('a risk score of %i reads "%s"', (score, text) => {
    expect(riskLabel(score).text).toBe(text);
  });

  it.each([
    [80, 'Well diversified'],
    [50, 'Moderately diversified'],
    [10, 'Concentrated'],
  ])('a diversification score of %i reads "%s"', (score, text) => {
    expect(diversificationLabel(score).text).toBe(text);
  });
});

describe('portfolioInsights', () => {
  it('says nothing about an empty portfolio', () => {
    expect(portfolioInsights(portfolioMetrics([]), false)).toEqual([]);
  });

  it("reports today's move, the biggest mover, and concentration", () => {
    const m = portfolioMetrics([manual('BIG', 3, 100), manual('SMALL', 1, 100)], { BIG: q(100, -2), SMALL: q(100, 5) });

    const insights = portfolioInsights(m, false);

    expect(insights.map((i) => i.key)).toEqual(['day', 'mover', 'concentration']);
    expect(insights[1].title).toBe('Biggest mover: SMALL +5.0%');
    expect(insights[2]).toMatchObject({ tone: 'warning', title: 'BIG is 75% of your portfolio' });
  });

  it('flags a one-holding portfolio', () => {
    const insights = portfolioInsights(portfolioMetrics([manual('AAPL', 1, 100)], { AAPL: q(100) }), false);

    expect(insights.find((i) => i.key === 'concentration')?.title).toBe('Everything is in AAPL');
  });

  it('lists holdings that have no price yet, but only once quotes finish loading', () => {
    const m = portfolioMetrics([manual('AAA', 1, 1), manual('BBB', 1, 1), manual('CCC', 1, 1), manual('DDD', 1, 1)]);

    expect(portfolioInsights(m, true).some((i) => i.key === 'unpriced')).toBe(false);
    expect(portfolioInsights(m, false).find((i) => i.key === 'unpriced')?.body).toContain('and 1 more');
  });
});
