import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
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

import { useDb } from '../db/client';
import { TurkishKeyboard } from './Keyboard';
import { getHighScore, isGameSoundOn, setHighScore } from './score';
import {
  prepareGameAudio,
  playErrorFeedback,
  playSuccessFeedback,
  setGameSoundEnabled,
} from './sounds';
import { arcade } from './theme';
import { PULSE_THRESHOLD, ROUND_SECONDS, type GamePhase, type GameWord } from './types';
import { isCorrectGuess, letterLen, lettersOnly, loadGameWords, pickNext } from './words';

const TICK_MS = 100;

export function GuessGame() {
  const db = useDb();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();

  const [phase, setPhase] = useState<GamePhase>('start');
  const [highScore, setHigh] = useState(0);
  const [score, setScore] = useState(0);
  const [pool, setPool] = useState<GameWord[]>([]);
  const [word, setWord] = useState<GameWord | null>(null);
  const [typed, setTyped] = useState('');
  const [secondsLeft, setSecondsLeft] = useState(ROUND_SECONDS);
  const [beatHigh, setBeatHigh] = useState(false);

  const previousEn = useRef<string | null>(null);
  const checking = useRef(false);
  const deadline = useRef(0);
  const scoreRef = useRef(0);

  const bgProgress = useSharedValue(0);
  const pulse = useSharedValue(1);
  const shakeX = useSharedValue(0);

  const targetLen = word ? letterLen(word.tr[0]) : 0;
  const keyboardHeight = Math.round(height * 0.4);

  useEffect(() => {
    void prepareGameAudio();
  }, []);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      (async () => {
        const [hi, sound, words] = await Promise.all([
          getHighScore(db),
          isGameSoundOn(db),
          loadGameWords(db),
        ]);
        if (!alive) return;
        setHigh(hi);
        setGameSoundEnabled(sound);
        setPool(words);
      })();
      return () => {
        alive = false;
      };
    }, [db]),
  );

  const paintTimer = useCallback((left: number) => {
    const t = 1 - Math.max(0, Math.min(1, left / ROUND_SECONDS));
    bgProgress.value = withTiming(t, { duration: 90, easing: Easing.linear });
    if (left <= PULSE_THRESHOLD && left > 0) {
      // ~1 beat/sec gentle scale — no strobe.
      cancelAnimation(pulse);
      pulse.value = withRepeat(
        withSequence(
          withTiming(1.035, { duration: 500, easing: Easing.inOut(Easing.quad) }),
          withTiming(1, { duration: 500, easing: Easing.inOut(Easing.quad) }),
        ),
        -1,
        false,
      );
    } else {
      cancelAnimation(pulse);
      pulse.value = withTiming(1, { duration: 120 });
    }
  }, [bgProgress, pulse]);

  const endRun = useCallback(async () => {
    setPhase('over');
    const finalScore = scoreRef.current;
    const prevHigh = highScore;
    const nextHigh = await setHighScore(db, finalScore);
    setBeatHigh(finalScore > prevHigh);
    setHigh(nextHigh);
  }, [db, highScore]);

  const dealWord = useCallback(
    (list: GameWord[]) => {
      const next = pickNext(list, previousEn.current);
      previousEn.current = next.en;
      setWord(next);
      setTyped('');
      checking.current = false;
      deadline.current = Date.now() + ROUND_SECONDS * 1000;
      setSecondsLeft(ROUND_SECONDS);
      paintTimer(ROUND_SECONDS);
    },
    [paintTimer],
  );

  const startGame = useCallback(() => {
    scoreRef.current = 0;
    setScore(0);
    setBeatHigh(false);
    setPhase('play');
    dealWord(pool.length ? pool : []);
  }, [dealWord, pool]);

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
      if (lettersOnly(value).length !== targetLen) return;
      checking.current = true;
      if (isCorrectGuess(value, word.tr)) {
        playSuccessFeedback();
        const nextScore = scoreRef.current + 1;
        scoreRef.current = nextScore;
        setScore(nextScore);
        dealWord(pool);
      } else {
        playErrorFeedback();
        shakeDashes();
        setTyped('');
        checking.current = false;
      }
    },
    [word, phase, targetLen, dealWord, pool, shakeDashes],
  );

  const onKey = useCallback(
    (letter: string) => {
      if (phase !== 'play' || !word) return;
      setTyped((prev) => {
        if (lettersOnly(prev).length >= targetLen) return prev;
        const next = prev + letter.toLocaleLowerCase('tr-TR');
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

  const dashStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: shakeX.value }],
  }));

  const displayLetters = useMemo(() => {
    const filled = lettersOnly(typed).split('');
    return Array.from({ length: targetLen }, (_, i) => filled[i] ?? '');
  }, [typed, targetLen]);

  const timerLabel = String(Math.ceil(secondsLeft)).padStart(2, '0');

  if (phase === 'start') {
    return (
      <View style={[styles.root, { paddingTop: insets.top + 12, backgroundColor: arcade.cream }]}>
        <Text style={styles.logo}>GUESS{'\n'}THE WORD</Text>
        <Text style={styles.hiLabel}>HIGH SCORE</Text>
        <Text style={styles.hiValue}>{highScore}</Text>
        <Pressable
          onPress={startGame}
          style={({ pressed }) => [styles.startBtn, pressed && styles.startPressed]}
        >
          <Text style={styles.startLabel}>START</Text>
        </Pressable>
        <Text style={styles.hint}>12 saniye · Türkçe çeviri</Text>
      </View>
    );
  }

  if (phase === 'over') {
    return (
      <View style={[styles.root, { paddingTop: insets.top + 12, backgroundColor: arcade.pink }]}>
        <Text style={styles.logo}>GAME{'\n'}OVER</Text>
        <Text style={styles.hiLabel}>SCORE</Text>
        <Text style={styles.hiValue}>{score}</Text>
        {beatHigh ? <Text style={styles.newRecord}>NEW HIGH SCORE!</Text> : null}
        <Text style={styles.hiLabel}>BEST {highScore}</Text>
        <Pressable
          onPress={startGame}
          style={({ pressed }) => [styles.startBtn, pressed && styles.startPressed]}
        >
          <Text style={styles.startLabel}>AGAIN</Text>
        </Pressable>
        <Pressable onPress={() => setPhase('start')} style={styles.linkBtn}>
          <Text style={styles.linkLabel}>HOME</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <Animated.View style={[styles.playRoot, bgStyle]}>
      <View style={{ paddingTop: insets.top + 4, flex: 1 }}>
        <Text style={styles.timer}>{timerLabel}</Text>
        <Text style={styles.scoreHud}>SCORE {score}</Text>

        <View style={styles.promptBlock}>
          <Text style={styles.english}>{word?.en ?? '…'}</Text>
          <Animated.View style={[styles.dashRow, dashStyle]}>
            {displayLetters.map((ch, i) => (
              <View key={i} style={styles.dashCell}>
                <Text style={styles.dashLetter}>{ch.toLocaleUpperCase('tr-TR')}</Text>
                <View style={styles.dashLine} />
              </View>
            ))}
          </Animated.View>
        </View>

        <View style={[styles.keyboardSlot, { height: keyboardHeight, marginBottom: 8 }]}>
          <TurkishKeyboard onKey={onKey} onBackspace={onBackspace} />
        </View>
      </View>
    </Animated.View>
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
  hint: {
    fontFamily: arcade.font,
    fontSize: 8,
    color: arcade.ink,
    marginTop: 28,
    opacity: 0.7,
    textAlign: 'center',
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
  timer: {
    fontFamily: arcade.font,
    fontSize: 28,
    color: arcade.ink,
    textAlign: 'center',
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
    paddingHorizontal: 10,
    justifyContent: 'flex-end',
  },
});
