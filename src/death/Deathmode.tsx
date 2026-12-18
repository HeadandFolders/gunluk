import { useFonts } from 'expo-font';
import { Tabs, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import Animated, { Easing, runOnJS, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { subscribeUnmetered } from '../agents/wifi';
import { useDb } from '../db/client';
import { isGameSoundOn } from '../game/score';
import { playKeyFeedback, prepareGameAudio, setGameSoundEnabled } from '../game/sounds';
import { arcade } from '../game/theme';
import { Button, Card } from '../ui/components';
import { colors, radius, space, type } from '../ui/theme';
import { gradeTranslation } from './grade';
import {
  PREPARE_TARGET,
  hydratePrep,
  prepareSelected,
  prepSnapshot,
  resetOrphanedPrep,
  stockTatoeba,
  subscribePrep,
  type PrepState,
} from './prepare';
import {
  clearPrepMode,
  goNext,
  loadDeath,
  READY_MIN,
  recordGrade,
  returnToLobby,
  startRun,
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
  const [wifi, setWifi] = useState(false);
  const [prep, setPrep] = useState<PrepState>(prepSnapshot);

  const reload = useCallback(async () => {
    const next = await loadDeath(db);
    setView(next);
    if (next.phase === 'prompt') setDraft(next.answer);
  }, [db]);

  useEffect(() => subscribeUnmetered(setWifi), []);

  useEffect(() => {
    void prepareGameAudio();
  }, []);

  useEffect(() => {
    void resetOrphanedPrep(db).then(() => hydratePrep(db));
    return subscribePrep((next) => {
      setPrep(next);
      if (!next.running || !next.kind) return;
      setView((prev) => (prev && prev.kind === next.kind ? { ...prev, ready: next.ready } : prev));
    });
  }, [db]);

  useEffect(() => {
    if (prep.running) return;
    void reload();
  }, [prep.running, prep.ready, reload]);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      void reload().catch(() => {
        if (alive) setView((prev) => prev);
      });
      void isGameSoundOn(db).then((on) => {
        if (alive) setGameSoundEnabled(on);
      });
      return () => {
        alive = false;
      };
    }, [reload, db]),
  );

  useEffect(() => {
    if (view?.phase !== 'over') return;
    let alive = true;
    void returnToLobby(db).then(() => {
      if (alive) return reload();
    });
    return () => {
      alive = false;
    };
  }, [view?.phase, db, reload]);

  async function choose(kind: DeathKind) {
    if (busy || !view) return;
    if (kind === 'sentence') {
      await playSentences();
      return;
    }
    if (view.phase !== 'lobby' && view.phase !== 'over') return;
    setProblem(null);
    if (view.kind !== 'paragraph') {
      await switchKind(db, 'paragraph');
      await reload();
    }
  }

  async function playSentences() {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    try {
      const current = await loadDeath(db);
      if (current.kind !== 'sentence') await switchKind(db, 'sentence');
      await clearPrepMode(db, 'sentence');
      const ready = await stockTatoeba(db, READY_MIN);
      console.warn(`[deathmode] tatoeba ready=${ready}`);
      if (ready < READY_MIN) {
        setProblem('No Tatoeba sentences left.');
        await reload();
        return;
      }
      const ok = await startRun(db);
      await reload();
      if (!ok) {
        const after = await loadDeath(db);
        console.warn(`[deathmode] start refused phase=${after.phase} ready=${after.ready}`);
        if (after.ready < READY_MIN) setProblem('No Tatoeba sentences left.');
      }
    } catch (err) {
      console.warn(`[deathmode] tatoeba start failed: ${err instanceof Error ? err.message : err}`);
      setProblem('Tatoeba sentences could not be opened.');
      await reload();
    } finally {
      setBusy(false);
    }
  }

  async function start() {
    if (busy) return;
    setProblem(null);
    const ok = await startRun(db);
    await reload();
    if (!ok) return;
  }

  async function submit() {
    if (!view?.item || busy) return;
    const answer = draft.trim();
    if (!answer) return;
    setBusy(true);
    setProblem(null);
    try {
      const reference = view.item.turkish?.trim() ? view.item.turkish : null;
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

  function go() {
    playKeyFeedback();
    if (busy || !view) return;
    if (view.kind === 'sentence') {
      void playSentences();
      return;
    }
    if (view.ready >= READY_MIN) void start();
  }

  function prepare() {
    const cooling = prep.cooldownUntil != null && prep.cooldownUntil > Date.now();
    if (!wifi || prep.running || cooling || !view) return;
    console.warn(`[deathmode] prepare tapped kind=${view.kind} wifi=${wifi}`);
    void prepareSelected(db, view.kind);
  }

  const mistakes = view?.mistakes ?? 0;

  return (
    <View style={styles.screen}>
      <Tabs.Screen
        options={{
          headerRight: () => <MistakeCounter mistakes={mistakes} pixel={fontsLoaded} />,
        }}
      />
      {view?.item && view.phase !== 'lobby' && view.phase !== 'over' ? (
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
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
      </ScrollView>
      ) : view ? (
        <Entry
          kind={view.kind}
          saved={view.saved}
          pixel={fontsLoaded}
          problem={problem}
          showPrepare={view.kind === 'paragraph' && view.saved.paragraph < READY_MIN}
          wifi={wifi}
          prep={prep}
          busy={busy}
          onChoose={(kind) => void choose(kind)}
          onGo={go}
          onPrepare={prepare}
        />
      ) : null}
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

function Entry({
  kind,
  saved,
  pixel,
  problem,
  showPrepare,
  wifi,
  prep,
  busy,
  onChoose,
  onGo,
  onPrepare,
}: {
  kind: DeathKind;
  saved: Record<DeathKind, number>;
  pixel: boolean;
  problem: string | null;
  showPrepare: boolean;
  wifi: boolean;
  prep: PrepState;
  busy: boolean;
  onChoose: (kind: DeathKind) => void;
  onGo: () => void;
  onPrepare: () => void;
}) {
  return (
    <View style={styles.entry}>
      <ArcadeSwitch kind={kind} saved={saved} pixel={pixel} onChange={onChoose} />
      {problem ? <Text style={styles.problem}>{problem}</Text> : null}
      {showPrepare ? (
        <PrepareButton wifi={wifi} prep={prep} kind="paragraph" onPrepare={onPrepare} pixel={pixel} />
      ) : (
        <ChunkyButton label={busy ? '...' : 'GO'} onPress={onGo} disabled={busy} pixel={pixel} />
      )}
    </View>
  );
}

function ArcadeSwitch({
  kind,
  saved,
  pixel,
  onChange,
}: {
  kind: DeathKind;
  saved: Record<DeathKind, number>;
  pixel: boolean;
  onChange: (kind: DeathKind) => void;
}) {
  const { width } = useWindowDimensions();
  const trackW = Math.min(340, width - 48);
  const thumbW = Math.round(trackW * 0.48);
  const travel = Math.max(0, trackW - thumbW - 12);
  const x = useSharedValue(kind === 'paragraph' ? travel : 0);
  const travelSV = useSharedValue(travel);
  const trackSV = useSharedValue(trackW);
  const origin = useSharedValue(0);

  useEffect(() => {
    travelSV.value = travel;
    trackSV.value = trackW;
    x.value = withTiming(kind === 'paragraph' ? travel : 0, {
      duration: 150,
      easing: Easing.out(Easing.cubic),
    });
  }, [kind, travel, trackW, travelSV, trackSV, x]);

  function commit(next: DeathKind) {
    playKeyFeedback();
    onChange(next);
  }

  const pan = Gesture.Pan()
    .activeOffsetX([-16, 16])
    .onBegin(() => {
      origin.value = x.value;
    })
    .onUpdate((event) => {
      const next = origin.value + event.translationX;
      x.value = Math.min(travelSV.value, Math.max(0, next));
    })
    .onEnd(() => {
      const next = x.value > travelSV.value / 2 ? 'paragraph' : 'sentence';
      x.value = withTiming(next === 'paragraph' ? travelSV.value : 0, {
        duration: 140,
        easing: Easing.out(Easing.cubic),
      });
      runOnJS(commit)(next);
    });

  const tap = Gesture.Tap().onEnd((event) => {
    const next = event.x > trackSV.value / 2 ? 'paragraph' : 'sentence';
    runOnJS(commit)(next);
  });

  const thumbStyle = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));

  return (
    <View style={styles.switchWrap}>
      <View style={[styles.switchLabels, { width: trackW }]}>
        <Pressable onPress={() => commit('sentence')} style={styles.switchCol}>
          <Text style={[styles.switchLabel, pixel ? styles.pixelLabel : styles.fallback, kind === 'sentence' && styles.switchLabelOn]}>
            CÜMLE
          </Text>
          <Text style={styles.switchCount}>{saved.sentence} saved</Text>
        </Pressable>
        <Pressable onPress={() => commit('paragraph')} style={styles.switchCol}>
          <Text style={[styles.switchLabel, pixel ? styles.pixelLabel : styles.fallback, kind === 'paragraph' && styles.switchLabelOn]}>
            PARAGRAF
          </Text>
          <Text style={styles.switchCount}>{saved.paragraph} saved</Text>
        </Pressable>
      </View>
      <View style={[styles.shadowHost, { width: trackW, height: 84 }]}>
        <View style={[styles.hardShadow, { width: trackW, height: 84 }]} />
        <GestureDetector gesture={Gesture.Exclusive(pan, tap)}>
          <View style={[styles.track, { width: trackW, height: 84 }]}>
            <Animated.View style={[styles.thumb, { width: thumbW }, thumbStyle]} />
          </View>
        </GestureDetector>
      </View>
    </View>
  );
}

function ChunkyButton({
  label,
  onPress,
  disabled,
  pixel,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  pixel: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [styles.pillWrap, disabled && styles.faded, pressed && styles.pillPressed]}
    >
      <View style={styles.pillShadow} />
      <View style={styles.pill}>
        <Text style={[styles.pillLabel, pixel ? null : styles.fallback]}>{label}</Text>
      </View>
    </Pressable>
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

function PrepareButton({
  wifi,
  prep,
  kind,
  onPrepare,
  pixel,
}: {
  wifi: boolean;
  prep: PrepState;
  kind: DeathKind;
  onPrepare: () => void;
  pixel: boolean;
}) {
  const running = prep.running;
  const [, setTick] = useState(0);
  const secondsLeft =
    prep.cooldownUntil != null ? Math.max(0, Math.ceil((prep.cooldownUntil - Date.now()) / 1000)) : 0;
  const cooling = secondsLeft > 0;
  const enabled = wifi && !running && !cooling;
  const label = running ? 'Being Prepared' : 'Prepare';
  useEffect(() => {
    if (!cooling) return;
    const id = setInterval(() => setTick((tick) => tick + 1), 1000);
    return () => clearInterval(id);
  }, [cooling]);
  return (
    <View>
      <Pressable
        onPress={onPrepare}
        disabled={!enabled}
        style={({ pressed }) => [
          styles.prepare,
          !enabled && styles.startOff,
          !enabled && styles.faded,
          pressed && enabled && styles.pressed,
        ]}
      >
        <Text style={[styles.startLabel, !enabled && styles.startLabelOff]}>{label}</Text>
      </Pressable>
      {cooling ? <Text style={styles.need}>Try again in {secondsLeft}s</Text> : null}
      <PrepareMeter mode={prep.modes[kind]} pixel={pixel} />
    </View>
  );
}

function PrepareMeter({ mode, pixel }: { mode: PrepState['modes'][DeathKind]; pixel: boolean }) {
  const visible = mode.running || mode.complete || Boolean(mode.error);
  if (!visible) return null;
  const count = mode.complete ? PREPARE_TARGET : Math.min(PREPARE_TARGET, mode.added);
  const ratio = mode.complete ? 1 : count / PREPARE_TARGET;
  return (
    <View style={styles.meterBlock}>
      <View style={styles.meterRow}>
        <View style={styles.meterTrack}>
          <View style={[styles.fill, { width: `${Math.round(ratio * 100)}%` }]} />
        </View>
        <Text style={[styles.meterCount, pixel ? styles.pixel : styles.fallback]}>
          {count}/{PREPARE_TARGET}
        </Text>
        <Text style={styles.meterWord}>hazırlandı</Text>
      </View>
      {mode.error ? <Text style={styles.problem}>{mode.error}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  entry: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: space.lg,
    gap: space.xl,
  },
  preparePage: {
    flex: 1,
    paddingHorizontal: space.lg,
    paddingTop: space.md,
  },
  back: { alignSelf: 'flex-start', padding: space.sm },
  readyLine: { textAlign: 'center' },
  switchWrap: { alignItems: 'center', gap: space.md },
  switchLabels: { flexDirection: 'row', justifyContent: 'space-between' },
  switchCol: { alignItems: 'center', gap: 4 },
  switchLabel: { color: arcade.ink },
  switchCount: { ...type.caption, color: arcade.ink },
  switchLabelOn: { color: arcade.orange },
  pixelLabel: { fontFamily: 'PressStart2P', fontSize: 12, lineHeight: 18, color: arcade.ink },
  shadowHost: { position: 'relative' },
  hardShadow: {
    position: 'absolute',
    top: 6,
    left: 6,
    backgroundColor: arcade.ink,
    borderRadius: 42,
  },
  track: {
    borderWidth: 4,
    borderColor: arcade.ink,
    borderRadius: 42,
    backgroundColor: arcade.cream,
    justifyContent: 'center',
    padding: 6,
  },
  thumb: {
    height: 64,
    borderRadius: 32,
    borderWidth: 4,
    borderColor: arcade.ink,
    backgroundColor: arcade.yellow,
  },
  pillWrap: { marginTop: space.lg, alignSelf: 'center', width: 220, height: 72 },
  pillPressed: { transform: [{ translateX: 4 }, { translateY: 4 }] },
  pillShadow: {
    position: 'absolute',
    top: 6,
    left: 6,
    right: -6,
    bottom: -6,
    backgroundColor: arcade.ink,
    borderRadius: 36,
  },
  pill: {
    height: 64,
    borderRadius: 32,
    borderWidth: 4,
    borderColor: arcade.ink,
    backgroundColor: arcade.yellow,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pillLabel: { fontFamily: 'PressStart2P', fontSize: 18, color: arcade.ink },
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
  prepare: {
    marginTop: space.lg,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: space.md,
    paddingHorizontal: space.lg,
    borderRadius: radius.md,
    backgroundColor: colors.accent,
  },
  start: {
    marginTop: space.lg,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: space.md,
    paddingHorizontal: space.lg,
    borderRadius: radius.md,
    backgroundColor: colors.accent,
  },
  startOff: { backgroundColor: colors.border },
  faded: { opacity: 0.45 },
  startLabel: { color: '#fff', fontSize: 16, fontWeight: '600' },
  startLabelOff: { color: colors.muted },
  pressed: { opacity: 0.75 },
  need: { ...type.caption, marginTop: space.sm },
  meterBlock: { marginTop: space.sm },
  meterRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  meterTrack: {
    flex: 1,
    height: 14,
    borderWidth: 2,
    borderColor: colors.text,
    backgroundColor: colors.surfaceAlt,
    overflow: 'hidden',
  },
  fill: { height: '100%', backgroundColor: colors.accent },
  meterCount: { fontSize: 8, lineHeight: 14, color: colors.text },
  meterWord: { ...type.caption, color: colors.text },
  grade: { marginTop: space.lg },
  gap: { marginTop: space.xs, marginBottom: space.md },
  counter: { marginRight: space.lg, textAlign: 'right', maxWidth: 148 },
  pixel: { fontFamily: 'PressStart2P', fontSize: 8, lineHeight: 14, color: colors.text },
  fallback: { fontFamily: 'monospace', fontSize: 11, letterSpacing: 0.5, color: colors.text },
});
