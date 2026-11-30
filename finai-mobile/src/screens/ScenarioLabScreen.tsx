import { useState } from 'react';
import { Pressable, Text } from 'react-native';
import { Body, Card, EmptyState, GradientButton, Heading, OutlineButton, Screen } from '../components/ui';
import { money } from '../lib/format';
import { usePortfolio } from '../lib/portfolio';
import { useTheme } from '../lib/theme';
import { apiBaseUrl } from '../lib/api';
import type { AppScreenProps } from '../navigation/types';

const scenarios = [
  ['2008-financial-crisis', '2008 Financial Crisis'],
  ['covid-2020-crash', 'COVID-19 Crash'],
  ['dot-com-bubble', 'Dot-Com Bubble'],
  ['2022-bear-market', '2022 Bear Market'],
  ['covid-recovery-2020', 'COVID Recovery'],
] as const;

export default function ScenarioLabScreen({ navigation }: AppScreenProps<'ScenarioLab'>) {
  const { colors } = useTheme();
  const { m } = usePortfolio();
  const positions = m.positions.filter((p) => p.value > 0);
  const [result, setResult] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function run(id: string) {
    setLoading(true);
    setError('');
    setResult(null);
    try {
      const response = await fetch(`${apiBaseUrl()}/api/scenario/calculate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          scenarioId: id,
          // Same valuation the rest of the app shows: brokerage value, live quote, or price paid as a last resort.
          holdings: positions.map((p) => ({
            symbol: p.symbol,
            quantity: p.quantity,
            currentValue: p.value,
            assetClass: p.type === 'other' ? 'stock' : p.type,
          })),
        }),
      });
      const payload = await response.json();
      if (!response.ok || !payload.success) throw new Error(payload.error || 'Scenario failed');
      setResult(payload.data);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Scenario failed');
    } finally {
      setLoading(false);
    }
  }

  return (
    <Screen>
      <Pressable onPress={() => navigation.goBack()} style={{ alignSelf: 'flex-start', marginBottom: 4 }}>
        <Text style={{ color: colors.accent, fontWeight: '700' }}>← Back</Text>
      </Pressable>
      <Heading size="xl">Scenario Lab</Heading>
      <Body>Test your portfolio against historical market events.</Body>
      {positions.length === 0 ? (
        <Card style={{ paddingVertical: 28 }}>
          <EmptyState icon="flask-outline" title="Nothing to test yet" body="Link a brokerage or add a holding, then come back to see how it would have fared.">
            <OutlineButton title="Add a holding" icon="add" onPress={() => navigation.navigate('AddHolding')} />
          </EmptyState>
        </Card>
      ) : (
        <>
          <Card>
            <Text style={{ color: colors.textMuted, fontSize: 13 }}>Holdings value</Text>
            <Text style={{ color: colors.text, fontSize: 28, fontWeight: '800', marginTop: 4 }}>{money(m.totalValue, 2)}</Text>
            {m.unpriced.length > 0 && (
              <Text style={{ color: colors.warning, fontSize: 12, marginTop: 6 }}>
                {m.unpriced.length} {m.unpriced.length === 1 ? 'holding has' : 'holdings have'} no live price and {m.unpriced.length === 1 ? 'is' : 'are'} valued at the price paid.
              </Text>
            )}
          </Card>
          {scenarios.map(([id, title]) => (
            <GradientButton key={id} title={title} loading={loading} onPress={() => run(id)} />
          ))}
          {error ? <Card><Text style={{ color: colors.negative }}>{error}</Text></Card> : null}
          {result ? (
            <Card>
              <Heading size="md">Scenario result</Heading>
              <Text style={{ color: colors.text, marginTop: 8 }}>Total return: {Number(result.totalReturn).toFixed(2)}%</Text>
              <Text style={{ color: colors.text, marginTop: 4 }}>Final value: {money(Number(result.finalValue), 2)}</Text>
            </Card>
          ) : null}
        </>
      )}
    </Screen>
  );
}
