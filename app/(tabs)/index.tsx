import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useDb } from '../../src/db/client';
import { createEntry, listEntries } from '../../src/db/repo/entries';
import { getPromptsFor } from '../../src/db/repo/prompts';
import type { Entry, Prompt } from '../../src/db/schema';
import { formatDateTr } from '../../src/lib/turkish';
import { Button, Card, SectionLabel } from '../../src/ui/components';
import { colors, radius, space, type } from '../../src/ui/theme';

export default function TodayScreen() {
  const db = useDb();
  const [prompts, setPrompts] = useState<Prompt[]>([]);
  const [recent, setRecent] = useState<Entry[]>([]);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      (async () => {
        const [p, r] = await Promise.all([getPromptsFor(db), listEntries(db, 3)]);
        if (!active) return;
        setPrompts(p);
        setRecent(r);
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

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <Text style={type.caption}>{formatDateTr(Date.now())}</Text>
      <Text style={[type.title, { marginTop: space.xs }]}>Bugün ne yazacaksın?</Text>

      <View style={styles.block}>
        <SectionLabel>Günün soruları</SectionLabel>
        {prompts.length === 0 ? (
          <Card>
            <Text style={type.body}>Bugün için hazırlanmış soru yok.</Text>
            <Text style={[type.caption, { marginTop: space.sm }]}>
              Sorular her gece geçmiş yazılarına ve düzeltmelerine bakılarak hazırlanır. Şimdilik
              serbest yazabilirsin.
            </Text>
          </Card>
        ) : (
          prompts.map((p) => (
            <Pressable
              key={p.id}
              onPress={() => startEntry(p.id)}
              style={({ pressed }) => [styles.prompt, pressed && styles.pressed]}
            >
              <Text style={type.body}>{p.textTr}</Text>
              {p.textNative ? (
                <Text style={[type.caption, { marginTop: space.xs }]}>{p.textNative}</Text>
              ) : null}
            </Pressable>
          ))
        )}
      </View>

      <Button label="Serbest yaz" icon="create-outline" onPress={() => startEntry()} />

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
  prompt: {
    backgroundColor: colors.accentSoft,
    borderRadius: radius.md,
    padding: space.lg,
    marginBottom: space.sm,
  },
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
