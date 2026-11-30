const DASH = '—';

export function money(value: number, decimals = 0, currency = 'CAD') {
  if (!Number.isFinite(value)) return DASH;
  try {
    return new Intl.NumberFormat('en-CA', {
      style: 'currency',
      currency,
      currencyDisplay: 'narrowSymbol',
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    }).format(value);
  } catch {
    // Unknown currency code from a brokerage: show the number with the code after it.
    return `${value.toFixed(decimals)} ${currency}`;
  }
}

/** Per-unit price; non-CAD prices keep their currency code so they aren't mistaken for CAD. */
export function unitPrice(value: number, currency = 'CAD') {
  const text = money(value, 2, currency);
  return currency === 'CAD' || text === DASH ? text : `${text} ${currency}`;
}

export function signedMoney(value: number) {
  if (!Number.isFinite(value)) return DASH;
  return `${value >= 0 ? '+' : '-'}${money(Math.abs(value))}`;
}

export function percent(value: number, decimals = 1) {
  if (!Number.isFinite(value)) return DASH;
  return `${value >= 0 ? '+' : ''}${value.toFixed(decimals)}%`;
}

/** Plain share of a whole, e.g. "42%". */
export function share(value: number, decimals = 0) {
  return Number.isFinite(value) ? `${value.toFixed(decimals)}%` : DASH;
}

export function timeAgo(timestamp: number, now = Date.now()) {
  const seconds = Math.max(0, Math.round((now - timestamp) / 1000));
  if (seconds < 45) return 'just now';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  return days === 1 ? 'yesterday' : `${days}d ago`;
}

/** a / b as a percentage, or null when it can't be computed (b ≤ 0, NaN, Infinity). */
export function safePct(a: number, b: number): number | null {
  if (!Number.isFinite(a) || !Number.isFinite(b) || b <= 0) return null;
  const result = (a / b) * 100;
  return Number.isFinite(result) ? result : null;
}
