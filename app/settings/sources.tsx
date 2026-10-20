import { Stack, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { DeviceEventEmitter, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';

import { discoverFeeds } from '../../src/agents/discover';
import { onWifi } from '../../src/agents/schedule';
import { fetchSourceFeeds, probeFeed } from '../../src/agents/scour';
import { ARTICLES_CHANGED } from '../../src/agents/user-scour';
import { useDb } from '../../src/db/client';
import { addSource, listSources, removeSource, setSourceActive, type SourceRow } from '../../src/db/repo/sources';
import { LlmError } from '../../src/llm/types';
import { Button, Card } from '../../src/ui/components';
import { colors, radius, space, type } from '../../src/ui/theme';

export default function SourcesScreen() {
  const db = useDb();
  const [rows, setRows] = useState<SourceRow[]>([]);
  const [url, setUrl] = useState('');
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const searching = useRef(false);

  const reload = useCallback(async () => {
    setRows(await listSources(db));
  }, [db]);

  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );

  async function toggle(row: SourceRow, active: boolean) {
    setRows((prev) => prev.map((item) => (item.id === row.id ? { ...item, active } : item)));
    await setSourceActive(db, row.id, active);
  }

  async function add() {
    setMessage(null);
    try {
      const feedUrl = new URL(url.trim()).toString();
      const probed = await probeFeed(feedUrl);
      const saved = await addSource(db, { title: title.trim() || probed.title, feedUrl, addedBy: 'user' });
      setUrl('');
      setTitle('');
      await reload();
      setMessage(saved.status === 'exists' ? 'Bu kaynak zaten açık.' : 'Kaynak eklendi.');
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Kaynak eklenemedi.');
    }
  }

  async function discover() {
    if (searching.current) return;
    setMessage(null);
    if (!(await onWifi())) {
      setMessage('Wi-Fi yok. Mobil veriyle kaynak aranmaz.');
      return;
    }
    searching.current = true;
    setMessage('Wi-Fi’de arka planda aranıyor.');
    try {
      const result = await discoverFeeds(db);
      if (result.sources.length) {
        await fetchSourceFeeds(db, result.sources);
        DeviceEventEmitter.emit(ARTICLES_CHANGED);
      }
      await reload();
      setMessage(
        result.added > 0 ? `${result.added} yeni kaynak eklendi.` : 'Yeni bir akış doğrulanamadı.',
      );
    } catch (err) {
      setMessage(err instanceof LlmError ? err.message : 'Wi-Fi açıkken arama yeniden denenecek.');
    } finally {
      searching.current = false;
    }
  }

  async function remove(id: string) {
    setRows((prev) => prev.filter((row) => row.id !== id));
    await removeSource(db, id);
  }

  return (
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: 'Kaynaklar' }} />
      <Card>
        <TextInput
          value={title}
          onChangeText={setTitle}
          placeholder="Ad (isteğe bağlı)"
          placeholderTextColor={colors.muted}
          style={styles.input}
        />
        <TextInput
          value={url}
          onChangeText={setUrl}
          placeholder="https://…/feed"
          placeholderTextColor={colors.muted}
          autoCapitalize="none"
          autoCorrect={false}
          style={[styles.input, { marginTop: space.sm }]}
        />
        <View style={styles.actions}>
          <Button label="Ekle" icon="add" onPress={() => void add()} />
        </View>
        <View style={styles.actions}>
          <Button
            label="İlgi alanlarına göre bul"
            icon="search"
            variant="secondary"
            onPress={() => {
              void discover();
            }}
          />
        </View>
        {message ? <Text style={[type.caption, styles.message]}>{message}</Text> : null}
      </Card>

      {rows.map((row) => (
        <Card key={row.id} style={styles.card}>
          <View style={styles.top}>
            <View style={{ flex: 1 }}>
              <Text style={type.body}>{row.title}</Text>
              <Text style={type.caption} numberOfLines={1}>
                {row.feedUrl}
              </Text>
            </View>
            <Switch value={row.active} onValueChange={(active) => void toggle(row, active)} />
          </View>
          {row.removable ? (
            <Pressable onPress={() => void remove(row.id)}>
              <Text style={styles.remove}>Sil</Text>
            </Pressable>
          ) : null}
        </Card>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: space.lg, paddingBottom: space.xxl },
  input: {
    ...type.body,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    padding: space.sm,
  },
  actions: { marginTop: space.sm },
  message: { marginTop: space.sm },
  card: { marginTop: space.sm },
  top: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  remove: { color: colors.danger, marginTop: space.sm, fontWeight: '600' },
});
