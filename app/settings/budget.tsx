import { Stack, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { useDb } from '../../src/db/client';
import { getBudgetCents, setBudgetCents, spentThisMonth } from '../../src/db/repo/budget';
import { Button, Card } from '../../src/ui/components';
import { colors, radius, space, type } from '../../src/ui/theme';

function dollars(cents: number): string {
  return (cents / 100).toFixed(2);
}

export default function BudgetScreen() {
  const db = useDb();
  const [spent, setSpent] = useState(0);
  const [draft, setDraft] = useState('');
  const [saved, setSaved] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      (async () => {
        const [used, cap] = await Promise.all([spentThisMonth(db), getBudgetCents(db)]);
        if (!alive) return;
        setSpent(used);
        setDraft(cap <= 0 ? '0' : dollars(cap));
      })();
      return () => {
        alive = false;
      };
    }, [db]),
  );

  async function save() {
    const dollarsValue = Number(draft.replace(',', '.'));
    const cents = Number.isFinite(dollarsValue) && dollarsValue > 0 ? Math.round(dollarsValue * 100) : 0;
    await setBudgetCents(db, cents);
    setSaved(cents <= 0 ? 'Sınır kalktı.' : `Sınır $${dollars(cents)} olarak kaydedildi.`);
  }

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <Stack.Screen options={{ title: 'Harcama' }} />
      <Card>
        <Text style={type.body}>Bu ay ${dollars(spent)}</Text>
        <Text style={[type.caption, styles.note]}>
          Yalnızca bulut çağrıları sayılır. Telefondaki model ücretsizdir. 0, sınırı kaldırır.
        </Text>
        <Text style={[type.caption, { marginTop: space.lg }]}>Aylık sınır (USD)</Text>
        <TextInput
          value={draft}
          onChangeText={setDraft}
          keyboardType="decimal-pad"
          style={styles.input}
        />
        <View style={{ marginTop: space.md }}>
          <Button label="Kaydet" icon="checkmark" onPress={() => void save()} />
        </View>
        {saved ? <Text style={[type.caption, styles.note]}>{saved}</Text> : null}
      </Card>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: space.lg },
  note: { marginTop: space.sm, lineHeight: 18 },
  input: {
    ...type.body,
    marginTop: space.sm,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    padding: space.sm,
  },
});
