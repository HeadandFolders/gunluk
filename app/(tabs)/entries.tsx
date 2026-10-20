import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { listCorrectedEntryIds } from '../../src/db/repo/corrections';
import { useDb } from '../../src/db/client';
import { createEntry, searchEntries } from '../../src/db/repo/entries';
import type { Entry } from '../../src/db/schema';
import { formatDateTr, formatTime } from '../../src/lib/turkish';
import { EmptyState } from '../../src/ui/components';
import { colors, radius, space, type } from '../../src/ui/theme';

export default function EntriesScreen() {
  const db = useDb();
  const [query, setQuery] = useState('');
  const [entries, setEntries] = useState<Entry[]>([]);
  const [corrected, setCorrected] = useState<Set<string>>(new Set());

  const load = useCallback(
    async (q: string) => {
      const [rows, reviewed] = await Promise.all([searchEntries(db, q), listCorrectedEntryIds(db)]);
      setEntries(rows);
      setCorrected(reviewed);
    },
    [db],
  );

  useFocusEffect(
    useCallback(() => {
      load(query);
    }, [load, query]),
  );

  function onChangeQuery(next: string) {
    setQuery(next);
    load(next);
  }

  async function newEntry() {
    const id = await createEntry(db);
    router.push(`/entry/${id}`);
  }

  return (
    <View style={styles.root}>
      <View style={styles.searchRow}>
        <Ionicons name="search" size={18} color={colors.muted} />
        <TextInput
          value={query}
          onChangeText={onChangeQuery}
          placeholder="Ara…"
          placeholderTextColor={colors.muted}
          style={styles.searchInput}
          autoCorrect={false}
        />
      </View>

      <FlatList
        data={entries}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        ListEmptyComponent={
          <EmptyState
            icon="book-outline"
            title={query ? 'Sonuç yok' : 'Günlük boş'}
            body={
              query
                ? 'Farklı bir kelime dene.'
                : 'Sağ alttaki butona basarak ilk yazını ekle.'
            }
          />
        }
        renderItem={({ item }) => (
          <Pressable
            onPress={() =>
              router.push(corrected.has(item.id) ? `/correction/${item.id}` : `/entry/${item.id}`)
            }
            style={({ pressed }) => [styles.row, pressed && { opacity: 0.7 }]}
          >
            <View style={styles.rowHeader}>
              <Text style={type.label}>{formatDateTr(item.createdAt)}</Text>
              <Text style={type.caption}>
                {formatTime(item.createdAt)} · {item.wordCount} kelime
              </Text>
            </View>
            <Text numberOfLines={2} style={[type.body, { marginTop: space.xs }]}>
              {item.bodyTr.trim() || 'Boş yazı'}
            </Text>
          </Pressable>
        )}
      />

      <Pressable
        onPress={newEntry}
        style={({ pressed }) => [styles.fab, pressed && { opacity: 0.85 }]}
      >
        <Ionicons name="add" size={28} color="#fff" />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    margin: space.lg,
    marginBottom: space.sm,
    paddingHorizontal: space.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
  },
  searchInput: { flex: 1, paddingVertical: space.md, fontSize: 16, color: colors.text },
  list: { paddingHorizontal: space.lg, paddingBottom: space.xxl * 3 },
  row: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: space.lg,
    marginBottom: space.sm,
  },
  rowHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  fab: {
    position: 'absolute',
    right: space.lg,
    bottom: space.xl,
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 4,
  },
});
