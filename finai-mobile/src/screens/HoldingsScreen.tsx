import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Badge, Body, Card, CardHeader, Divider, EmptyState, ErrorBox, GradientButton, Heading, Input, Label, OutlineButton, Screen } from '../components/ui';
import { PROVIDERS } from '../data/providers';
import { money, percent, share, signedMoney, timeAgo, unitPrice } from '../lib/format';
import { TYPE_META, type Position } from '../lib/metrics';
import { usePortfolio } from '../lib/portfolio';
import { useStore } from '../lib/store';
import { ASSET_TYPES, type AccountType, type AssetType, type Holding } from '../lib/types';
import { brand, useTheme } from '../lib/theme';
import type { AppScreenProps, TabProps } from '../navigation/types';

const ACCOUNT_LABEL: Record<AccountType, string> = {
  RRSP: 'RRSP',
  TFSA: 'TFSA',
  FHSA: 'FHSA',
  PERSONAL: 'Non-registered',
  CASH: 'Cash',
  UNKNOWN: 'Not reported',
};

type Filter = 'all' | AssetType;

function SymbolBadge({ holding }: { holding: Pick<Holding, 'symbol' | 'type'> }) {
  const color = TYPE_META[holding.type].color;
  return (
    <View style={[styles.symbol, { backgroundColor: `${color}22` }]}>
      <Text style={{ color, fontWeight: '800', fontSize: holding.symbol.length > 3 ? 11 : 13 }}>{holding.symbol.slice(0, 4)}</Text>
    </View>
  );
}

/** Small status line under a value: today's move, return, or why there's no live price. */
function PriceNote({ position, quotesPending }: { position: Position; quotesPending: boolean }) {
  const { colors } = useTheme();
  if (position.priceSource === 'entry') {
    return (
      <Text style={{ color: colors.warning, fontSize: 12, fontWeight: '600' }}>
        {quotesPending ? 'Loading price…' : 'Price unavailable'}
      </Text>
    );
  }
  const pct = position.gainPct ?? position.changePercent;
  if (pct == null) {
    return position.priceSource === 'brokerage' ? <Text style={{ color: colors.textSubtle, fontSize: 12 }}>Synced</Text> : null;
  }
  const label = position.gainPct != null ? percent(pct) : `${percent(pct)} today`;
  return <Text style={{ color: pct >= 0 ? colors.positive : colors.negative, fontSize: 13, fontWeight: '600' }}>{label}</Text>;
}

export default function HoldingsScreen({ navigation }: TabProps<'Holdings'>) {
  const { colors } = useTheme();
  const p = usePortfolio();
  const { m } = p;
  const [filter, setFilter] = useState<Filter>('all');
  const filters: Filter[] = ['all', ...m.byType.map((t) => t.type)];
  const activeFilter = filters.includes(filter) ? filter : 'all';
  const visible = m.positions.filter((pos) => activeFilter === 'all' || pos.type === activeFilter);
  const [refreshing, setRefreshing] = useState(false);

  async function refresh() {
    setRefreshing(true);
    await p.refresh();
    setRefreshing(false);
  }

  return (
    <Screen onRefresh={refresh} refreshing={refreshing}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' }}>
        <View style={{ gap: 4, flex: 1 }}>
          <Heading size="xl">Holdings</Heading>
          <Body>
            {m.positions.length
              ? `${m.positions.length} ${m.positions.length === 1 ? 'position' : 'positions'} · ${money(m.totalValue)}`
              : 'Nothing tracked yet'}
          </Body>
        </View>
        <Pressable
          onPress={() => navigation.navigate('AddHolding')}
          style={({ pressed }) => [styles.addButton, { backgroundColor: brand.indigo, opacity: pressed ? 0.85 : 1 }]}
          accessibilityLabel="Add holding"
        >
          <Ionicons name="add" size={24} color="#fff" />
        </Pressable>
      </View>

      {m.positions.length === 0 ? (
        <Card style={{ paddingVertical: 28 }}>
          {p.initialLoading ? (
            <EmptyState loading icon="sync-outline" title="Looking for your positions" body="Checking your linked brokerage." />
          ) : (
            <EmptyState
              icon="layers-outline"
              title="No holdings yet"
              body="Add a stock, ETF, crypto or cash position you own, or link a brokerage to import your positions automatically."
            >
              <GradientButton title="Add a holding" icon="add" onPress={() => navigation.navigate('AddHolding')} />
              <OutlineButton title="Connect an account" icon="link-outline" onPress={() => navigation.navigate('Connections')} />
            </EmptyState>
          )}
        </Card>
      ) : (
        <>
          {filters.length > 2 && (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {filters.map((f) => {
                const active = f === activeFilter;
                return (
                  <Pressable
                    key={f}
                    onPress={() => setFilter(f)}
                    style={[styles.chip, { backgroundColor: active ? colors.text : colors.surface, borderColor: active ? colors.text : colors.border }]}
                  >
                    <Text style={{ color: active ? colors.background : colors.textMuted, fontWeight: '600', fontSize: 13 }}>
                      {f === 'all' ? 'All' : TYPE_META[f].label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          )}

          <Card style={{ paddingVertical: 6 }}>
            {visible.map((pos, i) => (
              <View key={pos.id}>
                {i > 0 && <Divider />}
                <Pressable onPress={() => navigation.navigate('HoldingDetail', { id: pos.id })} style={({ pressed }) => [styles.row, { opacity: pressed ? 0.7 : 1 }]}>
                  <SymbolBadge holding={pos} />
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: colors.text, fontWeight: '700', fontSize: 15 }}>{pos.symbol}</Text>
                    <Text style={{ color: colors.textMuted, fontSize: 13 }} numberOfLines={1}>
                      {pos.name} · {pos.platform}
                    </Text>
                  </View>
                  <View style={{ alignItems: 'flex-end' }}>
                    <Text style={{ color: colors.text, fontWeight: '700', fontSize: 15, fontVariant: ['tabular-nums'] }}>{money(pos.value)}</Text>
                    <PriceNote position={pos} quotesPending={p.quotesPending} />
                  </View>
                </Pressable>
              </View>
            ))}
            {visible.length === 0 && <Body style={{ textAlign: 'center', paddingVertical: 24 }}>No holdings of this type.</Body>}
          </Card>
          {m.unpriced.length > 0 && !p.quotesPending && (
            <Text style={{ color: colors.textSubtle, fontSize: 12, paddingHorizontal: 4 }}>
              “Price unavailable” holdings are valued at the price you paid until a live quote loads.
            </Text>
          )}
        </>
      )}
    </Screen>
  );
}

export function HoldingDetailScreen({ route, navigation }: AppScreenProps<'HoldingDetail'>) {
  const { colors } = useTheme();
  const { m, removeHolding, quotesPending, lastSyncAt } = usePortfolio();
  const pos = m.positions.find((h) => h.id === route.params.id);

  if (!pos) {
    return (
      <Screen edges="none">
        <Card style={{ paddingVertical: 28 }}>
          <EmptyState icon="help-circle-outline" title="Holding not available" body="It may have been removed or is no longer reported by your brokerage.">
            <OutlineButton title="Back" onPress={() => navigation.goBack()} />
          </EmptyState>
        </Card>
      </Screen>
    );
  }

  const priceLabel: Record<Position['priceSource'], string> = {
    brokerage: lastSyncAt ? `From your brokerage · ${timeAgo(lastSyncAt)}` : 'From your brokerage',
    quote: 'Live market quote',
    cash: 'Cash at face value',
    entry: quotesPending ? 'Loading live price…' : 'Live price unavailable — using the price you paid',
  };
  const rows: [string, string][] = [
    ['Quantity', pos.quantity.toLocaleString(undefined, { maximumFractionDigits: 8 })],
    ['Average price', pos.entry != null ? money(pos.entry, 2) : 'Not reported'],
    [pos.priceSource === 'entry' ? 'Valued at' : 'Current price', unitPrice(pos.price, pos.priceCurrency)],
  ];
  if (pos.changePercent != null) rows.push(['Today', percent(pos.changePercent, 2)]);
  if (pos.cost != null) rows.push(['Cost basis', money(pos.cost)]);
  rows.push(['Platform', pos.platform]);
  if (pos.live) rows.push(['Account', ACCOUNT_LABEL[pos.live.accountType]]);
  rows.push(['Type', TYPE_META[pos.type].label]);
  rows.push(['Source', pos.source === 'snaptrade' ? 'Linked brokerage' : 'Added by you']);

  function confirmRemove() {
    Alert.alert(`Remove ${pos!.symbol}?`, 'This removes it from your holdings on this device.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: () => {
          removeHolding(pos!.id);
          navigation.goBack();
        },
      },
    ]);
  }

  return (
    <Screen edges="none">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <SymbolBadge holding={pos} />
        <View style={{ flex: 1 }}>
          <Heading>{pos.symbol}</Heading>
          <Text style={{ color: colors.textMuted }} numberOfLines={2}>{pos.name}</Text>
        </View>
      </View>

      <Card>
        <Label>Market value</Label>
        <Text style={{ color: colors.text, fontSize: 34, fontWeight: '800', letterSpacing: -1, marginTop: 6 }}>{money(pos.value)}</Text>
        {pos.gain != null && pos.gainPct != null ? (
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 8, alignItems: 'center' }}>
            <Badge text={percent(pos.gainPct)} tone={pos.gain >= 0 ? 'positive' : 'negative'} />
            <Text style={{ color: colors.textMuted }}>{signedMoney(pos.gain)} total return</Text>
          </View>
        ) : null}
        <Text style={{ color: pos.priceSource === 'entry' ? colors.warning : colors.textSubtle, fontSize: 12, marginTop: 8 }}>
          {priceLabel[pos.priceSource]}
        </Text>
        <View style={{ marginTop: 16, gap: 6 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Text style={{ color: colors.textMuted, fontSize: 13 }}>Share of portfolio</Text>
            <Text style={{ color: colors.text, fontWeight: '700', fontSize: 13 }}>{share(pos.weight, 1)}</Text>
          </View>
          <View style={{ height: 6, borderRadius: 999, backgroundColor: colors.track, overflow: 'hidden' }}>
            <View style={{ height: '100%', width: `${Math.min(100, pos.weight)}%`, backgroundColor: TYPE_META[pos.type].color, borderRadius: 999 }} />
          </View>
        </View>
      </Card>

      <Card style={{ paddingVertical: 4 }}>
        {rows.map(([label, value], i) => (
          <View key={label}>
            {i > 0 && <Divider />}
            <View style={styles.detailRow}>
              <Text style={{ color: colors.textMuted, fontSize: 15 }}>{label}</Text>
              <Text style={{ color: colors.text, fontSize: 15, fontWeight: '600', flexShrink: 1, textAlign: 'right' }}>{value}</Text>
            </View>
          </View>
        ))}
      </Card>

      {pos.weight > 25 && m.positions.length > 1 && (
        <Card style={{ borderColor: `${colors.warning}55` }}>
          <CardHeader title="Concentration" />
          <Body muted={false}>
            {pos.symbol} makes up {share(pos.weight)} of your portfolio. A single position above 25% can swing your total value sharply.
          </Body>
        </Card>
      )}

      {pos.source === 'manual' ? (
        <OutlineButton title="Remove holding" icon="trash-outline" tone="negative" onPress={confirmRemove} />
      ) : (
        <Body style={{ textAlign: 'center', fontSize: 13 }}>Synced from your brokerage. Changes there show up here on the next sync.</Body>
      )}
    </Screen>
  );
}

export function AddHoldingScreen({ navigation }: AppScreenProps<'AddHolding'>) {
  const { colors } = useTheme();
  const { addHolding } = useStore();
  const [symbol, setSymbol] = useState('');
  const [name, setName] = useState('');
  const [quantity, setQuantity] = useState('');
  const [entry, setEntry] = useState('');
  const [type, setType] = useState<AssetType>('stock');
  const [platform, setPlatform] = useState<string>(PROVIDERS[0].name);
  const [error, setError] = useState('');

  function save() {
    const qty = Number(quantity.replace(',', '.'));
    const price = Number(entry.replace(/[$,]/g, ''));
    if (!/^[A-Za-z0-9.\-]{1,12}$/.test(symbol.trim()) || !/[A-Za-z]/.test(symbol)) return setError('Enter a ticker symbol, like AAPL or BTC.');
    if (!Number.isFinite(qty) || !(qty > 0)) return setError('Enter how many units you own.');
    if (!Number.isFinite(price) || !(price > 0)) return setError(type === 'cash' ? 'Enter the value per unit (1 for plain cash).' : 'Enter the average price you paid.');
    addHolding({ symbol, name: name.trim() || symbol.trim().toUpperCase(), quantity: qty, entry: price, type, platform });
    navigation.goBack();
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen edges="none">
        <Input label="Ticker symbol" value={symbol} onChangeText={setSymbol} placeholder="AAPL" autoCapitalize="characters" autoCorrect={false} />
        <Input label="Name (optional)" value={name} onChangeText={setName} placeholder="Apple Inc." />
        <View style={{ flexDirection: 'row', gap: 12 }}>
          <View style={{ flex: 1 }}>
            <Input label="Quantity" value={quantity} onChangeText={setQuantity} placeholder="10" keyboardType="decimal-pad" />
          </View>
          <View style={{ flex: 1 }}>
            <Input label="Avg. price" value={entry} onChangeText={setEntry} placeholder="150.00" keyboardType="decimal-pad" />
          </View>
        </View>

        <View style={{ gap: 8 }}>
          <Text style={{ color: colors.text, fontSize: 14, fontWeight: '600' }}>Type</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {ASSET_TYPES.map((t) => (
              <Pressable
                key={t}
                onPress={() => setType(t)}
                style={[styles.chip, { alignItems: 'center', backgroundColor: t === type ? colors.text : colors.surface, borderColor: t === type ? colors.text : colors.border }]}
              >
                <Text style={{ color: t === type ? colors.background : colors.textMuted, fontWeight: '600' }}>{TYPE_META[t].label}</Text>
              </Pressable>
            ))}
          </View>
        </View>

        <View style={{ gap: 8 }}>
          <Text style={{ color: colors.text, fontSize: 14, fontWeight: '600' }}>Platform</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {[...PROVIDERS.map((p) => p.name), 'Fidelity', 'Other'].map((name) => (
              <Pressable
                key={name}
                onPress={() => setPlatform(name)}
                style={[styles.chip, { backgroundColor: name === platform ? colors.text : colors.surface, borderColor: name === platform ? colors.text : colors.border }]}
              >
                <Text style={{ color: name === platform ? colors.background : colors.textMuted, fontWeight: '600' }}>{name}</Text>
              </Pressable>
            ))}
          </View>
        </View>

        {error ? <ErrorBox message={error} /> : null}
        <GradientButton title="Add holding" icon="add" onPress={save} />
      </Screen>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  symbol: { width: 44, height: 44, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  detailRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 14 },
  chip: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 },
  addButton: { width: 46, height: 46, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
});
