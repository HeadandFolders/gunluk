import { Stack, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { useDb } from '../../src/db/client';
import { categoryStats, type CategoryStat } from '../../src/db/repo/progress';
import { Card, EmptyState } from '../../src/ui/components';
import { colors, radius, space, type } from '../../src/ui/theme';

export default function ProgressScreen() {
  const db = useDb();
  const [rows, setRows] = useState<CategoryStat[]>([]);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      categoryStats(db).then((stats) => {
        if (alive) setRows(stats);
      });
      return () => {
        alive = false;
      };
    }, [db]),
  );

  const peak = Math.max(1, ...rows.map((row) => row.total));

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <Stack.Screen options={{ title: 'Hata türleri' }} />
      <Text style={[type.caption, styles.note]}>
        Kabul ettiğin düzeltmelerin türleri.
      </Text>
      {rows.length === 0 ? (
        <EmptyState icon="stats-chart-outline" title="Henüz düzeltme yok" body="Bir yazıda Düzelt’e basınca türler burada toplanır." />
      ) : (
        rows.map((row) => (
          <Card key={row.category} style={styles.card}>
            <View style={styles.top}>
              <Text style={[type.body, { flex: 1 }]}>{row.label}</Text>
              <Text style={type.caption}>
                {row.accepted} kabul · {row.total}
              </Text>
            </View>
            <View style={styles.track}>
              <View style={[styles.fill, { width: `${Math.round((row.total / peak) * 100)}%` }]} />
            </View>
          </Card>
        ))
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: space.lg, paddingBottom: space.xxl },
  note: { lineHeight: 18, marginBottom: space.md },
  card: { marginBottom: space.sm },
  top: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  track: {
    marginTop: space.sm,
    height: 8,
    borderRadius: radius.sm,
    backgroundColor: colors.surfaceAlt,
    overflow: 'hidden',
  },
  fill: { height: 8, backgroundColor: colors.accent },
});
