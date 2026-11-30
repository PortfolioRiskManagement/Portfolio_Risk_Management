import { Ionicons } from '@expo/vector-icons';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { Body, Card, CardHeader, Divider, Heading, IconTile, OutlineButton, Screen, type Tone } from '../components/ui';
import { PROVIDERS } from '../data/providers';
import { money, timeAgo } from '../lib/format';
import { useStore, type LiveStatus } from '../lib/store';
import { useTheme } from '../lib/theme';
import type { TabProps } from '../navigation/types';

const STATUS: Record<LiveStatus, { title: string; body: string; tone: Tone; icon: 'checkmark-circle-outline' | 'sync-outline' | 'link-outline' | 'cloud-offline-outline' | 'alert-circle-outline' }> = {
  loading: { title: 'Checking your connection', body: 'Asking SnapTrade for your linked accounts…', tone: 'info', icon: 'sync-outline' },
  connected: { title: 'Brokerage linked', body: '', tone: 'positive', icon: 'checkmark-circle-outline' },
  'no-accounts': {
    title: 'No accounts linked yet',
    body: 'SnapTrade is set up, but no brokerage accounts are linked to it yet.',
    tone: 'warning',
    icon: 'link-outline',
  },
  unavailable: {
    title: 'Brokerage sync isn’t available',
    body: 'The FIN/AI server answered, but SnapTrade isn’t configured or returned an error. Linked accounts will appear here once it is.',
    tone: 'warning',
    icon: 'alert-circle-outline',
  },
  offline: {
    title: 'Can’t reach the FIN/AI server',
    body: 'Check your internet connection, then try again.',
    tone: 'negative',
    icon: 'cloud-offline-outline',
  },
};

export default function ConnectionsScreen({ navigation }: TabProps<'Connections'>) {
  const { colors } = useTheme();
  const { liveStatus, liveError, liveAccounts, liveHoldings, liveAccountValue, lastSyncAt, liveLoading, refreshLive, manualHoldings } = useStore();
  // Platforms that actually returned data from SnapTrade.
  const livePlatforms = new Set(liveHoldings.map((h) => h.platform));
  const connected = liveStatus === 'connected';
  const status = STATUS[liveStatus];
  
  const statusBody = connected
    ? `${liveAccounts.length} ${liveAccounts.length === 1 ? 'account' : 'accounts'}${liveAccountValue != null ? ` · ${money(liveAccountValue)}` : ''}${
        lastSyncAt ? ` · synced ${timeAgo(lastSyncAt)}` : ''
      }${liveError ? '. The last refresh failed, so this may be out of date.' : ''}`
    : status.body;

  function sync() {
    refreshLive();
  }

  return (
    <Screen onRefresh={sync} refreshing={liveLoading && liveStatus !== 'loading'}>
      <View style={{ gap: 4 }}>
        <Heading size="xl">Connections</Heading>
        <Body>{connected
            ? `${liveAccounts.length} ${liveAccounts.length === 1 ? 'account' : 'accounts'} linked via SnapTrade`
            : 'Link a brokerage to sync your accounts automatically.'}</Body>
      </View>

      {/* Real sync status from /api/snaptrade/portfolio */}
      <Card>
        <View style={{ flexDirection: 'row', gap: 12, alignItems: 'flex-start' }}>
          {liveStatus === 'loading' ? (
            <View style={{ width: 36, height: 36, alignItems: 'center', justifyContent: 'center' }}>
              <ActivityIndicator color={colors.accent} />
            </View>
          ) : (
            <IconTile name={liveError && connected ? 'alert-circle-outline' : status.icon} tone={liveError && connected ? 'warning' : status.tone} />
          )}
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={{ color: colors.text, fontWeight: '700', fontSize: 15 }}>{status.title}</Text>
            <Body style={{ fontSize: 14, lineHeight: 20 }}>{statusBody}</Body>
          </View>
        </View>
        {liveStatus !== 'loading' && (
          <View style={{ marginTop: 14 }}>
            <OutlineButton title={liveLoading ? 'Syncing…' : 'Sync now'} icon="refresh-outline" onPress={sync} />
          </View>
        )}
      </Card>

      <Card style={{ paddingVertical: 4 }}>
        {PROVIDERS.map((provider, i) => {
          const isConnected = livePlatforms.has(provider.name);
          return (
            <View key={provider.name}>
              {i > 0 && <Divider />}
              <View style={styles.row}>
                <View style={[styles.logo, { backgroundColor: provider.color }]}>
                  <Text style={styles.logoText}>{provider.letter}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: colors.text, fontWeight: '700', fontSize: 15 }}>{provider.name}</Text>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 }}>
                    <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: isConnected ? colors.positive : colors.textSubtle }} />
                    <Text style={{ color: colors.textMuted, fontSize: 13 }}>
                      {isConnected
                        ? `${liveHoldings.filter((h) => h.platform === provider.name).length} positions${lastSyncAt ? ` · ${timeAgo(lastSyncAt)}` : ''}`
                        : provider.kind}
                    </Text>
                  </View>
                </View>
                <Text style={{ color: isConnected ? colors.positive : colors.textSubtle, fontWeight: '700', fontSize: 13 }}>
                  {isConnected ? 'Linked' : 'Not linked'}
                </Text>
              </View>
            </View>
          );
        })}
      </Card>

      <Card>
        <CardHeader title="Track it yourself" />
        <Body style={{ fontSize: 14, lineHeight: 20, marginBottom: 14 }}>
          {manualHoldings.length
            ? `You’re tracking ${manualHoldings.length} ${manualHoldings.length === 1 ? 'holding' : 'holdings'} by hand. They’re valued with live market quotes.`
            : 'Hold something at a platform that isn’t linked? Add it by hand and FIN/AI will value it with live market quotes.'}
        </Body>
        <OutlineButton title="Add a holding" icon="add" onPress={() => navigation.navigate('AddHolding')} />
      </Card>

      <Card>
        <View style={{ flexDirection: 'row', gap: 12 }}>
          <IconTile name="lock-closed-outline" tone="positive" />
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={{ color: colors.text, fontWeight: '700', fontSize: 15 }}>Read-only and secure</Text>
            <Body style={{ fontSize: 14, lineHeight: 20 }}>
              Accounts link through SnapTrade and your provider’s own sign-in. FIN/AI can view balances and positions, but can never move money or place trades.
            </Body>
          </View>
        </View>
      </Card>

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 4 }}>
        <Ionicons name="information-circle-outline" size={16} color={colors.textSubtle} />
        <Text style={{ color: colors.textSubtle, fontSize: 12, flex: 1 }}>
          Linking a new brokerage from inside the app isn’t available yet. Accounts linked to your FIN/AI SnapTrade user appear here automatically.
        </Text>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14 },
  logo: { width: 44, height: 44, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  logoText: { color: '#fff', fontWeight: '900', fontSize: 18 },
});
