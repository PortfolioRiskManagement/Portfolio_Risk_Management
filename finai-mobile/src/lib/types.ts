// Shared portfolio types. Every value shown in the app comes from the person's linked
// brokerage (SnapTrade) or from holdings they typed in themselves; nothing here is sample data.

export const ASSET_TYPES = ['stock', 'etf', 'crypto', 'cash', 'bond', 'commodity', 'other'] as const;
export type AssetType = (typeof ASSET_TYPES)[number];

export type AccountType = 'RRSP' | 'TFSA' | 'FHSA' | 'PERSONAL' | 'CASH' | 'UNKNOWN';

export type Holding = {
  id: string;
  symbol: string;
  name: string;
  quantity: number;
  /** Average price paid per unit. null when the brokerage doesn't report a cost basis. */
  entry: number | null;
  platform: string;
  type: AssetType;
  source: 'manual' | 'snaptrade';
  /** Brokerage snapshot from SnapTrade: per-unit price in the holding's currency, market value in CAD. */
  live?: {
    price: number;
    value: number;
    currency: string;
    accountId: string;
    accountType: AccountType;
  };
};

/** A manually entered holding, as the add-holding form produces it. */
export type ManualHoldingInput = {
  symbol: string;
  name: string;
  quantity: number;
  entry: number;
  platform: string;
  type: AssetType;
};

/** An account as shown on the Portfolio tab: a linked SnapTrade account or a group of manual holdings. */
export type Account = {
  id: string;
  /** 'MANUAL' groups holdings the person entered themselves for one platform. */
  type: AccountType | 'MANUAL';
  name: string;
  balance: number;
  source: 'manual' | 'snaptrade';
  /** Holding ids in this account (live holdings carry their account id; manual ones group by platform). */
  holdingIds: string[];
};
