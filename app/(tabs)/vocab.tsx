import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import {
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import Swipeable from 'react-native-gesture-handler/Swipeable';

import { useDb } from '../../src/db/client';
import {
  addPhrase,
  listDueVocab,
  markKnown,
  scheduledVocabCount,
  type VocabCard,
} from '../../src/db/repo/vocab';
import { EmptyState } from '../../src/ui/components';
import { colors, radius, space, type } from '../../src/ui/theme';

function VocabRow({ item, onKnown }: { item: VocabCard; onKnown: (id: string) => void }) {
  const fired = useRef(false);

  return (
    <Swipeable
      friction={2}
      rightThreshold={72}
      overshootRight={false}
      renderRightActions={() => (
        <View style={styles.known}>
          <Ionicons name="checkmark" size={18} color="#fff" />
          <Text style={styles.knownLabel}>Biliyorum</Text>
        </View>
      )}
      onSwipeableRightOpen={() => {
        if (fired.current) return;
        fired.current = true;
        onKnown(item.id);
      }}
    >
      <View style={styles.row}>
        <Text style={type.body}>{item.phrase}</Text>
        <Text style={[type.caption, styles.gloss]}>{item.gloss}</Text>
      </View>
    </Swipeable>
  );
}

export default function VocabScreen() {
  const db = useDb();
  const [phrase, setPhrase] = useState('');
  const [meaning, setMeaning] = useState('');
  const [cards, setCards] = useState<VocabCard[]>([]);
  const [later, setLater] = useState(0);

  const reload = useCallback(async () => {
    const due = await listDueVocab(db);
    const waiting = await scheduledVocabCount(db);
    setCards(due);
    setLater(waiting);
  }, [db]);

  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );

  async function add() {
    const saved = await addPhrase(db, phrase, meaning);
    if (!saved) return;
    setPhrase('');
    setMeaning('');
    await reload();
  }

  async function known(id: string) {
    setCards((prev) => prev.filter((card) => card.id !== id));
    setLater((n) => n + 1);
    await markKnown(db, id);
  }

  const ready = phrase.trim().length > 0 && meaning.trim().length > 0;

  return (
    <KeyboardAvoidingView
      style={styles.root}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <View style={styles.form}>
        <TextInput
          value={phrase}
          onChangeText={setPhrase}
          placeholder="Kelime veya ifade"
          placeholderTextColor={colors.muted}
          style={styles.input}
        />
        <TextInput
          value={meaning}
          onChangeText={setMeaning}
          placeholder="İngilizce anlamı"
          placeholderTextColor={colors.muted}
          style={styles.input}
          onSubmitEditing={() => {
            if (ready) void add();
          }}
        />
        <Pressable
          onPress={() => void add()}
          disabled={!ready}
          style={({ pressed }) => [styles.add, !ready && styles.addOff, pressed && ready && { opacity: 0.8 }]}
        >
          <Ionicons name="add" size={18} color="#fff" />
          <Text style={styles.addLabel}>Ekle</Text>
        </Pressable>
        <Text style={[type.caption, styles.hint]}>
          Sola kaydır: bunu biliyorum. Kelime bir süre sonra yine gelir.
          {later > 0 ? ` ${later} kelime sonra tekrar edilecek.` : ''}
        </Text>
      </View>

      <FlatList
        data={cards}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        keyboardShouldPersistTaps="handled"
        renderItem={({ item }) => <VocabRow item={item} onKnown={(id) => void known(id)} />}
        ListEmptyComponent={
          <EmptyState
            icon="school-outline"
            title={later > 0 ? 'Bugünlük bitti' : 'Kelime yok'}
            body={
              later > 0
                ? `${later} kelime sonra tekrar edilecek.`
                : 'Bir kelime ekle, okurken bir kelimeye dokun, ya da Bugün’de bir cümle gönder.'
            }
          />
        }
      />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  form: {
    paddingHorizontal: space.lg,
    paddingTop: space.lg,
    gap: space.sm,
  },
  input: {
    ...type.body,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: space.md,
    paddingVertical: space.md,
  },
  add: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.xs,
    backgroundColor: colors.accent,
    borderRadius: radius.md,
    paddingVertical: space.md,
  },
  addOff: { backgroundColor: colors.muted },
  addLabel: { color: '#fff', fontSize: 15, fontWeight: '600' },
  hint: { lineHeight: 18, marginBottom: space.sm },
  list: { padding: space.lg, paddingTop: space.sm, flexGrow: 1 },
  row: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: space.lg,
    marginBottom: space.sm,
  },
  gloss: { marginTop: space.xs },
  known: {
    width: 112,
    marginBottom: space.sm,
    marginLeft: space.sm,
    borderRadius: radius.md,
    backgroundColor: colors.success,
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.xs,
    paddingHorizontal: space.sm,
  },
  knownLabel: { color: '#fff', fontSize: 13, fontWeight: '600', textAlign: 'center' },
});
