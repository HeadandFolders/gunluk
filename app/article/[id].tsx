import { Ionicons } from '@expo/vector-icons';
import * as Linking from 'expo-linking';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useDb } from '../../src/db/client';
import {
  getArticle,
  setReadState,
  toggleLike,
  type ArticleDetail,
  type ReadState,
} from '../../src/db/repo/articles';
import { formatDateTr } from '../../src/lib/turkish';
import { GlossText, glossLabel } from '../../src/read/GlossText';
import { isThreadsUrl } from '../../src/lib/threads';
import { Button, Card, LevelBadge, SectionLabel, ThreadsFrame } from '../../src/ui/components';
import { colors, radius, space, type } from '../../src/ui/theme';

export default function ArticleScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const db = useDb();
  const [item, setItem] = useState<ArticleDetail | null>(null);
  const [showFull, setShowFull] = useState(false);
  const liking = useRef(false);

  useEffect(() => {
    let active = true;
    getArticle(db, id).then((row) => {
      if (active && row) setItem(row);
    });
    return () => {
      active = false;
    };
  }, [db, id]);

  async function changeState(next: ReadState) {
    if (!item) return;
    await setReadState(db, item.id, next);
    setItem({ ...item, readState: next });
  }

  async function changeLike() {
    if (!item || liking.current) return;
    liking.current = true;
    try {
      const liked = await toggleLike(db, item.id);
      setItem((prev) => (prev ? { ...prev, liked } : prev));
    } finally {
      liking.current = false;
    }
  }

  if (!item) return <Stack.Screen options={{ title: '' }} />;

  const saved = item.readState === 'saved';
  const read = item.readState === 'read';

  const body = (
    <>
      <View style={styles.meta}>
        <Text style={type.label} numberOfLines={1}>
          {[item.sourceTitle, item.publishedAt ? formatDateTr(item.publishedAt) : null]
            .filter(Boolean)
            .join(' · ')}
        </Text>
        <LevelBadge level={item.difficulty} />
      </View>
      <Text style={[type.title, styles.title]}>{item.title}</Text>
      {item.author ? <Text style={type.caption}>{item.author}</Text> : null}

      <SectionLabel>Okuma parçaları</SectionLabel>
      {item.excerpts.map((e, i) => (
        <Card key={e.id} style={styles.excerpt}>
          <View style={styles.excerptHeader}>
            <Text style={type.label}>
              {i + 1} / {item.excerpts.length}
            </Text>
            <LevelBadge level={e.difficulty} />
          </View>
          <GlossText text={e.text} textStyle={type.editor} />
          {e.hard.length ? (
            <View style={styles.words}>
              <Text style={[type.label, { width: '100%' }]}>Zor kelimeler</Text>
              {e.hard.map((w) => (
                <View key={w} style={styles.word}>
                  <Text style={styles.wordLabel}>{w}</Text>
                  {glossLabel(w) ? <Text style={styles.wordEn}>{glossLabel(w)}</Text> : null}
                </View>
              ))}
            </View>
          ) : null}
        </Card>
      ))}

      {item.rawText ? (
        <>
          <Pressable onPress={() => setShowFull((v) => !v)} style={styles.toggle}>
            <Ionicons
              name={showFull ? 'chevron-up' : 'chevron-down'}
              size={18}
              color={colors.accent}
            />
            <Text style={styles.toggleLabel}>{showFull ? 'Metni gizle' : 'Tamamını oku'}</Text>
          </Pressable>
          {showFull ? (
            <View style={styles.full}>
              <GlossText text={item.rawText} textStyle={type.body} />
            </View>
          ) : null}
        </>
      ) : null}

      <View style={styles.actions}>
        <Button
          label={read ? 'Okundu' : 'Okudum'}
          icon={read ? 'checkmark-circle' : 'checkmark-circle-outline'}
          onPress={() => changeState(read ? 'new' : 'read')}
          variant={read ? 'secondary' : 'primary'}
        />
        <Button
          label={item.liked ? 'Beğendim' : 'Beğen'}
          icon={item.liked ? 'heart' : 'heart-outline'}
          onPress={changeLike}
          variant={item.liked ? 'primary' : 'secondary'}
        />
        <Button
          label="Orijinalini aç"
          icon="open-outline"
          variant="secondary"
          onPress={() => Linking.openURL(item.url)}
        />
      </View>
    </>
  );

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <Stack.Screen
        options={{
          title: '',
          headerRight: () => (
            <Pressable onPress={() => changeState(saved ? 'new' : 'saved')} hitSlop={12}>
              <Ionicons
                name={saved ? 'bookmark' : 'bookmark-outline'}
                size={22}
                color={saved ? colors.accent : colors.text}
              />
            </Pressable>
          ),
        }}
      />
      {isThreadsUrl(item.url) ? <ThreadsFrame>{body}</ThreadsFrame> : body}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: space.lg, paddingBottom: space.xxl * 2 },
  meta: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: space.sm,
  },
  title: { marginTop: space.sm, marginBottom: space.xs, fontSize: 24, lineHeight: 32 },
  excerpt: { marginTop: space.sm, marginBottom: space.md },
  excerptHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: space.sm,
  },
  words: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.xs,
    marginTop: space.md,
    paddingTop: space.md,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  word: {
    paddingHorizontal: space.sm,
    paddingVertical: 4,
    borderRadius: radius.sm,
    backgroundColor: colors.surfaceAlt,
  },
  wordLabel: { fontSize: 14, color: colors.text },
  wordEn: { fontSize: 12, color: colors.muted, marginTop: 2 },
  toggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    paddingVertical: space.md,
  },
  toggleLabel: { color: colors.accent, fontWeight: '600', fontSize: 15 },
  full: { marginBottom: space.lg },
  actions: { gap: space.sm, marginTop: space.lg },
});
