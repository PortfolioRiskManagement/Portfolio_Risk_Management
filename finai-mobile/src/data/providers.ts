// Brokerages FIN/AI knows how to display (name, brand colour, logo letter). This is display
// configuration only; whether one is connected comes from SnapTrade at runtime.
export const PROVIDERS = [
  { name: 'Wealthsimple', color: '#111111', letter: 'W', kind: 'Brokerage' },
  { name: 'Robinhood', color: '#16a34a', letter: 'R', kind: 'Brokerage' },
  { name: 'Coinbase', color: '#2563eb', letter: 'C', kind: 'Crypto exchange' },
  { name: 'Binance', color: '#f59e0b', letter: 'B', kind: 'Crypto exchange' },
] as const;
