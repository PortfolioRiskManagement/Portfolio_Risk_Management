import { Ionicons } from '@expo/vector-icons';
import { useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import PerformanceChart from '../components/PerformanceChart';
import {
  Badge,
  Card,
  CardHeader,
  EmptyState,
  GradientButton,
  IconTile,
  Label,
  OutlineButton,
  Screen,
  ScoreBar,
  toneColor,
  type IconName,
} from '../components/ui';
import { displayName, useAuth } from '../lib/auth';
import { money, percent, safePct, share, signedMoney, timeAgo } from '../lib/format';
import { diversificationLabel, portfolioInsights, riskLabel, TYPE_META } from '../lib/metrics';
import { usePortfolio, usePortfolioHistory } from '../lib/portfolio';
import { useTheme } from '../lib/theme';
import type { TabProps } from '../navigation/types';

const RANGES = [
  [30, '1M'],
  [90, '3M'],
  [182, '6M'],
  [365, '1Y'],
] as const;

function greeting() {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

function Stat({ icon, label, children }: { icon: IconName; label: string; children: React.ReactNode }) {
  return (
    <Card style={{ flex: 1, padding: 16 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
        <Label>{label}</Label>
        <IconTile name={icon} size={28} />
      </View>
      {children}
    </Card>
  );
}

export default function DashboardScreen({ navigation }: TabProps<'Dashboard'>) {
  const { colors } = useTheme();
  const { user } = useAuth();
  const p = usePortfolio();
  const { m } = p;
  const [historyDays, setHistoryDays] = useState<number>(182);
  const [refreshing, setRefreshing] = useState(false);
  const connected = p.liveStatus === 'connected';
  const history = usePortfolioHistory(m.positions, historyDays, connected);
  const insights = useMemo(() => portfolioInsights(m, p.quotesPending), [m, p.quotesPending]);

  const risk = riskLabel(m.riskScore);
  const diversification = diversificationLabel(m.diversificationScore);
  const firstName = displayName(user).split(/\s+/)[0];
  const big = { color: colors.text, fontSize: 26, fontWeight: '800' as const, letterSpacing: -0.6, fontVariant: ['tabular-nums' as const] };

  const points = history.points ?? [];
  const periodChange = points.length >= 2 ? safePct(points[points.length - 1].value - points[0].value, points[0].value) : null;
  const holdingCount = m.positions.length;
  // A linked account can hold only uninvested cash, which has a balance but no positions.
  const hasAnything = m.hasData || (p.liveAccountValue ?? 0) > 0;
  const platformText = `${m.platforms} ${m.platforms === 1 ? 'platform' : 'platforms'}`;

  async function refresh() {
    setRefreshing(true);
    await p.refresh();
    setRefreshing(false);
  }

  const syncText = connected && p.lastSyncAt
    ? p.liveError
      ? `Couldn’t refresh · last synced ${timeAgo(p.lastSyncAt)}`
      : `Brokerage synced ${timeAgo(p.lastSyncAt)}`
    : p.liveStatus === 'loading'
      ? 'Checking for linked accounts…'
      : holdingCount > 0
        ? 'Manual holdings only'
        : 'No accounts linked';
  const syncDot = connected && !p.liveError ? colors.positive : p.liveStatus === 'loading' ? colors.warning : colors.textSubtle;

  const header = (
    <View style={{ gap: 4, marginBottom: 4 }}>
      <View style={[styles.syncPill, { borderColor: colors.border, backgroundColor: colors.surfaceMuted }]}>
        <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: syncDot }} />
        <Text style={{ color: colors.textMuted, fontSize: 12, fontWeight: '600' }}>
          {holdingCount > 0 ? `${holdingCount} ${holdingCount === 1 ? 'holding' : 'holdings'} · ` : ''}
          {syncText}
        </Text>
      </View>
      <Text style={{ color: colors.text, fontSize: 28, fontWeight: '800', letterSpacing: -0.8, marginTop: 10 }}>
        {greeting()}, {firstName}
      </Text>
      <Text style={{ color: colors.textMuted, fontSize: 15 }}>
        {hasAnything ? 'Here’s where your portfolio stands today.' : 'Let’s get your portfolio set up.'}
      </Text>
    </View>
  );

  if (!hasAnything) {
    return (
      <Screen onRefresh={refresh} refreshing={refreshing}>
        {header}
        <Card style={{ paddingVertical: 28 }}>
          {p.initialLoading ? (
            <EmptyState loading icon="sync-outline" title="Looking for your accounts" body="Checking your linked brokerage for balances and positions." />
          ) : (
            <EmptyState
              icon="wallet-outline"
              title="No portfolio data yet"
              body={
                p.liveStatus === 'offline'
                  ? 'We couldn’t reach the FIN/AI server to check for linked accounts. You can still add holdings yourself, or pull down to try again.'
                  : 'Link a brokerage to sync your balances automatically, or add a holding yourself to start tracking value, risk and diversification.'
              }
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
    <Screen onRefresh={refresh} refreshing={refreshing}>
      {header}

      {/* Total value hero */}
      <Card>
        <Label>Total value</Label>
        <Text style={{ color: colors.text, fontSize: 38, fontWeight: '800', letterSpacing: -1.2, marginTop: 6, fontVariant: ['tabular-nums'] }}>
          {money(p.totalValue)}
        </Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginTop: 6, marginBottom: 16 }}>
          {m.dayChange != null && m.dayChangePct != null ? (
            <>
              <Badge text={percent(m.dayChangePct)} tone={m.dayChange >= 0 ? 'positive' : 'negative'} />
              <Text style={{ color: colors.textMuted, fontSize: 14 }}>{signedMoney(m.dayChange)} today</Text>
            </>
          ) : null}
          {m.gain != null && m.gainPct != null ? (
            <Text style={{ color: colors.textMuted, fontSize: 14 }}>
              <Text style={{ color: m.gain >= 0 ? colors.positive : colors.negative, fontWeight: '700' }}>
                {signedMoney(m.gain)} ({percent(m.gainPct)})
              </Text>
              {m.gainCoverage < 1 ? ' all time on holdings with a known cost' : ' all time'}
            </Text>
          ) : null}
          {m.dayChange == null && m.gain == null && p.quotesPending ? (
            <Text style={{ color: colors.textSubtle, fontSize: 13 }}>Loading live prices…</Text>
          ) : null}
        </View>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {RANGES.map(([days, label]) => (
              <Pressable key={days} onPress={() => setHistoryDays(days)} style={{ paddingHorizontal: 8, paddingVertical: 4 }}>
                <Text style={{ color: historyDays === days ? colors.accent : colors.textMuted, fontWeight: historyDays === days ? '800' : '600', fontSize: 12 }}>{label}</Text>
              </Pressable>
            ))}
          </View>
          {periodChange != null && (
            <Text style={{ color: periodChange >= 0 ? colors.positive : colors.negative, fontWeight: '700', fontSize: 13 }}>{percent(periodChange)}</Text>
          )}
        </View>
        {history.points === null || (p.quotesPending && points.length < 2) ? (
          <View style={styles.chartPlaceholder}>
            <ActivityIndicator color={colors.textMuted} />
          </View>
        ) : points.length >= 2 ? (
          <>
            <PerformanceChart data={points} />
            {history.missing.length > 0 && (
              <Text style={{ color: colors.textSubtle, fontSize: 12, marginTop: 8 }}>
                Chart excludes {history.missing.slice(0, 3).join(', ')}
                {history.missing.length > 3 ? ` and ${history.missing.length - 3} more` : ''} (no price history).
              </Text>
            )}
            {history.source === 'quotes' && (
              <Text style={{ color: colors.textSubtle, fontSize: 12, marginTop: 4 }}>Shows today’s quantities at past closing prices.</Text>
            )}
          </>
        ) : (
          <View style={[styles.chartPlaceholder, { gap: 8 }]}>
            <Ionicons name="analytics-outline" size={22} color={colors.textSubtle} />
            <Text style={{ color: colors.textMuted, fontSize: 13, textAlign: 'center', maxWidth: 260 }}>
              Not enough price history to chart yet. It’ll appear once live prices are available for your holdings.
            </Text>
          </View>
        )}
      </Card>

      {/* Risk + diversification */}
      {m.hasData && (
        <View style={{ flexDirection: 'row', gap: 12 }}>
          <Stat icon="shield-outline" label="Risk">
            <Text style={big}>
              {m.riskScore}
              <Text style={{ fontSize: 14, color: colors.textSubtle, fontWeight: '500' }}>/100</Text>
            </Text>
            <Text style={{ color: toneColor(colors, risk.tone), fontWeight: '700', fontSize: 13, marginVertical: 8 }}>{risk.text}</Text>
            <ScoreBar value={m.riskScore} colors={['#34d399', '#fbbf24', '#f43f5e']} />
          </Stat>
          <Stat icon="pie-chart-outline" label="Diversity">
            <Text style={big}>
              {m.diversificationScore}
              <Text style={{ fontSize: 14, color: colors.textSubtle, fontWeight: '500' }}>/100</Text>
            </Text>
            <Text style={{ color: toneColor(colors, diversification.tone), fontWeight: '700', fontSize: 13, marginVertical: 8 }} numberOfLines={1}>
              {diversification.text}
            </Text>
            <ScoreBar value={m.diversificationScore} />
          </Stat>
        </View>
      )}

      {/* Total assets + allocation */}
      {m.hasData && (
        <Card>
          <CardHeader title="Total assets" action="View all" onAction={() => navigation.navigate('Holdings')} />
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6 }}>
            <Text style={big}>{holdingCount}</Text>
            <Text style={{ color: colors.textMuted, fontSize: 14 }}>
              {holdingCount === 1 ? 'holding' : 'holdings'} · {platformText}
            </Text>
          </View>
          <View style={styles.stackBar}>
            {m.byType.map((t) => (
              <View key={t.type} style={{ flex: t.weight, backgroundColor: TYPE_META[t.type].color }} />
            ))}
          </View>
          <View style={{ flexDirection: 'row', gap: 14, marginBottom: 16, flexWrap: 'wrap' }}>
            {m.byType.map((t) => (
              <View key={t.type} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: TYPE_META[t.type].color }} />
                <Text style={{ color: colors.textMuted, fontSize: 12 }}>
                  {TYPE_META[t.type].label} <Text style={{ color: colors.text, fontWeight: '700' }}>{share(t.weight)}</Text>
                </Text>
              </View>
            ))}
          </View>
          <View style={{ gap: 14 }}>
            {m.positions.slice(0, 5).map((pos) => (
              <Pressable key={pos.id} onPress={() => navigation.navigate('HoldingDetail', { id: pos.id })}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6, gap: 8 }}>
                  <Text style={{ color: colors.text, fontWeight: '700', fontSize: 14, flex: 1 }} numberOfLines={1}>
                    {pos.symbol} <Text style={{ color: colors.textMuted, fontWeight: '400' }}>{pos.name}</Text>
                  </Text>
                  <Text style={{ color: colors.text, fontWeight: '700', fontSize: 14, fontVariant: ['tabular-nums'] }}>{share(pos.weight, 1)}</Text>
                </View>
                <View style={{ height: 5, borderRadius: 999, backgroundColor: colors.track, overflow: 'hidden' }}>
                  <View style={{ height: '100%', width: `${Math.min(100, pos.weight)}%`, borderRadius: 999, backgroundColor: TYPE_META[pos.type].color }} />
                </View>
              </Pressable>
            ))}
          </View>
        </Card>
      )}

      {/* Insights computed from the actual holdings */}
      {insights.length > 0 && (
        <Card>
          <CardHeader title="Today’s insights" />
          <View style={{ gap: 16 }}>
            {insights.map((item) => (
              <View key={item.key} style={{ flexDirection: 'row', gap: 12 }}>
                <IconTile name={item.icon} tone={item.tone} />
                <View style={{ flex: 1 }}>
                  <Text style={{ color: colors.text, fontWeight: '700', fontSize: 15 }}>{item.title}</Text>
                  <Text style={{ color: colors.textMuted, fontSize: 14, lineHeight: 20, marginTop: 2 }}>{item.body}</Text>
                </View>
              </View>
            ))}
          </View>
        </Card>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  syncPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    alignSelf: 'flex-start',
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 999,
    paddingHorizontal: 11,
    paddingVertical: 5,
  },
  stackBar: {
    flexDirection: 'row',
    gap: 2,
    height: 6,
    borderRadius: 999,
    overflow: 'hidden',
    marginTop: 14,
    marginBottom: 12,
  },
  chartPlaceholder: {
    height: 180,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
