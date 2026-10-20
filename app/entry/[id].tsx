import { Ionicons } from '@expo/vector-icons';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import {
  Alert,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { getEntryImageUri } from '../../src/db/repo/capture';
import { useDb } from '../../src/db/client';
import { deleteEntry, getEntry, updateEntryBody, updateEntryNative } from '../../src/db/repo/entries';
import { getPrompt, markPromptUsed } from '../../src/db/repo/prompts';
import { countWords, formatDateTr } from '../../src/lib/turkish';
import { colors, radius, space, type } from '../../src/ui/theme';
import { GlossText } from '../../src/read/GlossText';

const AUTOSAVE_MS = 600;

export default function EntryScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const db = useDb();
  const insets = useSafeAreaInsets();

  const [body, setBody] = useState('');
  const [nativeNote, setNativeNote] = useState('');
  const [imageUri, setImageUri] = useState<string | null>(null);
  const [createdAt, setCreatedAt] = useState<number | null>(null);
  const [promptText, setPromptText] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [loaded, setLoaded] = useState(false);

  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const promptLinked = useRef(false);
  const nativeRef = useRef('');

  useEffect(() => {
    let active = true;
    (async () => {
      const row = await getEntry(db, id);
      if (!active || !row) return;
      setBody(row.bodyTr);
      nativeRef.current = row.bodyNative ?? '';
      setNativeNote(row.bodyNative ?? '');
      setCreatedAt(row.createdAt);
      const page = await getEntryImageUri(db, id);
      if (!active) return;
      setImageUri(page);
      setLoaded(true);
      if (row.promptId) {
        const p = await getPrompt(db, row.promptId);
        if (active && p) setPromptText(p.textTr);
      }
    })();
    return () => {
      active = false;
    };
  }, [db, id]);

  // Flush any pending autosave when leaving the screen, so a fast back-press
  // can't lose the last few keystrokes.
  useEffect(() => {
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  function onChange(next: string) {
    setBody(next);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void save(next), AUTOSAVE_MS);
  }

  function onNative(next: string) {
    nativeRef.current = next;
    setNativeNote(next);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void save(body), AUTOSAVE_MS);
  }

  async function save(text: string) {
    setSaving(true);
    await updateEntryBody(db, id, text);
    await updateEntryNative(db, id, nativeRef.current);

    if (!promptLinked.current && text.trim()) {
      const row = await getEntry(db, id);
      if (row?.promptId) {
        await markPromptUsed(db, row.promptId, id);
        promptLinked.current = true;
      }
    }
    setSaving(false);
  }

  /** Autosave is debounced, so flush it first — otherwise the correction would
   *  run against whatever was last written to the database, not what's on screen. */
  async function openCorrections() {
    if (timer.current) clearTimeout(timer.current);
    await save(body);
    router.push(`/correction/${id}`);
  }

  function confirmDelete() {
    Alert.alert('Yazıyı sil', 'Bu yazı kalıcı olarak silinecek.', [
      { text: 'Vazgeç', style: 'cancel' },
      {
        text: 'Sil',
        style: 'destructive',
        onPress: async () => {
          if (timer.current) clearTimeout(timer.current);
          await deleteEntry(db, id);
          router.back();
        },
      },
    ]);
  }

  return (
    <KeyboardAvoidingView
      style={styles.root}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <Stack.Screen
        options={{
          title: createdAt ? formatDateTr(createdAt) : '',
          headerRight: () => (
            <Pressable onPress={confirmDelete} hitSlop={12}>
              <Ionicons name="trash-outline" size={20} color={colors.muted} />
            </Pressable>
          ),
        }}
      />

      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {promptText ? (
          <View style={styles.promptBox}>
            <Text style={type.caption}>Günün sorusu</Text>
            <Text style={[type.body, { marginTop: 2 }]}>{promptText}</Text>
          </View>
        ) : null}

        {imageUri ? <Image source={{ uri: imageUri }} style={styles.page} resizeMode="contain" /> : null}

        {imageUri && body.trim() ? (
          <View style={styles.scanned}>
            <Text style={type.caption}>Sayfadaki yazı</Text>
            <GlossText text={body} textStyle={type.editor} />
          </View>
        ) : null}

        <TextInput
          value={body}
          onChangeText={onChange}
          multiline
          autoFocus={loaded && body.length === 0}
          placeholder="Bugün neler oldu?"
          placeholderTextColor={colors.muted}
          style={styles.editor}
          textAlignVertical="top"
        />

        <Text style={[type.caption, { marginTop: space.lg }]}>Kendi dilinde</Text>
        <TextInput
          value={nativeNote}
          onChangeText={onNative}
          multiline
          placeholder="İsteğe bağlı not"
          placeholderTextColor={colors.muted}
          style={styles.native}
          textAlignVertical="top"
        />
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: space.md + insets.bottom }]}>
        <View>
          <Text style={type.caption}>{countWords(body)} kelime</Text>
          <Text style={type.caption}>{saving ? 'Kaydediliyor…' : 'Kaydedildi'}</Text>
        </View>

        <Pressable
          onPress={openCorrections}
          disabled={!body.trim()}
          style={({ pressed }) => [
            styles.correctButton,
            !body.trim() && styles.correctButtonOff,
            pressed && { opacity: 0.8 },
          ]}
        >
          <Ionicons name="sparkles-outline" size={18} color="#fff" />
          <Text style={styles.correctLabel}>Düzelt</Text>
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { padding: space.lg, paddingBottom: space.xxl, flexGrow: 1 },
  page: {
    width: '100%',
    height: 180,
    marginBottom: space.lg,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceAlt,
  },
  scanned: { marginBottom: space.lg },
  promptBox: {
    backgroundColor: colors.accentSoft,
    borderRadius: radius.md,
    padding: space.md,
    marginBottom: space.lg,
  },
  editor: { ...type.editor, flex: 1, minHeight: 240 },
  native: { ...type.body, minHeight: 80, marginTop: space.xs },
  footer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    backgroundColor: colors.surface,
  },
  correctButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    backgroundColor: colors.accent,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    borderRadius: radius.md,
  },
  correctButtonOff: { backgroundColor: colors.muted },
  correctLabel: { color: '#fff', fontSize: 15, fontWeight: '600' },
});
