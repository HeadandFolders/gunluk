import { Stack, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { listShares, retryShare, type ShareRow } from '../../src/agents/shares';
import { useDb } from '../../src/db/client';
import { formatDateTr } from '../../src/lib/turkish';
import { Card, EmptyState } from '../../src/ui/components';
import { colors, space, type } from '../../src/ui/theme';

const STATUS: Record<ShareRow['status'], string> = {
  pending: 'Bekliyor',
  done: 'Konu çıktı',
  error: 'Olmadı',
};

export default function SharesScreen() {
  const db = useDb();
  const [rows, setRows] = useState<ShareRow[]>([]);

  const reload = useCallback(async () => {
    setRows(await listShares(db));
  }, [db]);

  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );

  async function retry(id: string) {
    await retryShare(db, id);
    await reload();
  }

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <Stack.Screen options={{ title: 'Paylaşılan bağlantılar' }} />
      <Text style={[type.caption, styles.note]}>
        Paylaştığın sayfa okuma listesine girmez. Konusu Türkçe bir ilgi alanı olur.
      </Text>
      {rows.length === 0 ? (
        <EmptyState
          icon="share-outline"
          title="Bağlantı yok"
          body="Başka bir uygulamadan bu uygulamaya bir bağlantı paylaş."
        />
      ) : (
        rows.map((row) => (
          <Card key={row.id} style={styles.card}>
            <Text style={type.caption}>{formatDateTr(row.createdAt)} · {STATUS[row.status]}</Text>
            <Text style={[type.body, styles.url]}>{row.url}</Text>
            {row.errorText ? <Text style={[type.caption, styles.err]}>{row.errorText}</Text> : null}
            {row.status !== 'done' ? (
              <Pressable onPress={() => void retry(row.id)}>
                <Text style={styles.retry}>Yeniden dene</Text>
              </Pressable>
            ) : null}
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
  url: { marginTop: space.xs },
  err: { marginTop: space.xs, color: colors.danger },
  retry: { marginTop: space.sm, color: colors.accent, fontWeight: '600' },
});
