import { Stack, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';

import { useDb } from '../../src/db/client';
import {
  listInterests,
  setInterestActive,
  setInterestWeight,
  type InterestRow,
} from '../../src/db/repo/interests';
import { Card } from '../../src/ui/components';
import { colors, radius, space, type } from '../../src/ui/theme';

export default function InterestsScreen() {
  const db = useDb();
  const [rows, setRows] = useState<InterestRow[]>([]);

  const reload = useCallback(async () => {
    setRows(await listInterests(db));
  }, [db]);

  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );

  async function toggle(row: InterestRow, active: boolean) {
    setRows((prev) => prev.map((item) => (item.id === row.id ? { ...item, active } : item)));
    await setInterestActive(db, row.id, active);
  }

  async function nudge(row: InterestRow, delta: number) {
    const weight = Math.min(2, Math.max(0.05, Math.round((row.weight + delta) * 10) / 10));
    setRows((prev) => prev.map((item) => (item.id === row.id ? { ...item, weight } : item)));
    await setInterestWeight(db, row.id, weight);
  }

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <Stack.Screen options={{ title: 'İlgi alanları' }} />
      <Text style={[type.caption, styles.note]}>
        Kapalı konular okuma listesinde geride kalır. Ağırlık, beğenilerle de değişir.
      </Text>
      {rows.map((row) => (
        <Card key={row.id} style={styles.card}>
          <View style={styles.top}>
            <Text style={[type.body, styles.label]}>{row.label}</Text>
            <Switch value={row.active} onValueChange={(active) => void toggle(row, active)} />
          </View>
          <View style={styles.weight}>
            <Pressable onPress={() => void nudge(row, -0.1)} style={styles.step}>
              <Text style={styles.stepLabel}>−</Text>
            </Pressable>
            <Text style={type.caption}>{row.weight.toFixed(1)}</Text>
            <Pressable onPress={() => void nudge(row, 0.1)} style={styles.step}>
              <Text style={styles.stepLabel}>+</Text>
            </Pressable>
          </View>
        </Card>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: space.lg, paddingBottom: space.xxl, gap: space.sm },
  note: { marginBottom: space.sm, lineHeight: 18 },
  card: { marginBottom: space.sm },
  top: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  label: { flex: 1 },
  weight: { flexDirection: 'row', alignItems: 'center', gap: space.md, marginTop: space.sm },
  step: {
    width: 36,
    height: 36,
    borderRadius: radius.sm,
    backgroundColor: colors.surfaceAlt,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepLabel: { fontSize: 20, color: colors.text },
});
