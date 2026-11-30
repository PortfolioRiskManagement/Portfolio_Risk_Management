// Purpose: Verify how the mobile Portfolio tab groups holdings into linked accounts and manual platform groups.
import { describe, expect, it, vi } from 'vitest';

import { portfolioMetrics } from './metrics';
import { deriveAccounts } from './portfolio';
import type { Holding } from './types';

// Vitest hoists this above the imports; the real store needs a phone.
vi.mock('./store', () => ({ useStore: vi.fn() }));

const manual = (id: string, platform: string, quantity: number, entry: number): Holding => ({
  id,
  symbol: id,
  name: id,
  quantity,
  entry,
  platform,
  type: 'stock',
  source: 'manual',
});

const linked = (id: string, accountId: string, value: number): Holding => ({
  ...manual(id, 'Wealthsimple', 1, 0),
  source: 'snaptrade',
  live: { price: value, value, currency: 'CAD', accountId, accountType: 'TFSA' },
});

describe('deriveAccounts', () => {
  it('shows linked accounts with their holdings and groups manual holdings by platform', () => {
    const { positions } = portfolioMetrics([
      linked('XEQT', 'account-1', 3000),
      manual('AAPL', 'Questrade', 2, 100),
      manual('SHOP', 'Questrade', 1, 100),
      manual('BTC', 'Coinbase', 1, 500),
    ]);
    const liveAccounts = [{ id: 'account-1', name: 'TFSA', type: 'TFSA' as const, balance: 3500, currency: 'CAD' }];

    const accounts = deriveAccounts(positions, liveAccounts);

    expect(accounts.map((a) => [a.id, a.type, a.balance, a.holdingIds.sort()])).toEqual([
      ['account-1', 'TFSA', 3500, ['XEQT']],
      ['manual:Coinbase', 'MANUAL', 500, ['BTC']],
      ['manual:Questrade', 'MANUAL', 300, ['AAPL', 'SHOP']],
    ]);
  });

  it('hides empty accounts', () => {
    const accounts = deriveAccounts([], [{ id: 'a', name: 'Old RRSP', type: 'RRSP', balance: 0, currency: 'CAD' }]);

    expect(accounts).toEqual([]);
  });
});
