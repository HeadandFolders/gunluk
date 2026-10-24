import { useFonts } from 'expo-font';
import { Tabs, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { useDb } from '../db/client';
import { Button, Card } from '../ui/components';
import { colors, radius, space, type } from '../ui/theme';
import { gradeTranslation } from './grade';
import { prepareDeathPool } from './prepare';
import {
  attachIfIdle,
  goNext,
  loadDeath,
  recordGrade,
  restartRun,
  switchKind,
  type DeathKind,
  type DeathView,
} from './store';

export function Deathmode() {
  const db = useDb();
  const [fontsLoaded] = useFonts({
    PressStart2P: require('../../assets/fonts/PressStart2P-Regular.ttf'),
  });
  const [view, setView] = useState<DeathView | null>(null);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const reload = useCallback(async () => {
    const next = await loadDeath(db);
    setView(next);
    if (next.phase === 'prompt') setDraft(next.answer);
  }, [db]);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      void (async () => {
        try {
          await reload();
          await prepareDeathPool(db);
          await attachIfIdle(db);
          if (alive) await reload();
        } catch {
          if (alive) setView((prev) => prev);
        }
      })();
      return () => {
        alive = false;
      };
    }, [db, reload]),
  );

  async function choose(kind: DeathKind) {
    if (busy) return;
    setProblem(null);
    await switchKind(db, kind);
    await reload();
  }

  async function submit() {
    if (!view?.item || busy) return;
    const answer = draft.trim();
    if (!answer) return;
    setBusy(true);
    setProblem(null);
    try {
      const reference = view.item.source === 'reverso' ? view.item.turkish : null;
      const grade = await gradeTranslation(db, view.item.english, answer, reference);
      await recordGrade(db, answer, grade);
      await reload();
    } catch (err) {
      setProblem(err instanceof Error ? err.message : 'Düzeltme alınamadı. Cümlen duruyor.');
    } finally {
      setBusy(false);
    }
  }

  async function next() {
    if (busy) return;
    setProblem(null);
    await goNext(db);
    await reload();
  }

  async function restart() {
    if (busy) return;
    setProblem(null);
    await restartRun(db);
    await prepareDeathPool(db);
    await attachIfIdle(db);
    await reload();
  }

  const mistakes = view?.mistakes ?? 0;

  return (
    <View style={styles.screen}>
      <Tabs.Screen
        options={{
          headerRight: () => <MistakeCounter mistakes={mistakes} pixel={fontsLoaded} />,
        }}
      />
      <View style={styles.toggle}>
        <Toggle label="Cümle" active={view?.kind === 'sentence'} onPress={() => void choose('sentence')} />
        <Toggle label="Paragraf" active={view?.kind === 'paragraph'} onPress={() => void choose('paragraph')} />
      </View>
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        {view?.phase === 'over' ? (
          <GameOver view={view} onRestart={() => void restart()} />
        ) : view?.item ? (
          <Card>
            <Text style={type.body}>{view.item.english}</Text>
            {view.phase === 'prompt' ? (
              <>
                <TextInput
                  value={draft}
                  onChangeText={setDraft}
                  placeholder="Türkçe çevirin"
                  placeholderTextColor={colors.muted}
                  multiline
                  style={styles.input}
                />
                {problem ? <Text style={styles.problem}>{problem}</Text> : null}
                <Button label={busy ? 'Bakılıyor…' : 'Gönder'} onPress={() => void submit()} />
              </>
            ) : view.grade ? (
              <GradeBlock grade={view.grade} onNext={() => void next()} />
            ) : null}
          </Card>
        ) : (
          <Card>
            <Text style={type.body}>
              {view?.kind === 'paragraph' ? 'Paragraflar' : 'Cümleler'} Wi-Fi’de hazırlanınca burada açılır.
            </Text>
          </Card>
        )}
      </ScrollView>
    </View>
  );
}

function MistakeCounter({ mistakes, pixel }: { mistakes: number; pixel: boolean }) {
  return (
    <Text style={[styles.counter, pixel ? styles.pixel : styles.fallback]} numberOfLines={2}>
      {`MISTAKES ${mistakes}/10`}
    </Text>
  );
}

function Toggle({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  return (
    <Text onPress={onPress} style={[styles.chip, active ? styles.chipOn : null]}>
      {label}
    </Text>
  );
}

function GradeBlock({
  grade,
  onNext,
}: {
  grade: { corrected: string; notes: string };
  onNext: () => void;
}) {
  return (
    <View style={styles.grade}>
      <Text style={type.label}>Doğru çeviri</Text>
      <Text style={[type.body, styles.gap]}>{grade.corrected}</Text>
      {grade.notes ? (
        <>
          <Text style={type.label}>Notlar</Text>
          <Text style={[type.body, styles.gap]}>{grade.notes}</Text>
        </>
      ) : null}
      <Button label="Sonraki" onPress={onNext} />
    </View>
  );
}

function GameOver({ view, onRestart }: { view: DeathView; onRestart: () => void }) {
  return (
    <Card>
      <Text style={type.heading}>Bitti</Text>
      <Text style={[type.body, styles.gap]}>
        {view.cleared} çeviri · {view.mistakes}/10 hata
      </Text>
      <Text style={[type.caption, styles.gap]}>En iyi tur: {view.bestCleared} çeviri</Text>
      {view.grade ? (
        <>
          <Text style={type.label}>Son düzeltme</Text>
          <Text style={[type.body, styles.gap]}>{view.grade.corrected}</Text>
          {view.grade.notes ? <Text style={[type.caption, styles.gap]}>{view.grade.notes}</Text> : null}
        </>
      ) : null}
      <Button label="Yeniden" onPress={onRestart} />
    </Card>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  toggle: {
    flexDirection: 'row',
    gap: space.sm,
    paddingHorizontal: space.lg,
    paddingTop: space.md,
  },
  chip: {
    ...type.label,
    color: colors.text,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    overflow: 'hidden',
  },
  chipOn: { backgroundColor: colors.accentSoft, borderColor: colors.accent, color: colors.accent },
  body: { padding: space.lg, paddingBottom: space.xxl },
  input: {
    ...type.editor,
    minHeight: 120,
    marginTop: space.md,
    marginBottom: space.md,
    padding: space.md,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceAlt,
    textAlignVertical: 'top',
  },
  problem: { ...type.caption, color: colors.danger, marginBottom: space.sm },
  grade: { marginTop: space.lg },
  gap: { marginTop: space.xs, marginBottom: space.md },
  counter: { marginRight: space.lg, textAlign: 'right', maxWidth: 148 },
  pixel: { fontFamily: 'PressStart2P', fontSize: 8, lineHeight: 14, color: colors.text },
  fallback: { fontFamily: 'monospace', fontSize: 11, letterSpacing: 0.5, color: colors.text },
});
