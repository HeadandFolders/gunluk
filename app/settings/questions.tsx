import { Stack, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { ensureTodayQuestion, refillQuestions } from '../../src/agents/questions';
import { useDb } from '../../src/db/client';
import { deletePrompt, listUnusedPrompts, updatePrompt } from '../../src/db/repo/prompts';
import type { Prompt } from '../../src/db/schema';
import { LlmError } from '../../src/llm/types';
import { Button, Card, EmptyState } from '../../src/ui/components';
import { colors, radius, space, type } from '../../src/ui/theme';

export default function QuestionsScreen() {
  const db = useDb();
  const [rows, setRows] = useState<Prompt[]>([]);
  const drafts = useRef(new Map<string, Prompt>());
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const reload = useCallback(async () => {
    await ensureTodayQuestion(db);
    const next = await listUnusedPrompts(db);
    drafts.current = new Map(next.map((row) => [row.id, row]));
    setRows(next);
  }, [db]);

  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );

  function edit(id: string, patch: Partial<Pick<Prompt, 'textTr' | 'textNative'>>) {
    setRows((prev) =>
      prev.map((row) => {
        if (row.id !== id) return row;
        const next = { ...row, ...patch };
        drafts.current.set(id, next);
        return next;
      }),
    );
  }

  async function save(id: string) {
    const row = drafts.current.get(id);
    if (!row) return;
    await updatePrompt(db, row.id, row.textTr, row.textNative ?? '');
  }

  async function remove(id: string) {
    setRows((prev) => prev.filter((row) => row.id !== id));
    await deletePrompt(db, id);
  }

  async function refill() {
    setBusy(true);
    setMessage(null);
    try {
      const saved = await refillQuestions(db, { force: true });
      await reload();
      setMessage(saved > 0 ? `${saved} yeni soru eklendi.` : 'Yeni soru çıkmadı.');
    } catch (err) {
      setMessage(err instanceof LlmError ? err.message : 'Sorular yazılamadı.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: 'Soru listesi' }} />
      <Text style={[type.caption, styles.note]}>
        Sorular Albert Safin’in açık soruları gibi kurulur. Liste bilgisayardaki eski modelle
        dolar; telefondaki model kullanılmaz. Beğenmediğini bugünün ekranında kaydır.
      </Text>
      <Button
        label={busy ? 'Yazılıyor…' : 'Yeni sorular'}
        icon="refresh"
        onPress={() => {
          if (!busy) void refill();
        }}
      />
      {message ? <Text style={[type.caption, styles.note]}>{message}</Text> : null}

      {rows.length === 0 ? (
        <EmptyState
          icon="chatbubble-ellipses-outline"
          title="Soru yok"
          body="Bilgisayar açıksa yeni sorular burada birikir. Değilse bugünün ekranında bir soru durur."
        />
      ) : (
        rows.map((row) => (
          <Card key={row.id} style={styles.card}>
            <Text style={type.caption}>{row.scheduledFor}</Text>
            <TextInput
              value={row.textTr}
              onChangeText={(textTr) => edit(row.id, { textTr })}
              onEndEditing={() => void save(row.id)}
              multiline
              style={styles.input}
            />
            <TextInput
              value={row.textNative ?? ''}
              onChangeText={(textNative) => edit(row.id, { textNative })}
              onEndEditing={() => void save(row.id)}
              placeholder="İngilizce"
              placeholderTextColor={colors.muted}
              style={[styles.input, styles.native]}
            />
            <Pressable onPress={() => void remove(row.id)}>
              <Text style={styles.remove}>Sil</Text>
            </Pressable>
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
  input: {
    ...type.body,
    marginTop: space.sm,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    padding: space.sm,
  },
  native: { ...type.caption, color: colors.text },
  remove: { color: colors.danger, marginTop: space.sm, fontWeight: '600' },
});
