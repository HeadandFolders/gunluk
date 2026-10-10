import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Swipeable from 'react-native-gesture-handler/Swipeable';

import { useDb } from '../../src/db/client';
import { createEntry, listEntries } from '../../src/db/repo/entries';
import { dismissQuestion, ensureTodayQuestion } from '../../src/agents/questions';
import { isShownQuestion } from '../../src/agents/question-shape';
import { runWifiTasks } from '../../src/agents/run';
import { getPromptsFor } from '../../src/db/repo/prompts';
import type { Entry, Prompt } from '../../src/db/schema';
import { formatDateTr } from '../../src/lib/turkish';
import { Button, Card, SectionLabel } from '../../src/ui/components';
import { colors, radius, space, type } from '../../src/ui/theme';
import { VocabTutor } from '../../src/vocab/Tutor';

function QuestionCard({
  item,
  onOpen,
  onDislike,
}: {
  item: Prompt;
  onOpen: (id: string) => void;
  onDislike: (id: string) => void;
}) {
  const fired = useRef(false);

  return (
    <Swipeable
      friction={2}
      rightThreshold={72}
      overshootRight={false}
      renderRightActions={() => (
        <View style={styles.dislike}>
          <Ionicons name="close" size={18} color="#fff" />
          <Text style={styles.dislikeLabel}>Beğenmedim</Text>
        </View>
      )}
      onSwipeableRightOpen={() => {
        if (fired.current) return;
        fired.current = true;
        onDislike(item.id);
      }}
    >
      <Pressable
        onPress={() => onOpen(item.id)}
        style={({ pressed }) => [styles.prompt, pressed && styles.pressed]}
      >
        <Text style={type.body}>{item.textTr}</Text>
        {item.textNative ? (
          <Text style={[type.caption, { marginTop: space.xs }]}>{item.textNative}</Text>
        ) : null}
      </Pressable>
    </Swipeable>
  );
}

export default function TodayScreen() {
  const db = useDb();
  const [prompts, setPrompts] = useState<Prompt[] | null>(null);
  const [recent, setRecent] = useState<Entry[]>([]);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      (async () => {
        try {
          await ensureTodayQuestion(db);
        } catch {
          // Still show whatever is already stored.
        }
        const [p, r] = await Promise.all([getPromptsFor(db), listEntries(db, 3)]);
        if (!active) return;
        setPrompts(p);
        setRecent(r);
        await runWifiTasks(db);
        if (!active) return;
        setPrompts(await getPromptsFor(db));
      })();
      return () => {
        active = false;
      };
    }, [db]),
  );

  async function startEntry(promptId?: string) {
    const id = await createEntry(db, { promptId: promptId ?? null });
    router.push(`/entry/${id}`);
  }

  async function dislike(id: string) {
    setPrompts((prev) => prev?.filter((row) => row.id !== id) ?? prev);
    await dismissQuestion(db, id);
    setPrompts(await getPromptsFor(db));
  }

  return (
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Text style={type.caption}>{formatDateTr(Date.now())}</Text>
      <VocabTutor />
      <Text style={[type.title, { marginTop: space.xl }]}>Bugün ne yazacaksın?</Text>

      <View style={styles.block}>
        <SectionLabel>Günün soruları</SectionLabel>
        <Text style={[type.caption, styles.hint]}>Beğenmezsen sola kaydır. Yerine başka bir soru gelir.</Text>
        {prompts === null ? null : prompts.filter((p) => isShownQuestion(p.textTr)).length === 0 ? (
          <Card>
            <Text style={type.body}>Soru hazırlanamadı.</Text>
            <Text style={[type.caption, { marginTop: space.sm }]}>Şimdilik serbest yazabilirsin.</Text>
          </Card>
        ) : (
          prompts.filter((p) => isShownQuestion(p.textTr)).map((p) => (
            <QuestionCard key={p.id} item={p} onOpen={startEntry} onDislike={(id) => void dislike(id)} />
          ))
        )}
      </View>

      <Button label="Serbest yaz" icon="create-outline" onPress={() => startEntry()} />
      <View style={{ height: space.sm }} />
      <Button label="El yazısı" icon="camera-outline" variant="secondary" onPress={() => router.push('/scan')} />

      <View style={styles.block}>
        <SectionLabel>Son yazılar</SectionLabel>
        {recent.length === 0 ? (
          <Text style={type.caption}>Henüz yazı yok. İlk günlüğünü yaz.</Text>
        ) : (
          recent.map((e) => (
            <Pressable
              key={e.id}
              onPress={() => router.push(`/entry/${e.id}`)}
              style={({ pressed }) => [styles.recent, pressed && styles.pressed]}
            >
              <View style={{ flex: 1 }}>
                <Text style={type.caption}>{formatDateTr(e.createdAt)}</Text>
                <Text numberOfLines={1} style={[type.body, { marginTop: 2 }]}>
                  {e.bodyTr.trim() || 'Boş yazı'}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.muted} />
            </Pressable>
          ))
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: space.lg, paddingBottom: space.xxl },
  block: { marginTop: space.xl, marginBottom: space.lg },
  hint: { marginBottom: space.sm },
  prompt: {
    backgroundColor: colors.accentSoft,
    borderRadius: radius.md,
    padding: space.lg,
    marginBottom: space.sm,
  },
  dislike: {
    width: 112,
    marginBottom: space.sm,
    marginLeft: space.sm,
    borderRadius: radius.md,
    backgroundColor: colors.danger,
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.xs,
    paddingHorizontal: space.sm,
  },
  dislikeLabel: { color: '#fff', fontSize: 13, fontWeight: '600', textAlign: 'center' },
  recent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingVertical: space.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  pressed: { opacity: 0.7 },
});
