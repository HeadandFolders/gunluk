import { Ionicons } from '@expo/vector-icons';
import * as Linking from 'expo-linking';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { DeviceEventEmitter, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { ARTICLES_CHANGED } from '../../src/agents/user-scour';

import { buildExcerpts, htmlToText } from '../../src/corpus/extract';
import { useDb } from '../../src/db/client';
import {
  getArticle,
  setArticleSaved,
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

type Block =
  | { kind: 'label'; key: string; text: string }
  | {
      kind: 'excerpt';
      key: string;
      text: string;
      badge: string | null;
      difficulty: string | null;
      hard: string[];
    };

/** One card per excerpt. Three is the ceiling; a long piece stops sooner. */
const MAX_CARDS = 3;
const PREFERRED_CHARS = 800;

export default function ArticleScreen() {
  const params = useLocalSearchParams<{ id: string; title?: string }>();
  const id = params.id;
  const titleParam = Array.isArray(params.title) ? params.title[0] : params.title;
  const db = useDb();
  const [item, setItem] = useState<ArticleDetail | null>(null);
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

  async function changeSaved() {
    if (!item) return;
    const next = !item.saved;
    await setArticleSaved(db, item.id, next);
    setItem({
      ...item,
      saved: next,
      readState: !next && item.readState === 'saved' ? 'new' : item.readState,
    });
    DeviceEventEmitter.emit(ARTICLES_CHANGED);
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

  const saved = item?.saved === true;
  const read = item?.readState === 'read';
  const blocks = useMemo(() => blocksFor(item), [item]);

  const header = (
    <View>
      <View style={styles.meta}>
        <Text style={type.label} numberOfLines={1}>
          {[item?.sourceTitle, item?.publishedAt ? formatDateTr(item.publishedAt) : null]
            .filter(Boolean)
            .join(' · ')}
        </Text>
        {item ? <LevelBadge level={item.difficulty} /> : null}
      </View>
      <Text style={[type.title, styles.title]}>{item?.title || titleParam || ''}</Text>
      {item?.author ? <Text style={type.caption}>{item.author}</Text> : null}
    </View>
  );

  const footer = item ? (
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
  ) : null;

  const list = (
    <ScrollView style={styles.list} contentContainerStyle={styles.content}>
      {header}
      {blocks.map((block) => (
        <ArticleBlock key={block.key} block={block} />
      ))}
      {footer}
    </ScrollView>
  );

  return (
    <>
      <Stack.Screen
        options={{
          title: '',
          headerRight: () =>
            item ? (
              <Pressable onPress={() => void changeSaved()} hitSlop={12}>
                <Ionicons
                  name={saved ? 'bookmark' : 'bookmark-outline'}
                  size={22}
                  color={saved ? colors.accent : colors.text}
                />
              </Pressable>
            ) : null,
        }}
      />
      {item && isThreadsUrl(item.url) ? <ThreadsFrame fill>{list}</ThreadsFrame> : list}
    </>
  );
}

function blocksFor(item: ArticleDetail | null): Block[] {
  if (!item) return [];
  const saved = item.excerpts
    .map((excerpt) => ({ ...excerpt, text: excerpt.text.trim() }))
    .filter((excerpt) => excerpt.text);
  const available = saved.length ? saved : passages(item.rawText || item.summary || '');
  const excerpts: ArticleDetail['excerpts'] = [];
  let used = 0;
  for (const excerpt of available) {
    if (excerpts.length >= MAX_CARDS) break;
    if (excerpts.length > 0 && used >= PREFERRED_CHARS) break;
    excerpts.push(excerpt);
    used += excerpt.text.length;
  }
  if (!excerpts.length) return [];
  const blocks: Block[] = [{ kind: 'label', key: 'excerpts', text: 'Okuma parçaları' }];
  excerpts.forEach((excerpt, index) => {
    blocks.push({
      kind: 'excerpt',
      key: excerpt.id,
      text: excerpt.text,
      badge: excerpts.length > 1 ? `${index + 1} / ${excerpts.length}` : null,
      difficulty: excerpt.difficulty,
      hard: excerpt.hard,
    });
  });
  return blocks;
}

/** Saved article text, used when the excerpt rows were never stored. */
function passages(raw: string): ArticleDetail['excerpts'] {
  const plain = readable(raw);
  if (!plain) return [];
  const built = buildExcerpts(plain);
  if (built.length) {
    return built.map((piece, index) => ({
      id: `body-${index}`,
      text: piece.text,
      difficulty: piece.difficulty,
      hard: piece.hard,
    }));
  }
  return [{ id: 'body', text: plain, difficulty: null, hard: [] }];
}

function readable(raw: string): string {
  const text = raw.trim();
  if (!text) return '';
  return /<[a-z][\s\S]*>/i.test(text) ? htmlToText(text) : text;
}

function ArticleBlock({ block }: { block: Block }) {
  if (block.kind === 'label') return <SectionLabel>{block.text}</SectionLabel>;
  return (
    <Card style={styles.excerpt}>
      {block.badge ? (
        <View style={styles.excerptHeader}>
          <Text style={type.label}>{block.badge}</Text>
          <LevelBadge level={block.difficulty} />
        </View>
      ) : null}
      <GlossText text={block.text} textStyle={type.editor} />
      {block.hard.length ? (
        <View style={styles.words}>
          <Text style={[type.label, { width: '100%' }]}>Zor kelimeler</Text>
          {block.hard.map((w) => (
            <View key={w} style={styles.word}>
              <Text style={styles.wordLabel}>{w}</Text>
              {glossLabel(w) ? <Text style={styles.wordEn}>{glossLabel(w)}</Text> : null}
            </View>
          ))}
        </View>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  list: { flex: 1 },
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
  actions: { gap: space.sm, marginTop: space.lg },
});
