import { Ionicons } from '@expo/vector-icons';
import { useMemo } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Badge, Body, Card, CardHeader, Divider, EmptyState, GradientButton, Heading, IconTile, Label, OutlineButton, Screen, type IconName } from '../components/ui';
import { money, percent, safePct, share, signedMoney, timeAgo } from '../lib/format';
import { TYPE_META, type Position } from '../lib/metrics';
import { deriveAccounts, usePortfolio } from '../lib/portfolio';
import { brand, useTheme } from '../lib/theme';
import type { Account } from '../lib/types';
import type { AppScreenProps, TabProps } from '../navigation/types';

export const ACCOUNT_META: Record<Account['type'], { icon: IconName; color: string; short: string; label: string }> = {
  RRSP: { icon: 'business-outline', color: brand.blue, short: 'RRSP', label: 'Registered Retirement Savings Plan' },
  TFSA: { icon: 'trending-up', color: brand.emerald, short: 'TFSA', label: 'Tax-Free Savings Account' },
  FHSA: { icon: 'home-outline', color: brand.purple, short: 'FHSA', label: 'First Home Savings Account' },
  PERSONAL: { icon: 'briefcase-outline', color: brand.indigo, short: 'Personal', label: 'Non-registered investment account' },
  CASH: { icon: 'wallet-outline', color: brand.emerald, short: 'Cash', label: 'Cash and deposit account' },
  UNKNOWN: { icon: 'help-circle-outline', color: '#71717a', short: 'Other', label: 'Linked account (type not reported)' },
  MANUAL: { icon: 'create-outline', color: brand.amber, short: 'Manual', label: 'Holdings you added' },
};

/** General, well-known tax treatment for each Canadian account type (educational, not account-specific). */
const TAX_NOTES: Partial<Record<Account['type'], string>> = {
  RRSP: 'Contributions are tax-deductible. Growth is tax-deferred until withdrawal.',
  TFSA: 'No tax on growth or withdrawals.',
  FHSA: 'Contributions are tax-deductible and qualifying withdrawals for a first home are tax-free.',
  PERSONAL: 'Non-registered: capital gains, dividends and interest are taxable.',
  CASH: 'Interest earned is taxable income.',
};

const REGISTERED: Account['type'][] = ['RRSP', 'TFSA', 'FHSA'];
const NON_REGISTERED: Account['type'][] = ['PERSONAL', 'CASH'];

function AccountIcon({ type }: { type: Account['type'] }) {
  const meta = ACCOUNT_META[type];
  return (
    <View style={{ width: 42, height: 42, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: `${meta.color}22` }}>
      <Ionicons name={meta.icon} size={20} color={meta.color} />
    </View>
  );
}

/** All-time gain for an account's positions, when every one of them has a known cost. */
function accountGain(positions: Position[]) {
  if (!positions.length || positions.some((p) => p.gain == null || p.cost == null)) return null;
  const gain = positions.reduce((sum, p) => sum + (p.gain ?? 0), 0);
  const cost = positions.reduce((sum, p) => sum + (p.cost ?? 0), 0);
  const pct = safePct(gain, cost);
  return pct == null ? null : { gain, pct };
}

function SourceBadge({ account }: { account: Account }) {
  return account.source === 'snaptrade' ? <Badge text="Synced" tone="positive" /> : <Badge text="Manual" tone="neutral" />;
}

export default function PortfolioScreen({ navigation }: TabProps<'Portfolio'>) {
  const { colors } = useTheme();
  const p = usePortfolio();
  const accounts = useMemo(() => deriveAccounts(p.m.positions, p.liveAccounts), [p.m.positions, p.liveAccounts]);
  const byId = useMemo(() => new Map(p.m.positions.map((pos) => [pos.id, pos])), [p.m.positions]);
  const total = accounts.reduce((sum, a) => sum + a.balance, 0);
  const sum = (types: Account['type'][]) => accounts.filter((a) => types.includes(a.type)).reduce((s, a) => s + a.balance, 0);
  const registered = sum(REGISTERED);
  const nonRegistered = sum(NON_REGISTERED);
  const unclassified = total - registered - nonRegistered;
  const registeredPct = safePct(registered, total);

  if (!accounts.length) {
    return (
      <Screen onRefresh={p.refresh} refreshing={p.liveLoading && !p.initialLoading}>
        <View style={{ gap: 4 }}>
          <Heading size="xl">Your accounts</Heading>
          <Body>Balances and tax treatment in one place.</Body>
        </View>
        <Card style={{ paddingVertical: 28 }}>
          {p.initialLoading ? (
            <EmptyState loading icon="sync-outline" title="Looking for your accounts" body="Checking your linked brokerage for balances." />
          ) : (
            <EmptyState
              icon="business-outline"
              title="No accounts yet"
              body="Link a brokerage to see your RRSP, TFSA, FHSA and other accounts here, or add holdings yourself and they’ll be grouped by platform."
            >
              <GradientButton title="Connect an account" icon="link-outline" onPress={() => navigation.navigate('Connections')} />
              <OutlineButton title="Add a holding" icon="add" onPress={() => navigation.navigate('AddHolding')} />
            </EmptyState>
          )}
        </Card>
      </Screen>
    );
  }

  return (
    <Screen onRefresh={p.refresh} refreshing={p.liveLoading && !p.initialLoading}>
      <View style={{ gap: 4 }}>
        <Heading size="xl">Your accounts</Heading>
        <Body>
          {p.lastSyncAt ? `Brokerage synced ${timeAgo(p.lastSyncAt)}.` : 'Balances and tax treatment in one place.'}
        </Body>
      </View>

      <Card>
        <Label>Total portfolio</Label>
        <Text style={{ color: colors.text, fontSize: 32, fontWeight: '800', letterSpacing: -1, marginTop: 6 }}>{money(total)}</Text>
        <View style={{ flexDirection: 'row', height: 8, borderRadius: 999, overflow: 'hidden', gap: 2, marginTop: 16, marginBottom: 10 }}>
          {accounts.map((a) => (
            <View key={a.id} style={{ flex: a.balance, backgroundColor: ACCOUNT_META[a.type].color }} />
          ))}
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
          {accounts.map((a) => (
            <View key={a.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: ACCOUNT_META[a.type].color }} />
              <Text style={{ color: colors.textMuted, fontSize: 12 }}>
                {a.source === 'manual' ? a.name : ACCOUNT_META[a.type].short}{' '}
                <Text style={{ color: colors.text, fontWeight: '700' }}>{share(safePct(a.balance, total) ?? NaN)}</Text>
              </Text>
            </View>
          ))}
        </View>
        <View style={{ marginVertical: 16 }}>
          <Divider />
        </View>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <View>
            <Text style={{ color: colors.textMuted, fontSize: 13 }}>Registered</Text>
            <Text style={{ color: colors.text, fontWeight: '700', fontSize: 16, marginTop: 2 }}>{money(registered)}</Text>
          </View>
          <View style={{ alignItems: 'center' }}>
            <Text style={{ color: colors.textMuted, fontSize: 13 }}>Tax-sheltered</Text>
            <Text style={{ color: colors.positive, fontWeight: '700', fontSize: 16, marginTop: 2 }}>{share(registeredPct ?? NaN)}</Text>
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={{ color: colors.textMuted, fontSize: 13 }}>Non-registered</Text>
            <Text style={{ color: colors.text, fontWeight: '700', fontSize: 16, marginTop: 2 }}>{money(nonRegistered)}</Text>
          </View>
        </View>
        {unclassified > 0.5 && (
          <Text style={{ color: colors.textSubtle, fontSize: 12, marginTop: 12 }}>
            {money(unclassified)} isn’t classified (manual holdings or accounts whose type wasn’t reported).
          </Text>
        )}
      </Card>

      {accounts.map((account) => {
        const gain = accountGain(account.holdingIds.map((id) => byId.get(id)).filter((x): x is Position => !!x));
        return (
          <Pressable key={account.id} onPress={() => navigation.navigate('AccountDetail', { id: account.id })} style={({ pressed }) => ({ opacity: pressed ? 0.85 : 1 })}>
            <Card>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 14 }}>
                <AccountIcon type={account.type} />
                <View style={{ flex: 1 }}>
                  <Text style={{ color: colors.text, fontWeight: '700', fontSize: 15 }} numberOfLines={1}>{account.name}</Text>
                  <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 2 }} numberOfLines={1}>{ACCOUNT_META[account.type].label}</Text>
                </View>
                <SourceBadge account={account} />
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 10 }}>
                <Text style={{ color: colors.text, fontSize: 26, fontWeight: '800', letterSpacing: -0.6 }}>{money(account.balance)}</Text>
                {gain && (
                  <Text style={{ color: gain.gain >= 0 ? colors.positive : colors.negative, fontWeight: '700', fontSize: 13 }}>
                    {signedMoney(gain.gain)} ({percent(gain.pct)})
                  </Text>
                )}
              </View>
              <Text style={{ color: colors.textSubtle, fontSize: 12, marginTop: 6 }}>
                {account.holdingIds.length} {account.holdingIds.length === 1 ? 'position' : 'positions'}
              </Text>
            </Card>
          </Pressable>
        );
      })}
    </Screen>
  );
}

export function AccountDetailScreen({ route, navigation }: AppScreenProps<'AccountDetail'>) {
  const { colors } = useTheme();
  const p = usePortfolio();
  const accounts = useMemo(() => deriveAccounts(p.m.positions, p.liveAccounts), [p.m.positions, p.liveAccounts]);
  const account = accounts.find((a) => a.id === route.params.id);

  if (!account) {
    return (
      <Screen edges="none">
        <Card style={{ paddingVertical: 28 }}>
          <EmptyState
            icon="help-circle-outline"
            title="Account not available"
            body="It may have been removed or its balance is now zero. Pull to refresh on the Portfolio tab to sync again."
          >
            <OutlineButton title="Back" onPress={() => navigation.goBack()} />
          </EmptyState>
        </Card>
      </Screen>
    );
  }

  const positions = account.holdingIds.map((id) => p.m.positions.find((pos) => pos.id === id)).filter((x): x is Position => !!x);
  const gain = accountGain(positions);
  const taxNote = TAX_NOTES[account.type];
  const positionsValue = positions.reduce((sum, pos) => sum + pos.value, 0);
  const uninvested = account.source === 'snaptrade' ? account.balance - positionsValue : 0;

  return (
    <Screen edges="none">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <AccountIcon type={account.type} />
        <View style={{ flex: 1 }}>
          <Heading size="md">{account.name}</Heading>
          <Text style={{ color: colors.textMuted, fontSize: 13, marginTop: 2 }}>{ACCOUNT_META[account.type].label}</Text>
        </View>
        <SourceBadge account={account} />
      </View>

      <Card>
        <Label>Balance</Label>
        <Text style={{ color: colors.text, fontSize: 34, fontWeight: '800', letterSpacing: -1, marginTop: 6 }}>{money(account.balance)}</Text>
        {gain ? (
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 8, alignItems: 'center' }}>
            <Badge text={percent(gain.pct)} tone={gain.gain >= 0 ? 'positive' : 'negative'} />
            <Text style={{ color: colors.textMuted }}>{signedMoney(gain.gain)} all time</Text>
          </View>
        ) : null}
        {account.source === 'snaptrade' && p.lastSyncAt ? (
          <Text style={{ color: colors.textSubtle, fontSize: 12, marginTop: 8 }}>From your brokerage · synced {timeAgo(p.lastSyncAt)}</Text>
        ) : null}
      </Card>

      <Card style={{ paddingVertical: positions.length ? 4 : 18 }}>
        {positions.length === 0 && uninvested <= 0.5 ? (
          <Body style={{ textAlign: 'center' }}>No positions reported for this account.</Body>
        ) : null}
        {positions.map((pos, i) => (
          <View key={pos.id}>
            {i > 0 && <Divider />}
            <Pressable
              onPress={() => navigation.navigate('HoldingDetail', { id: pos.id })}
              style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, opacity: pressed ? 0.7 : 1 })}
            >
              <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: TYPE_META[pos.type].color }} />
              <View style={{ flex: 1 }}>
                <Text style={{ color: colors.text, fontWeight: '700', fontSize: 15 }}>{pos.symbol}</Text>
                <Text style={{ color: colors.textMuted, fontSize: 13 }} numberOfLines={1}>{pos.name}</Text>
              </View>
              <Text style={{ color: colors.text, fontWeight: '700', fontSize: 15, fontVariant: ['tabular-nums'] }}>{money(pos.value)}</Text>
            </Pressable>
          </View>
        ))}
        {uninvested > 0.5 && (
          <>
            {positions.length > 0 && <Divider />}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 }}>
              <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: TYPE_META.cash.color }} />
              <Text style={{ flex: 1, color: colors.textMuted, fontSize: 15 }}>Cash and other balance</Text>
              <Text style={{ color: colors.text, fontWeight: '700', fontSize: 15, fontVariant: ['tabular-nums'] }}>{money(uninvested)}</Text>
            </View>
          </>
        )}
      </Card>

      {taxNote ? (
        <Card>
          <CardHeader title="Tax treatment" />
          <View style={{ flexDirection: 'row', gap: 12 }}>
            <IconTile name="shield-checkmark-outline" />
            <Body muted={false} style={{ flex: 1 }}>{taxNote}</Body>
          </View>
        </Card>
      ) : null}
    </Screen>
  );
}
