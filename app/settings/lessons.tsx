import { Stack, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { DeviceEventEmitter, ScrollView, StyleSheet, Text } from 'react-native';

import { VOCAB_CHANGED } from '../../src/agents/VocabWifiListener';
import { ensureLessonStock, prepareVocabLessons } from '../../src/agents/vocab-lessons';
import { useDb } from '../../src/db/client';
import { listLessons, type VocabLesson } from '../../src/db/repo/lessons';
import { LlmError } from '../../src/llm/types';
import { lessonCountLabel, OPEN_LESSON_STATUSES } from '../../src/vocab/lesson-counts';
import { Button, Card, EmptyState } from '../../src/ui/components';
import { space, type } from '../../src/ui/theme';

const STATUS: Record<VocabLesson['status'], string> = {
  new: 'hazır',
  in_progress: 'yazılıyor',
  answered: 'cevaplandı',
  mastered: 'öğrenildi',
  skipped: 'geçildi',
};

export default function LessonsScreen() {
  const db = useDb();
  const [rows, setRows] = useState<VocabLesson[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const reload = useCallback(async () => {
    await ensureLessonStock(db);
    setRows(await listLessons(db));
  }, [db]);

  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );

  async function prepare() {
    setBusy(true);
    setMessage(null);
    try {
      const saved = await prepareVocabLessons(db, { force: true });
      await reload();
      DeviceEventEmitter.emit(VOCAB_CHANGED);
      setMessage(saved > 0 ? `${saved} yeni kelime eklendi.` : 'Yeni kelime çıkmadı.');
    } catch (err) {
      await reload();
      setMessage(err instanceof LlmError ? err.message : 'Kelime dersi hazırlanamadı.');
    } finally {
      setBusy(false);
    }
  }

  const open = new Set<string>(OPEN_LESSON_STATUSES);
  const waiting = rows.filter((row) => open.has(row.status)).length;

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <Stack.Screen options={{ title: 'Kelime dersleri' }} />
      <Text style={[type.caption, styles.note]}>
        En az yirmi kelime telefonda durur ve internet olmadan açılır. Bu düğme Wi-Fi’de yeni
        kelimeler ister ve listeye ekler.
      </Text>
      <Button
        label={busy ? 'Hazırlanıyor…' : 'Yeni ders hazırla'}
        icon="sparkles-outline"
        onPress={() => {
          if (!busy) void prepare();
        }}
      />
      {message ? <Text style={[type.caption, styles.note]}>{message}</Text> : null}
      <Text style={type.caption}>{lessonCountLabel(waiting, rows.length)}</Text>

      {rows.length === 0 ? (
        <EmptyState
          icon="book-outline"
          title="Liste boş"
          body="Dersler bu ekran açılınca telefona yazılır."
        />
      ) : (
        rows.map((row) => (
          <Card key={row.id} style={styles.card}>
            <Text style={type.body}>{row.word}</Text>
            <Text style={[type.caption, { marginTop: space.xs }]}>
              {row.englishMeaning} · {STATUS[row.status]}
            </Text>
          </Card>
        ))
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: space.lg, paddingBottom: space.xxl, gap: space.sm },
  note: { lineHeight: 18, marginBottom: space.sm },
  card: { marginTop: space.sm },
});
