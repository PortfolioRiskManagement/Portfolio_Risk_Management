// Purpose: Verify how the mobile app formats money, percentages and times, including bad input.
import { describe, expect, it } from 'vitest';

import { money, percent, safePct, share, signedMoney, timeAgo, unitPrice } from './format';

describe('money', () => {
  it('formats Canadian dollars', () => {
    expect(money(12345)).toBe('$12,345');
    expect(money(12.5, 2)).toBe('$12.50');
  });

  it('shows a dash for values that are not real numbers', () => {
    expect(money(Number.NaN)).toBe('—');
    expect(money(Number.POSITIVE_INFINITY)).toBe('—');
  });

  it('falls back to "amount CODE" for a currency the phone does not know', () => {
    expect(money(10, 2, 'NOTACODE')).toBe('10.00 NOTACODE');
  });
});

describe('unitPrice', () => {
  it('labels non-CAD prices so they are not mistaken for CAD', () => {
    expect(unitPrice(150, 'USD')).toBe('$150.00 USD');
    expect(unitPrice(150)).toBe('$150.00');
  });

  it('keeps the dash for missing prices', () => {
    expect(unitPrice(Number.NaN, 'USD')).toBe('—');
  });
});

describe('signedMoney and percent', () => {
  it('always shows the sign', () => {
    expect(signedMoney(250)).toBe('+$250');
    expect(signedMoney(-250)).toBe('-$250');
    expect(percent(3.14159)).toBe('+3.1%');
    expect(percent(-2, 2)).toBe('-2.00%');
    expect(percent(0)).toBe('+0.0%');
  });

  it('shows a dash for bad numbers', () => {
    expect(signedMoney(Number.NaN)).toBe('—');
    expect(percent(Number.NaN)).toBe('—');
  });
});

describe('share', () => {
  it('formats a plain share without a sign', () => {
    expect(share(42.4)).toBe('42%');
    expect(share(12.345, 1)).toBe('12.3%');
    expect(share(Number.NaN)).toBe('—');
  });
});

describe('timeAgo', () => {
  const now = Date.UTC(2026, 0, 10, 12);
  it.each([
    [10_000, 'just now'],
    [5 * 60_000, '5m ago'],
    [3 * 3_600_000, '3h ago'],
    [26 * 3_600_000, 'yesterday'],
    [5 * 86_400_000, '5d ago'],
  ])('%i ms ago reads "%s"', (ago, text) => {
    expect(timeAgo(now - ago, now)).toBe(text);
  });

  it('treats a time in the future as just now', () => {
    expect(timeAgo(now + 60_000, now)).toBe('just now');
  });
});

describe('safePct', () => {
  it('computes a percentage', () => {
    expect(safePct(25, 200)).toBe(12.5);
  });

  it.each([
    [1, 0],
    [1, -5],
    [Number.NaN, 10],
    [10, Number.POSITIVE_INFINITY],
  ])('returns null for %s / %s', (a, b) => {
    expect(safePct(a, b)).toBeNull();
  });
});
