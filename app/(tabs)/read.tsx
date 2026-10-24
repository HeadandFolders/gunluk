import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  DeviceEventEmitter,
  FlatList,
  InteractionManager,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import Swipeable from 'react-native-gesture-handler/Swipeable';

import { fillSuggestionQuery } from '../../src/agents/topics';
import { isBookSource } from '../../src/agents/book-sources';
import { latestBookPostError } from '../../src/agents/scour';
import { useDb } from '../../src/db/client';
import { ensureReadingPack } from '../../src/db/seed';
import {
  clearLead,
  listArticles,
  listTopics,
  markUninterested,
  type ArticleListItem,
  type Topic,
} from '../../src/db/repo/articles';
import {
  addSuggestion,
  listSuggestions,
  removeSuggestion,
  type Suggestion,
} from '../../src/db/repo/suggestions';
import { pendingShareCount } from '../../src/agents/shares';
import { ARTICLES_CHANGED } from '../../src/agents/ScourListener';
import { SUGGESTIONS_CHANGED } from '../../src/share/inbox';
import { isThreadsUrl } from '../../src/lib/threads';
import { EmptyState, LevelBadge, ThreadsFrame } from '../../src/ui/components';
import { colors, radius, space, type } from '../../src/ui/theme';

const SAVED = '__saved__';

function Chip({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.chip, active && styles.chipActive, pressed && { opacity: 0.7 }]}
    >
      <Text style={[styles.chipLabel, active && styles.chipLabelActive]}>{label}</Text>
    </Pressable>
  );
}

const ArticleRow = memo(function ArticleRow({
  item,
  topicLabel,
  onUninterested,
}: {
  item: ArticleListItem;
  topicLabel: string | null;
  onUninterested: (item: ArticleListItem) => void;
}) {
  const threads = isThreadsUrl(item.url);
  const fired = useRef(false);
  const card = (
    <Pressable
      onPress={() =>
        router.push({ pathname: '/article/[id]', params: { id: item.id, title: item.title } })
      }
      style={({ pressed }) => [
        styles.row,
        threads && styles.rowThreads,
        item.fresh && styles.rowFresh,
        item.readState === 'read' && styles.rowRead,
        pressed && { opacity: 0.7 },
      ]}
    >
      <View style={styles.rowHeader}>
        <Text style={[type.label, item.fresh && styles.freshText]} numberOfLines={1}>
          {item.sourceTitle ?? ''}
          {topicLabel ? ` · ${topicLabel}` : ''}
        </Text>
        <View style={styles.rowMeta}>
          {item.liked ? <Ionicons name="heart" size={14} color={colors.accent} /> : null}
          {item.readState === 'saved' ? (
            <Ionicons name="bookmark" size={14} color={colors.accent} />
          ) : null}
          {item.readState === 'read' ? (
            <Ionicons name="checkmark-circle" size={14} color={colors.success} />
          ) : null}
          <LevelBadge level={item.difficulty} />
        </View>
      </View>
      <Text style={[type.heading, styles.title]} numberOfLines={2}>
        {item.title}
      </Text>
      {item.preview ? (
        <Text style={[type.body, styles.preview, item.fresh && styles.freshText]} numberOfLines={3}>
          {item.preview}
        </Text>
      ) : null}
    </Pressable>
  );

  return (
    <Swipeable
      friction={2}
      rightThreshold={72}
      overshootRight={false}
      renderRightActions={() => (
        <View style={styles.uninterested}>
          <Ionicons name="close" size={18} color="#fff" />
          <Text style={styles.uninterestedLabel}>Uninterested</Text>
        </View>
      )}
      onSwipeableRightOpen={() => {
        if (fired.current) return;
        fired.current = true;
        onUninterested(item);
      }}
    >
      {threads ? <ThreadsFrame>{card}</ThreadsFrame> : card}
    </Swipeable>
  );
});

function SuggestionBox({
  suggestions,
  draft,
  pending,
  onChangeDraft,
  onAdd,
  onRemove,
}: {
  suggestions: Suggestion[];
  draft: string;
  pending: number;
  onChangeDraft: (value: string) => void;
  onAdd: () => void;
  onRemove: (id: string) => void;
}) {
  return (
    <View style={styles.suggest}>
      <Text style={type.label}>Bunu da oku</Text>
      <View style={styles.suggestRow}>
        <TextInput
          value={draft}
          onChangeText={onChangeDraft}
          onSubmitEditing={onAdd}
          placeholder="Heyecanlı olduğun bir konu"
          placeholderTextColor={colors.muted}
          style={styles.suggestInput}
          returnKeyType="done"
        />
        <Pressable onPress={onAdd} style={styles.suggestAdd} hitSlop={8}>
          <Text style={styles.suggestAddLabel}>Ekle</Text>
        </Pressable>
      </View>
      <Text style={styles.suggestHint}>
        İngilizce yazsan da öneriler Türkçe kalır. Bir yazının bağlantısını da paylaşabilirsin.
      </Text>
      {pending > 0 ? <Text style={styles.suggestHint}>Bağlantı okunuyor…</Text> : null}
      {suggestions.length ? (
        <View style={styles.suggestChips}>
          {suggestions.map((item) => (
            <View key={item.id} style={styles.suggestChip}>
              <Text style={styles.suggestChipLabel}>{item.label}</Text>
              {item.queryTr && item.queryTr !== item.label ? (
                <Text style={styles.suggestChipTr}>{item.queryTr}</Text>
              ) : null}
              <Pressable onPress={() => onRemove(item.id)} hitSlop={8}>
                <Ionicons name="close" size={14} color={colors.muted} />
              </Pressable>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

export default function ReadScreen() {
  const db = useDb();
  const sqlite = useSQLiteContext();
  const listRef = useRef<FlatList<ArticleListItem>>(null);
  const request = useRef(0);
  const [topics, setTopics] = useState<Topic[]>([]);
  const [filter, setFilter] = useState<string | null>(null);
  const filterRef = useRef(filter);
  filterRef.current = filter;
  const [articles, setArticles] = useState<ArticleListItem[]>([]);
  const [ready, setReady] = useState(false);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [draft, setDraft] = useState('');
  const [pendingShares, setPendingShares] = useState(0);
  const [bookError, setBookError] = useState<string | null>(null);

  const focused = useRef(false);
  const loadFeed = useCallback(async (pinLead = false) => {
    const ticket = ++request.current;
    const next = filterRef.current;
    const query = next === SAVED ? { saved: true as const } : { topic: next };
    const keep = (rows: ArticleListItem[]) => {
      if (next === SAVED) return rows.filter((row) => row.readState === 'saved');
      if (next) return rows.filter((row) => row.topic === next);
      return rows;
    };
    const listed = async () => {
      try {
        return keep(await listArticles(db, query, 80, pinLead && next == null));
      } catch {
        return [] as ArticleListItem[];
      }
    };
    let [nextArticles, nextTopics, nextSuggestions, pending] = await Promise.all([
      listed(),
      listTopics(db),
      listSuggestions(db),
      pendingShareCount(db),
    ]);
    if (ticket !== request.current) return;
    if (nextArticles.length === 0 && next == null) {
      await ensureReadingPack(sqlite);
      if (ticket !== request.current) return;
      nextArticles = await listed();
    }
    if (ticket !== request.current) return;
    const note =
      next == null && !nextArticles.some((row) => isBookSource(row.sourceId))
        ? await latestBookPostError(db).catch(() => null)
        : null;
    if (ticket !== request.current) return;
    setTopics(nextTopics);
    setSuggestions(nextSuggestions);
    setPendingShares(pending);
    setArticles(nextArticles);
    setBookError(note);
    setReady(true);
  }, [db, sqlite]);

  const skipFilterLoad = useRef(true);
  useEffect(() => {
    if (skipFilterLoad.current) {
      skipFilterLoad.current = false;
      return;
    }
    listRef.current?.scrollToOffset({ offset: 0, animated: false });
    void loadFeed();
  }, [filter, loadFeed]);

  useFocusEffect(
    useCallback(() => {
      focused.current = true;
      const handle = InteractionManager.runAfterInteractions(() => {
        void loadFeed(filterRef.current == null);
      });
      return () => {
        focused.current = false;
        handle.cancel();
        void clearLead(db);
      };
    }, [loadFeed]),
  );

  useEffect(() => {
    const subs = [SUGGESTIONS_CHANGED, ARTICLES_CHANGED].map((event) =>
      DeviceEventEmitter.addListener(event, () => {
        void loadFeed(focused.current && filterRef.current == null);
      }),
    );
    return () => subs.forEach((sub) => sub.remove());
  }, [loadFeed]);

  async function addTopic() {
    const suggestion = await addSuggestion(db, draft);
    setDraft('');
    await loadFeed();
    if (!suggestion || suggestion.queryTr) return;
    try {
      await fillSuggestionQuery(db, suggestion);
      await loadFeed();
    } catch {
      // The Wi-Fi pass names the topic in Turkish later.
    }
  }

  async function dropTopic(id: string) {
    setSuggestions((prev) => prev.filter((item) => item.id !== id));
    await removeSuggestion(db, id);
    await loadFeed();
  }

  const labelFor = useMemo(() => new Map(topics.map((t) => [t.id, t.label])), [topics]);

  async function uninterested(item: ArticleListItem) {
    // Drop the row in place. Reloading would re-rank the whole list because
    // the swipe also lowers that topic's weight, and that weight is only for
    // the next fetch.
    request.current += 1;
    setArticles((prev) => prev.filter((row) => row.id !== item.id));
    await markUninterested(db, item.id);
  }

  return (
    <View style={styles.root}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.chipBar}
        contentContainerStyle={styles.chipRow}
      >
        <Chip label="Hepsi" active={filter === null} onPress={() => setFilter(null)} />
        <Chip label="Kaydedilenler" active={filter === SAVED} onPress={() => setFilter(SAVED)} />
        {topics.map((t) => (
          <Chip
            key={t.id}
            label={t.label}
            active={filter === t.id}
            onPress={() => setFilter((current) => (current === t.id ? null : t.id))}
          />
        ))}
      </ScrollView>

      <SuggestionBox
        suggestions={suggestions}
        draft={draft}
        pending={pendingShares}
        onChangeDraft={setDraft}
        onAdd={() => void addTopic()}
        onRemove={(id) => void dropTopic(id)}
      />

      {bookError ? <Text style={[type.caption, styles.bookError]}>{bookError}</Text> : null}

      <FlatList
        ref={listRef}
        style={styles.feed}
        data={articles}
        extraData={filter}
        keyExtractor={(item) => item.id}
        initialNumToRender={6}
        maxToRenderPerBatch={6}
        windowSize={7}
        contentContainerStyle={styles.list}
        ListEmptyComponent={
          filter === SAVED ? (
            <EmptyState
              icon="bookmark-outline"
              title="Kayıtlı yazı yok"
              body="Bir yazıyı açıp yer imi simgesine bas."
            />
          ) : filter ? (
            <EmptyState
              icon="newspaper-outline"
              title="Bu etikette yazı yok"
              body="Hepsi, bütün yazıları geri getirir."
            />
          ) : !ready ? (
            <ActivityIndicator color={colors.accent} style={styles.loading} />
          ) : null
        }
        renderItem={({ item }) => (
          <ArticleRow
            item={item}
            topicLabel={item.topic ? (labelFor.get(item.topic) ?? null) : null}
            onUninterested={uninterested}
          />
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  chipBar: { flexGrow: 0 },
  chipRow: { paddingHorizontal: space.lg, paddingVertical: space.md, gap: space.sm },
  chip: {
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  chipActive: { backgroundColor: colors.accent, borderColor: colors.accent },
  chipLabel: { fontSize: 14, color: colors.text },
  chipLabelActive: { color: '#fff', fontWeight: '600' },
  feed: { flex: 1 },
  loading: { marginTop: space.xl },
  list: { paddingHorizontal: space.lg, paddingBottom: space.xxl },
  suggest: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: space.md,
    marginHorizontal: space.lg,
    marginBottom: space.sm,
  },
  suggestRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginTop: space.sm },
  suggestInput: {
    flex: 1,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    fontSize: 16,
    color: colors.text,
    backgroundColor: colors.bg,
  },
  suggestAdd: {
    backgroundColor: colors.accent,
    borderRadius: radius.sm,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
  },
  suggestAddLabel: { color: '#fff', fontWeight: '600' },
  suggestHint: { ...type.caption, marginTop: space.sm },
  bookError: {
    color: colors.danger,
    marginHorizontal: space.lg,
    marginBottom: space.sm,
  },
  suggestChips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs, marginTop: space.sm },
  suggestChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    backgroundColor: colors.accentSoft,
    borderRadius: 999,
    paddingLeft: space.sm,
    paddingRight: space.xs,
    paddingVertical: 4,
  },
  suggestChipLabel: { fontSize: 14, color: colors.text },
  suggestChipTr: { fontSize: 12, color: colors.muted },
  row: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: space.lg,
    marginBottom: space.sm,
  },
  rowThreads: { marginBottom: 0, borderWidth: 0, borderRadius: radius.sm },
  rowFresh: {
    backgroundColor: colors.fresh,
    borderColor: colors.freshBorder,
    borderWidth: 2,
  },
  freshText: { color: colors.text },
  rowRead: { opacity: 0.6 },
  rowHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: space.sm,
  },
  rowMeta: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  title: { marginTop: space.xs, fontSize: 18 },
  preview: { marginTop: space.xs, color: colors.muted, fontSize: 15, lineHeight: 22 },
  uninterested: {
    width: 128,
    marginBottom: space.sm,
    marginLeft: space.sm,
    borderRadius: radius.md,
    backgroundColor: colors.danger,
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.xs,
    paddingHorizontal: space.sm,
  },
  uninterestedLabel: { color: '#fff', fontSize: 13, fontWeight: '600', textAlign: 'center' },
});
