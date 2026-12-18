import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated, {
  Easing,
  interpolateColor,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
  cancelAnimation,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { subscribeUnmetered } from '../agents/wifi';
import { useDb } from '../db/client';
import { countGameWords, markWordUsed, recentWordIds, startGuessRun } from '../db/repo/game-words';
import { maybeDailyTopup, resetStuckSeedRun, seedNow, subscribeSeedRun } from './topup';
import { GameKeyboard } from './Keyboard';
import { getGuessDirection, getHighScore, isGameSoundOn, setGuessDirection, setHighScore } from './score';
import {
  prepareGameAudio,
  playErrorFeedback,
  playSuccessFeedback,
  setGameSoundEnabled,
} from './sounds';
import { arcade } from './theme';
import {
  PULSE_THRESHOLD,
  WORD_TIME_SECONDS,
  type GamePhase,
  type GameWord,
  type GuessDirection,
} from './types';
import {
  answerLetters,
  cardsForDirection,
  isCorrectGuess,
  loadGameWords,
  pickNext,
} from './words';

const TICK_MS = 100;

export function GuessGame() {
  const db = useDb();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();

  const [phase, setPhase] = useState<GamePhase>('start');
  const [direction, setDirection] = useState<GuessDirection>('en-tr');
  const [highScore, setHigh] = useState(0);
  const [score, setScore] = useState(0);
  const [catalog, setCatalog] = useState<GameWord[]>([]);
  const [word, setWord] = useState<GameWord | null>(null);
  const [typed, setTyped] = useState('');
  const [secondsLeft, setSecondsLeft] = useState(WORD_TIME_SECONDS);
  const [beatHigh, setBeatHigh] = useState(false);
  const [poolCount, setPoolCount] = useState(0);
  const [onWifi, setOnWifi] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [seedFlash, setSeedFlash] = useState<string | null>(null);
  const seedSeen = useRef<number | null>(null);
  const seedPress = useRef(false);

  const previousPrompt = useRef<string | null>(null);
  const directionRef = useRef<GuessDirection>('en-tr');
  const runIdRef = useRef<string | null>(null);
  const runUsedRef = useRef<Set<string>>(new Set());
  const recentRef = useRef<Set<string>>(new Set());
  const startingRef = useRef(false);
  const checking = useRef(false);
  const deadline = useRef(0);
  const scoreRef = useRef(0);

  const bgProgress = useSharedValue(0);
  const pulse = useSharedValue(1);
  const timerPulse = useSharedValue(1);
  const pulsing = useRef(false);
  const shakeX = useSharedValue(0);

  const answerLang = word?.answer_lang ?? 'tr';
  const targetLen = word ? answerLetters(word.answer_text[0], answerLang).length : 0;
  const keyboardHeight = Math.round(height * 0.4);

  useEffect(() => {
    void prepareGameAudio();
  }, []);

  useEffect(() => subscribeUnmetered(setOnWifi), []);

  useEffect(() => {
    return subscribeSeedRun((ui) => {
      setSeeding(ui.running);
      if (seedSeen.current === null) {
        seedSeen.current = ui.seq;
        return;
      }
      if (ui.seq === seedSeen.current) return;
      seedSeen.current = ui.seq;
      if (ui.note) setSeedFlash(ui.note);
    });
  }, []);

  useEffect(() => {
    if (!seedFlash) return;
    const id = setTimeout(() => setSeedFlash(null), 2500);
    return () => clearTimeout(id);
  }, [seedFlash]);

  useEffect(() => {
    if (!seeding) return;
    let alive = true;
    const pull = () => {
      void countGameWords(db).then((count) => {
        if (alive) setPoolCount(count);
      });
    };
    pull();
    const id = setInterval(pull, 800);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [seeding, db]);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      (async () => {
        await resetStuckSeedRun(db);
        const [dir, sound, words] = await Promise.all([
          getGuessDirection(db),
          isGameSoundOn(db),
          loadGameWords(db),
        ]);
        const [hi, pool] = await Promise.all([getHighScore(db, dir), countGameWords(db)]);
        if (!alive) return;
        setDirection(dir);
        directionRef.current = dir;
        setHigh(hi);
        setGameSoundEnabled(sound);
        setCatalog(words);
        setPoolCount(pool);
        const report = await maybeDailyTopup(db);
        if (!alive) return;
        setPoolCount(await countGameWords(db));
        if (report.inserted <= 0) return;
        setCatalog(await loadGameWords(db));
      })();
      return () => {
        alive = false;
      };
    }, [db]),
  );

  const paintTimer = useCallback((left: number) => {
    // Green at a full round, red once the last 3 seconds begin.
    const span = WORD_TIME_SECONDS - PULSE_THRESHOLD;
    const t = 1 - Math.max(0, Math.min(1, (left - PULSE_THRESHOLD) / span));
    bgProgress.value = withTiming(t, { duration: 90, easing: Easing.linear });
    const shouldPulse = left <= PULSE_THRESHOLD && left > 0;
    if (shouldPulse === pulsing.current) return;
    pulsing.current = shouldPulse;
    cancelAnimation(pulse);
    cancelAnimation(timerPulse);
    if (shouldPulse) {
      // ~1 beat/sec. Restarting this every tick was shoving the timer upward.
      const beat = (to: number) =>
        withRepeat(
          withSequence(
            withTiming(to, { duration: 500, easing: Easing.inOut(Easing.quad) }),
            withTiming(1, { duration: 500, easing: Easing.inOut(Easing.quad) }),
          ),
          -1,
          false,
        );
      pulse.value = beat(1.035);
      timerPulse.value = beat(1.25);
    } else {
      pulse.value = withTiming(1, { duration: 120 });
      timerPulse.value = withTiming(1, { duration: 120 });
    }
  }, [bgProgress, pulse, timerPulse]);

  const endRun = useCallback(async () => {
    setPhase('over');
    const finalScore = scoreRef.current;
    const prevHigh = highScore;
    const nextHigh = await setHighScore(db, finalScore, directionRef.current);
    setBeatHigh(finalScore > prevHigh);
    setHigh(nextHigh);
  }, [db, highScore]);

  const dealWord = useCallback(
    (list: GameWord[]) => {
      if (!list.length) {
        console.warn('[guess] no words available');
        return;
      }
      const next = pickNext(list, previousPrompt.current, directionRef.current, {
        runUsed: runUsedRef.current,
        recent: recentRef.current,
      });
      runUsedRef.current.add(next.id);
      const runId = runIdRef.current;
      if (runId) void markWordUsed(db, next.id, runId);
      previousPrompt.current = next.prompt_text;
      setWord(next);
      setTyped('');
      checking.current = false;
      deadline.current = Date.now() + WORD_TIME_SECONDS * 1000;
      setSecondsLeft(WORD_TIME_SECONDS);
      paintTimer(WORD_TIME_SECONDS);
    },
    [paintTimer, db],
  );

  const startGame = useCallback(() => {
    if (startingRef.current) return;
    startingRef.current = true;
    scoreRef.current = 0;
    setScore(0);
    setBeatHigh(false);
    directionRef.current = direction;
    runUsedRef.current = new Set();
    previousPrompt.current = null;
    const cards = cardsForDirection(catalog, direction);
    void (async () => {
      try {
        const runId = await startGuessRun(db);
        runIdRef.current = runId;
        recentRef.current = await recentWordIds(db, runId);
        dealWord(cards);
        setPhase('play');
      } finally {
        startingRef.current = false;
      }
    })();
  }, [dealWord, catalog, direction, db]);

  // Countdown ticker — shared value for visuals, React state for the digit label.
  useEffect(() => {
    if (phase !== 'play') return;
    const id = setInterval(() => {
      const left = Math.max(0, (deadline.current - Date.now()) / 1000);
      setSecondsLeft(left);
      paintTimer(left);
      if (left <= 0) {
        clearInterval(id);
        void endRun();
      }
    }, TICK_MS);
    return () => clearInterval(id);
  }, [phase, paintTimer, endRun]);

  const shakeDashes = useCallback(() => {
    shakeX.value = withSequence(
      withTiming(-10, { duration: 40 }),
      withTiming(10, { duration: 40 }),
      withTiming(-8, { duration: 40 }),
      withTiming(8, { duration: 40 }),
      withTiming(0, { duration: 40 }),
    );
  }, [shakeX]);

  const trySubmit = useCallback(
    (value: string) => {
      if (!word || checking.current || phase !== 'play') return;
      if (answerLetters(value, word.answer_lang).length !== targetLen) return;
      checking.current = true;
      if (isCorrectGuess(value, word.answer_text, word.answer_lang)) {
        playSuccessFeedback();
        const nextScore = scoreRef.current + 1;
        scoreRef.current = nextScore;
        setScore(nextScore);
        dealWord(cardsForDirection(catalog, directionRef.current));
      } else {
        playErrorFeedback();
        shakeDashes();
        setTyped('');
        checking.current = false;
      }
    },
    [word, phase, targetLen, dealWord, catalog, shakeDashes],
  );

  const onKey = useCallback(
    (letter: string) => {
      if (phase !== 'play' || !word) return;
      setTyped((prev) => {
        if (answerLetters(prev, word.answer_lang).length >= targetLen) return prev;
        const next =
          prev +
          (word.answer_lang === 'tr' ? letter.toLocaleLowerCase('tr-TR') : letter.toLowerCase());
        // Auto-check as soon as the dash count is filled.
        queueMicrotask(() => trySubmit(next));
        return next;
      });
    },
    [phase, word, targetLen, trySubmit],
  );

  const onBackspace = useCallback(() => {
    if (phase !== 'play') return;
    setTyped((prev) => prev.slice(0, -1));
  }, [phase]);

  const bgStyle = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(bgProgress.value, [0, 0.75, 1], [
      arcade.green,
      arcade.orange,
      arcade.red,
    ]),
    transform: [{ scale: pulse.value }],
  }));

  const timerPulseStyle = useAnimatedStyle(() => ({
    opacity: 1,
    transform: [{ scale: timerPulse.value }],
  }));

  const dashStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: shakeX.value }],
  }));

  const displayLetters = useMemo(() => {
    const filled = answerLetters(typed, answerLang).split('');
    return Array.from({ length: targetLen }, (_, i) => filled[i] ?? '');
  }, [typed, targetLen, answerLang]);

  async function addWords() {
    if (!onWifi || seeding || seedPress.current) return;
    seedPress.current = true;
    try {
      await seedNow(db);
      setPoolCount(await countGameWords(db));
    } catch {
      setSeedFlash('Eklenemedi');
    } finally {
      seedPress.current = false;
    }
  }

  async function flipDirection() {
    const next: GuessDirection = direction === 'en-tr' ? 'tr-en' : 'en-tr';
    setDirection(next);
    directionRef.current = next;
    await setGuessDirection(db, next);
    setHigh(await getHighScore(db, next));
  }

  const timerLabel = String(Math.ceil(secondsLeft)).padStart(2, '0');

  if (phase === 'start') {
    return (
      <View
        style={[
          styles.root,
          {
            paddingTop: insets.top + 12,
            paddingBottom: insets.bottom + 72,
            backgroundColor: arcade.cream,
          },
        ]}
      >
        <Text style={styles.logo}>GUESS{'\n'}THE WORD</Text>
        <Text style={styles.hiLabel}>HIGH SCORE</Text>
        <Text style={styles.hiValue}>{highScore}</Text>
        <Pressable
          onPress={startGame}
          style={({ pressed }) => [styles.startBtn, pressed && styles.startPressed]}
        >
          <Text style={styles.startLabel}>START</Text>
        </Pressable>
        <Pressable
          onPress={() => void flipDirection()}
          style={({ pressed }) => [styles.reverseBtn, pressed && styles.startPressed]}
        >
          <Ionicons name="swap-horizontal" size={26} color={arcade.ink} />
        </Pressable>
        <Text style={styles.modeLabel}>{direction === 'en-tr' ? 'En -> Tr' : 'Tr -> En'}</Text>
        <View style={[styles.poolDock, { bottom: Math.max(insets.bottom, 8) + 10 }]}>
          <View style={styles.poolMeta}>
            <Text style={styles.poolLabel}>Kelime havuzu: {poolCount}</Text>
            {seedFlash ? <Text style={styles.poolFlash}>{seedFlash}</Text> : null}
          </View>
          <Pressable
            accessibilityLabel="Kelime ekle"
            disabled={!onWifi || seeding}
            onPress={() => void addWords()}
            style={[styles.seedBtn, (!onWifi || seeding) && styles.seedOff]}
          >
            {seeding ? (
              <ActivityIndicator size="small" color={arcade.ink} />
            ) : (
              <Ionicons name="cloud-download" size={18} color={arcade.ink} />
            )}
          </Pressable>
        </View>
      </View>
    );
  }

  if (phase === 'over') {
    const main = word?.answer_text[0];
    const alts = word?.answer_text.slice(1) ?? [];
    return (
      <ScrollView
        contentContainerStyle={[
          styles.overContent,
          { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 24 },
        ]}
        style={{ flex: 1, backgroundColor: arcade.pink }}
      >
        <Text style={styles.overTitle}>GAME OVER</Text>
        {word ? <Text style={styles.promptShown}>{word.prompt_text}</Text> : null}
        <Text style={styles.answerLabel}>Doğru cevap:</Text>
        <Text style={styles.answerMain}>{main ?? '—'}</Text>
        {alts.map((alt) => (
          <Text key={alt} style={styles.answerAlt}>
            {alt}
          </Text>
        ))}
        <Text style={[styles.hiLabel, { marginTop: 20 }]}>SCORE {score}</Text>
        {beatHigh ? <Text style={styles.newRecord}>NEW HIGH SCORE!</Text> : null}
        <Text style={[styles.hiLabel, { marginTop: 8 }]}>BEST {highScore}</Text>
        <Pressable
          onPress={startGame}
          style={({ pressed }) => [styles.startBtn, { marginTop: 24 }, pressed && styles.startPressed]}
        >
          <Text style={styles.startLabel}>AGAIN</Text>
        </Pressable>
        <Pressable onPress={() => setPhase('start')} style={styles.linkBtn}>
          <Text style={styles.linkLabel}>HOME</Text>
        </Pressable>
      </ScrollView>
    );
  }

  return (
    <View style={styles.playRoot}>
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, bgStyle]} />
      <View style={{ paddingTop: insets.top + 4, flex: 1 }}>
        <View style={styles.timerSpacer} />
        <Text style={styles.scoreHud}>SCORE {score}</Text>

        <View style={styles.promptBlock}>
          <Text style={styles.english}>{word?.prompt_text ?? '…'}</Text>
          <Animated.View style={[styles.dashRow, dashStyle]}>
            {displayLetters.map((ch, i) => (
              <View key={i} style={styles.dashCell}>
                <Text style={styles.dashLetter}>
                  {answerLang === 'tr' ? ch.toLocaleUpperCase('tr-TR') : ch.toUpperCase()}
                </Text>
                <View style={styles.dashLine} />
              </View>
            ))}
          </Animated.View>
        </View>

        <View style={[styles.keyboardSlot, { height: keyboardHeight, marginBottom: 4 }]}>
          <GameKeyboard
            layout={answerLang === 'tr' ? 'tr' : 'en'}
            onKey={onKey}
            onBackspace={onBackspace}
          />
        </View>
      </View>
      <View pointerEvents="none" style={[styles.timerAnchor, { top: insets.top + 4 }]}>
        <Animated.View style={[styles.timerFace, timerPulseStyle]}>
          <Text style={styles.timer}>{timerLabel}</Text>
        </Animated.View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  playRoot: {
    flex: 1,
    overflow: 'hidden',
  },
  overContent: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  overTitle: {
    fontFamily: arcade.font,
    fontSize: 22,
    color: arcade.ink,
    textAlign: 'center',
    marginBottom: 20,
  },
  promptShown: {
    fontFamily: arcade.font,
    fontSize: 14,
    lineHeight: 22,
    color: arcade.ink,
    textAlign: 'center',
    marginBottom: 16,
  },
  answerLabel: {
    fontFamily: arcade.font,
    fontSize: 10,
    color: arcade.ink,
    textAlign: 'center',
  },
  answerMain: {
    fontFamily: arcade.font,
    fontSize: 22,
    lineHeight: 32,
    color: arcade.ink,
    textAlign: 'center',
    marginTop: 10,
  },
  answerAlt: {
    fontFamily: arcade.font,
    fontSize: 10,
    lineHeight: 16,
    color: arcade.ink,
    textAlign: 'center',
    marginTop: 8,
    opacity: 0.75,
  },
  logo: {
    fontFamily: arcade.font,
    fontSize: 28,
    lineHeight: 40,
    color: arcade.ink,
    textAlign: 'center',
    marginBottom: 28,
  },
  hiLabel: {
    fontFamily: arcade.font,
    fontSize: 10,
    color: arcade.ink,
    letterSpacing: 1,
  },
  hiValue: {
    fontFamily: arcade.font,
    fontSize: 36,
    color: arcade.ink,
    marginTop: 8,
    marginBottom: 28,
  },
  newRecord: {
    fontFamily: arcade.font,
    fontSize: 12,
    color: arcade.yellow,
    backgroundColor: arcade.ink,
    paddingHorizontal: 10,
    paddingVertical: 8,
    marginBottom: 16,
    overflow: 'hidden',
  },
  startBtn: {
    backgroundColor: arcade.yellow,
    borderWidth: 4,
    borderColor: arcade.ink,
    borderBottomWidth: 8,
    borderRightWidth: 8,
    borderRadius: 999,
    paddingVertical: 18,
    paddingHorizontal: 48,
  },
  startPressed: {
    borderBottomWidth: 4,
    borderRightWidth: 4,
    transform: [{ translateX: 2 }, { translateY: 2 }],
  },
  startLabel: {
    fontFamily: arcade.font,
    fontSize: 20,
    color: arcade.ink,
  },
  reverseBtn: {
    marginTop: 22,
    backgroundColor: arcade.cyan,
    borderWidth: 4,
    borderColor: arcade.ink,
    borderBottomWidth: 8,
    borderRightWidth: 8,
    borderRadius: 999,
    paddingVertical: 10,
    paddingHorizontal: 28,
  },
  modeLabel: {
    fontFamily: arcade.font,
    fontSize: 12,
    color: arcade.ink,
    marginTop: 16,
    textAlign: 'center',
  },
  poolDock: {
    position: 'absolute',
    left: 16,
    right: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  poolMeta: {
    flex: 1,
    marginRight: 12,
  },
  poolLabel: {
    fontFamily: arcade.font,
    fontSize: 8,
    lineHeight: 14,
    color: arcade.ink,
  },
  poolFlash: {
    fontFamily: arcade.font,
    fontSize: 8,
    lineHeight: 14,
    color: arcade.ink,
    marginTop: 6,
  },
  seedBtn: {
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: arcade.cyan,
    borderWidth: 3,
    borderColor: arcade.ink,
    borderBottomWidth: 6,
    borderRightWidth: 6,
  },
  seedOff: {
    opacity: 0.35,
  },
  linkBtn: {
    marginTop: 20,
    borderWidth: 3,
    borderColor: arcade.ink,
    backgroundColor: arcade.cream,
    paddingVertical: 10,
    paddingHorizontal: 20,
  },
  linkLabel: {
    fontFamily: arcade.font,
    fontSize: 12,
    color: arcade.ink,
  },
  timerAnchor: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'visible',
    zIndex: 2,
  },
  timerFace: {
    width: 112,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'visible',
  },
  timerSpacer: {
    height: 48,
  },
  timer: {
    width: 112,
    fontFamily: arcade.font,
    fontSize: 28,
    lineHeight: 36,
    fontVariant: ['tabular-nums'],
    color: arcade.ink,
    opacity: 1,
    textAlign: 'center',
    includeFontPadding: false,
    textShadowColor: arcade.cream,
    textShadowOffset: { width: 2, height: 2 },
    textShadowRadius: 0,
  },
  scoreHud: {
    fontFamily: arcade.font,
    fontSize: 10,
    color: arcade.ink,
    textAlign: 'center',
    marginTop: 6,
  },
  promptBlock: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  english: {
    fontFamily: arcade.font,
    fontSize: 18,
    lineHeight: 28,
    color: arcade.ink,
    textAlign: 'center',
    backgroundColor: arcade.cream,
    borderWidth: 3,
    borderColor: arcade.ink,
    borderBottomWidth: 6,
    borderRightWidth: 6,
    paddingHorizontal: 14,
    paddingVertical: 12,
    overflow: 'hidden',
  },
  dashRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
    marginTop: 28,
  },
  dashCell: {
    width: 22,
    alignItems: 'center',
  },
  dashLetter: {
    fontFamily: arcade.font,
    fontSize: 16,
    color: arcade.ink,
    height: 22,
  },
  dashLine: {
    marginTop: 2,
    width: '100%',
    height: 3,
    backgroundColor: arcade.ink,
  },
  keyboardSlot: {
    paddingHorizontal: 4,
    justifyContent: 'flex-end',
  },
});
