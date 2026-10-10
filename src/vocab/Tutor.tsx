import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { DeviceEventEmitter, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import Swipeable from 'react-native-gesture-handler/Swipeable';

import { VOCAB_CHANGED } from '../agents/VocabWifiListener';
import { drainVocabCorrections, loadTutorBoard } from '../agents/vocab-lessons';
import { useDb } from '../db/client';
import {
  masterLesson,
  requeueCorrection,
  saveDraft,
  skipLesson,
  submitAnswer,
  type LessonCorrection,
  type VocabLesson,
} from '../db/repo/lessons';
import { subscribeModel } from '../llm/runtime';
import { Card } from '../ui/components';
import { colors, radius, space, type } from '../ui/theme';

const POS: Record<string, string> = {
  verb: 'fiil',
  noun: 'isim',
  adjective: 'sıfat',
  phrase: 'deyim',
};

export function VocabTutor() {
  const db = useDb();
  const [lessons, setLessons] = useState<VocabLesson[] | null>(null);
  const [ahead, setAhead] = useState(0);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [draftState, setDraftState] = useState<{ id: string | null; text: string }>({ id: null, text: '' });
  const [busy, setBusy] = useState(false);

  const reload = useCallback(async () => {
    const board = await loadTutorBoard(db);
    setLessons(board.lessons);
    setAhead(board.ahead);
  }, [db]);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      void (async () => {
        try {
          await reload();
          if (!active) return;
          await drainVocabCorrections(db);
          if (!active) return;
          await reload();
        } catch {
          if (active) setLessons((prev) => prev ?? []);
        }
      })();
      return () => {
        active = false;
      };
    }, [db, reload]),
  );

  const waiting = lessons?.some(
    (lesson) => lesson.correctionStatus === 'pending' || lesson.correctionStatus === 'processing',
  );

  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => {
      void drainVocabCorrections(db).then(() => reload()).catch(() => undefined);
    }, 15000);
    return () => clearInterval(timer);
  }, [waiting, db, reload]);

  useEffect(() => {
    return subscribeModel((status) => {
      if (status.phase === 'ready') void drainVocabCorrections(db).then(() => reload()).catch(() => undefined);
    });
  }, [db, reload]);

  useEffect(() => {
    const sub = DeviceEventEmitter.addListener(VOCAB_CHANGED, () => {
      void reload();
    });
    return () => sub.remove();
  }, [reload]);

  const open = lessons?.filter((lesson) => lesson.status === 'new' || lesson.status === 'in_progress') ?? [];
  const shown = focusId
    ? (lessons?.find((lesson) => lesson.id === focusId) ?? open[0] ?? null)
    : (open[0] ?? null);

  const shownId = shown?.id ?? null;
  const draft = draftState.id === shownId ? draftState.text : (shown?.userAnswer ?? '');
  const editable = shown?.status === 'new' || shown?.status === 'in_progress';

  useEffect(() => {
    if (!shownId || !editable || draftState.id !== shownId) return;
    const text = draftState.text;
    const handle = setTimeout(() => {
      void saveDraft(db, shownId, text);
    }, 400);
    return () => {
      clearTimeout(handle);
      void saveDraft(db, shownId, text);
    };
  }, [db, draftState, editable, shownId]);

  async function skip(id: string) {
    setLessons((prev) => prev?.map((lesson) => (lesson.id === id ? { ...lesson, status: 'skipped' } : lesson)) ?? prev);
    if (focusId === id) setFocusId(null);
    await skipLesson(db, id);
    await reload();
  }

  async function submit(id: string) {
    const text = draft.trim();
    if (!text || busy) return;
    setBusy(true);
    let queued = false;
    try {
      await saveDraft(db, id, text);
      queued = await submitAnswer(db, id, text);
      if (queued) setFocusId(id);
      await reload();
    } finally {
      setBusy(false);
    }
    if (queued) void drainVocabCorrections(db).then(() => reload()).catch(() => undefined);
  }

  async function retry(id: string) {
    if (busy) return;
    setBusy(true);
    try {
      await requeueCorrection(db, id);
      await reload();
    } finally {
      setBusy(false);
    }
    void drainVocabCorrections(db).then(() => reload()).catch(() => undefined);
  }

  async function master(id: string) {
    await masterLesson(db, id);
    setFocusId(null);
    await reload();
  }

  if (lessons === null) return null;

  const remaining = open.length;
  const reviewed = lessons.filter((lesson) => lesson.status === 'answered' || lesson.status === 'mastered');

  return (
    <View style={styles.wrap}>
      <View style={styles.headingRow}>
        <Text style={type.label}>GÜNÜN KELİMESİ</Text>
        {lessons.length > 0 ? (
          <Text style={type.caption}>{remaining === 0 ? 'Bugün bitti' : `${remaining} kelime kaldı`}</Text>
        ) : null}
      </View>

      {shown ? (
        <LessonCard
          lesson={shown}
          draft={draft}
          busy={busy}
          editable={editable}
          onDraft={(text) => setDraftState({ id: shown.id, text })}
          onSubmit={() => void submit(shown.id)}
          onSkip={() => void skip(shown.id)}
          onRetry={() => void retry(shown.id)}
          onMaster={() => void master(shown.id)}
          onNext={open.length > 0 && shown.status !== 'new' && shown.status !== 'in_progress' ? () => setFocusId(null) : null}
        />
      ) : lessons.length === 0 ? (
        <Card>
          <Text style={type.body}>Bugünün kelimeleri henüz telefonda yok.</Text>
          <Text style={[type.caption, styles.gap]}>
            Wi-Fi’ye bağlanınca on ders hazırlanır. Hazır olanlar internet olmadan da açılır.
          </Text>
        </Card>
      ) : (
        <Card>
          <Text style={type.body}>Bugünün kelimeleri bitti.</Text>
          <Text style={[type.caption, styles.gap]}>
            {ahead > 0
              ? 'Yarınki dersler de telefonda duruyor.'
              : 'Yarınki on kelime, Wi-Fi varken hazırlanır.'}
          </Text>
        </Card>
      )}

      {shown ? (
        <Text style={[type.caption, styles.offline]}>
          {ahead > 0
            ? 'Ders telefonda. Yarınki kelimeler de hazır.'
            : 'Ders telefonda. İnternet olmadan da yazabilirsin.'}
        </Text>
      ) : null}

      {reviewed.length > 0 ? (
        <View style={styles.review}>
          {reviewed.map((lesson) => (
            <Pressable
              key={lesson.id}
              onPress={() => setFocusId(lesson.id)}
              style={[styles.chip, lesson.id === shown?.id && styles.chipOn]}
            >
              <Text style={[styles.chipLabel, lesson.id === shown?.id && styles.chipLabelOn]}>{lesson.word}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}

function LessonCard({
  lesson,
  draft,
  busy,
  editable,
  onDraft,
  onSubmit,
  onSkip,
  onRetry,
  onMaster,
  onNext,
}: {
  lesson: VocabLesson;
  draft: string;
  busy: boolean;
  editable: boolean;
  onDraft: (value: string) => void;
  onSubmit: () => void;
  onSkip: () => void;
  onRetry: () => void;
  onMaster: () => void;
  onNext: (() => void) | null;
}) {
  const fired = useRef(false);
  const canSkip = lesson.status === 'new' || lesson.status === 'in_progress';
  const body = (
    <View style={styles.card}>
      <Text style={styles.word}>{lesson.word}</Text>
      <Text style={[type.caption, styles.meta]}>
        {POS[lesson.partOfSpeech] ?? lesson.partOfSpeech}
        {lesson.pronunciation ? ` · ${lesson.pronunciation}` : ''}
      </Text>
      <Text style={[type.body, styles.meaning]}>{lesson.englishMeaning}</Text>
      <Text style={[type.body, styles.explain]}>{lesson.bilingualExplanation}</Text>

      <Text style={[styles.example, styles.gap]}>{lesson.exampleTurkish}</Text>
      <Text style={type.caption}>{lesson.exampleEnglish}</Text>

      <Text style={[type.label, styles.turn]}>SIRA SENDE</Text>
      <Text style={type.body}>Bunu Türkçe nasıl söylersin?</Text>
      <Text style={[type.body, styles.prompt]}>“{lesson.challengePrompt}”</Text>

      {editable ? (
        <>
          <TextInput
            value={draft}
            onChangeText={onDraft}
            placeholder="Türkçe cümlen"
            placeholderTextColor={colors.muted}
            multiline
            style={styles.input}
          />
          <Pressable
            onPress={onSubmit}
            disabled={busy || draft.trim().length === 0}
            style={({ pressed }) => [
              styles.submit,
              (busy || draft.trim().length === 0) && styles.submitOff,
              pressed && styles.pressed,
            ]}
          >
            <Text style={styles.submitLabel}>{busy ? 'Gönderiliyor' : 'Gönder'}</Text>
          </Pressable>
        </>
      ) : (
        <View style={styles.answerBox}>
          <Text style={type.caption}>Senin cümlen</Text>
          <Text style={[type.body, styles.gapSm]}>{lesson.userAnswer}</Text>
        </View>
      )}

      <CorrectionNote lesson={lesson} busy={busy} onRetry={onRetry} onMaster={onMaster} />

      {onNext ? (
        <Pressable onPress={onNext} style={styles.textButton}>
          <Text style={styles.textButtonLabel}>Sonraki kelime</Text>
        </Pressable>
      ) : null}

      {canSkip ? (
        <Pressable onPress={onSkip} style={styles.textButton}>
          <Text style={styles.textButtonLabel}>Bunu biliyorum</Text>
        </Pressable>
      ) : null}
    </View>
  );

  if (!canSkip) return body;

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
        onSkip();
      }}
    >
      {body}
    </Swipeable>
  );
}

function CorrectionNote({
  lesson,
  busy,
  onRetry,
  onMaster,
}: {
  lesson: VocabLesson;
  busy: boolean;
  onRetry: () => void;
  onMaster: () => void;
}) {
  if (lesson.correctionStatus === 'pending' || lesson.correctionStatus === 'processing') {
    return (
      <View style={styles.note}>
        <Ionicons name="time-outline" size={16} color={colors.muted} />
        <Text style={[type.caption, styles.noteText]}>
          Cevabın duruyor. İnternet ya da model hazır olunca düzeltilecek.
        </Text>
        <Pressable onPress={onRetry} disabled={busy} style={styles.textButton}>
          <Text style={styles.textButtonLabel}>Tekrar gönder</Text>
        </Pressable>
      </View>
    );
  }

  if (lesson.correctionStatus === 'failed') {
    return (
      <View style={styles.note}>
        <Text style={[type.caption, styles.noteText]}>Düzeltme şu an alınamadı. Cümlen kayıtlı.</Text>
        <Pressable onPress={onRetry} disabled={busy} style={styles.textButton}>
          <Text style={styles.textButtonLabel}>Tekrar dene</Text>
        </Pressable>
      </View>
    );
  }

  if (!lesson.correction) return null;
  return <Feedback correction={lesson.correction} mastered={lesson.status === 'mastered'} onMaster={onMaster} />;
}

function Feedback({
  correction,
  mastered,
  onMaster,
}: {
  correction: LessonCorrection;
  mastered: boolean;
  onMaster: () => void;
}) {
  const tone =
    correction.assessment === 'correct' ? styles.good : correction.assessment === 'partial' ? styles.mid : styles.bad;
  const label =
    correction.assessment === 'correct' ? 'Doğru' : correction.assessment === 'partial' ? 'Kısmen' : 'Henüz değil';

  return (
    <View style={styles.feedback}>
      <Text style={[styles.badge, tone]}>{label}</Text>
      <Text style={[type.body, styles.corrected]}>{correction.correctedSentence}</Text>
      <Block title="Nerede takıldın" body={correction.mistakes} />
      <Block title="Doğallık" body={correction.naturalness} />
      <Block title="Ne iyiydi" body={correction.comparison} />
      <Block title="Başka türlü" body={correction.alternative ?? ''} />
      <Block title="Bu kelime" body={correction.targetWordUsage} />
      {correction.assessment === 'correct' && !mastered ? (
        <Pressable onPress={onMaster} style={styles.textButton}>
          <Text style={styles.textButtonLabel}>Bunu öğrendim</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

function Block({ title, body }: { title: string; body: string }) {
  if (!body.trim()) return null;
  return (
    <View style={styles.block}>
      <Text style={type.label}>{title}</Text>
      <Text style={[type.body, styles.gapSm]}>{body}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginTop: space.lg },
  headingRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    marginBottom: space.sm,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: space.lg,
  },
  word: { fontSize: 32, fontWeight: '700', color: colors.text },
  meta: { marginTop: space.xs },
  meaning: { marginTop: space.md, fontWeight: '600' },
  explain: { marginTop: space.sm },
  example: { fontStyle: 'italic' },
  gap: { marginTop: space.sm },
  gapSm: { marginTop: space.xs },
  turn: { marginTop: space.lg, marginBottom: space.sm },
  prompt: { marginTop: space.sm, fontWeight: '600' },
  input: {
    ...type.body,
    minHeight: 88,
    textAlignVertical: 'top',
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: space.md,
    marginTop: space.md,
  },
  submit: {
    marginTop: space.sm,
    backgroundColor: colors.accent,
    borderRadius: radius.md,
    alignItems: 'center',
    paddingVertical: space.md,
  },
  submitOff: { backgroundColor: colors.muted },
  submitLabel: { color: '#fff', fontSize: 16, fontWeight: '600' },
  pressed: { opacity: 0.8 },
  answerBox: {
    marginTop: space.md,
    padding: space.md,
    borderRadius: radius.md,
    backgroundColor: colors.bg,
  },
  note: {
    marginTop: space.md,
    flexDirection: 'row',
    gap: space.sm,
    alignItems: 'flex-start',
  },
  noteText: { flex: 1 },
  feedback: { marginTop: space.lg },
  badge: {
    alignSelf: 'flex-start',
    overflow: 'hidden',
    borderRadius: radius.sm,
    paddingHorizontal: space.sm,
    paddingVertical: 2,
    fontSize: 13,
    fontWeight: '700',
  },
  good: { backgroundColor: '#E5F4EB', color: colors.success },
  mid: { backgroundColor: colors.accentSoft, color: colors.accent },
  bad: { backgroundColor: '#FDECEA', color: colors.danger },
  corrected: { marginTop: space.sm, fontWeight: '600' },
  block: { marginTop: space.md },
  textButton: { marginTop: space.md, alignSelf: 'flex-start' },
  textButtonLabel: { color: colors.accent, fontSize: 15, fontWeight: '600' },
  offline: { marginTop: space.sm },
  review: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginTop: space.md },
  chip: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    paddingHorizontal: space.sm,
    paddingVertical: space.xs,
    backgroundColor: colors.surface,
  },
  chipOn: { backgroundColor: colors.accentSoft, borderColor: colors.accentSoft },
  chipLabel: { color: colors.text, fontSize: 13 },
  chipLabelOn: { color: colors.accent, fontWeight: '600' },
  known: {
    width: 112,
    marginLeft: space.sm,
    borderRadius: radius.lg,
    backgroundColor: colors.success,
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.xs,
  },
  knownLabel: { color: '#fff', fontSize: 13, fontWeight: '600', textAlign: 'center' },
});
