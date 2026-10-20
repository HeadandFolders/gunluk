import { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { useDb } from '../db/client';
import { saveGloss } from '../db/repo/vocab';
import { LlmError } from '../llm/types';
import { colors, radius, space, type } from '../ui/theme';
import { lookupGloss } from './gloss';
import { glossKey } from './translate';
import {
  cachedPhrase,
  deviceTranslate,
  glossLine,
  loadReading,
  storedGloss,
  storedSentence,
  translatePhrase,
  type ReadingPack,
} from '../translate/reading';

interface Token {
  text: string;
  word: string | null;
}

type Pop = {
  mode: 'word' | 'sentence';
  index: number;
  anchor: number;
  start: number;
  end: number;
  text: string;
};

function tokenize(text: string): Token[] {
  return text.split(/(\s+)/).map((part) => {
    const match = /^([^\p{L}]*)(\p{L}+)([^\p{L}]*)$/u.exec(part);
    if (!match) return { text: part, word: null };
    return { text: part, word: match[2] };
  });
}

function sentenceBounds(tokens: Token[], index: number): { start: number; end: number } {
  let start = index;
  while (start > 0 && !/[.!?…]/.test(tokens[start - 1]?.text ?? '')) start -= 1;
  let end = index;
  while (end < tokens.length - 1 && !/[.!?…]/.test(tokens[end]?.text ?? '')) end += 1;
  return { start, end };
}

function sentenceText(tokens: Token[], start: number, end: number): string {
  return tokens
    .slice(start, end + 1)
    .map((tok) => tok.text)
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
}

function shortError(err: unknown): string {
  const text = err instanceof LlmError ? err.message : 'Çeviri alınamadı';
  return text.length > 120 ? `${text.slice(0, 117)}…` : text;
}

/** Tap a word for its stored gloss. Hold a span for the sentence or a phrase. */
export function GlossText({ text, textStyle }: { text: string; textStyle?: object }) {
  const db = useDb();
  const tokens = useMemo(() => tokenize(text), [text]);
  const [pop, setPop] = useState<Pop | null>(null);
  const [glosses, setGlosses] = useState<Record<string, string>>({});
  const [lines, setLines] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<{ key: string; message: string } | null>(null);
  const held = useRef(false);
  const packRef = useRef<ReadingPack | null>(null);

  useEffect(() => {
    let alive = true;
    packRef.current = null;
    loadReading(db, text).then((next) => {
      if (!alive) return;
      packRef.current = next;
    });
    return () => {
      alive = false;
    };
  }, [db, text]);

  const word = pop?.mode === 'word' ? (tokens[pop.index]?.word ?? null) : null;
  const wordKey = word ? glossKey(word) : '';
  const gloss = word ? (glosses[wordKey] ?? null) : null;
  const wordLoading = Boolean(word && !gloss && busy === wordKey);
  const wordFailure = word && !gloss && problem?.key === wordKey ? problem.message : null;
  const wordLabel = gloss ?? (wordLoading ? 'Çevriliyor…' : wordFailure);

  const phrase = pop?.mode === 'sentence' ? pop.text : null;
  const phraseKey = phrase ? `sent:${phrase}` : '';
  const phraseLine = phrase ? (lines[phrase] ?? null) : null;
  const phraseLoading = Boolean(phrase && !phraseLine && busy === phraseKey);
  const phraseFailure = phrase && !phraseLine && problem?.key === phraseKey ? problem.message : null;
  const phraseLabel = phraseLine ?? (phraseLoading ? 'Çevriliyor…' : phraseFailure);

  async function readingPack(): Promise<ReadingPack> {
    if (packRef.current) return packRef.current;
    const next = await loadReading(db, text);
    packRef.current = next;
    return next;
  }

  function onWord(index: number, surface: string) {
    if (pop?.mode === 'word' && pop.index === index) {
      setPop(null);
      return;
    }
    const bounds = sentenceBounds(tokens, index);
    setPop({
      mode: 'word',
      index,
      anchor: index,
      start: bounds.start,
      end: bounds.end,
      text: sentenceText(tokens, bounds.start, bounds.end),
    });
    const key = glossKey(surface);
    if (!key) return;
    const readyNow = packRef.current;
    if (readyNow) {
      const sentence = storedSentence(readyNow, sentenceText(tokens, bounds.start, bounds.end));
      const meaning = storedGloss(sentence, surface) ?? lookupGloss(surface);
      if (meaning) {
        setGlosses((prev) => ({ ...prev, [key]: meaning }));
        void saveGloss(db, key, meaning, surface);
        return;
      }
    }
    setBusy(key);
    setProblem((cur) => (cur?.key === key ? null : cur));
    void (async () => {
      const ready = await readingPack();
      const sentence = storedSentence(ready, sentenceText(tokens, bounds.start, bounds.end));
      const meaning = storedGloss(sentence, surface) ?? lookupGloss(surface);
      if (meaning) {
        setGlosses((prev) => ({ ...prev, [key]: meaning }));
        void saveGloss(db, key, meaning, surface);
        setBusy((cur) => (cur === key ? null : cur));
        return;
      }
      const device = await deviceTranslate(surface);
      if (device) {
        setGlosses((prev) => ({ ...prev, [key]: device }));
        void saveGloss(db, key, device, surface);
      } else {
        setProblem({ key, message: 'Kayıtlı karşılık yok.' });
      }
      setBusy((cur) => (cur === key ? null : cur));
    })();
  }

  function onHold(index: number) {
    const bounds = sentenceBounds(tokens, index);
    const full = sentenceText(tokens, bounds.start, bounds.end);
    const sameSentence =
      pop != null &&
      sentenceBounds(tokens, pop.anchor).start === bounds.start &&
      sentenceBounds(tokens, pop.anchor).end === bounds.end;
    const anchor = sameSentence ? pop.anchor : index;
    let start = bounds.start;
    let end = bounds.end;
    if (sameSentence && anchor !== index) {
      start = Math.min(anchor, index);
      end = Math.max(anchor, index);
    }
    const selected = sentenceText(tokens, start, end);
    const isFull = selected === full;
    setPop({ mode: 'sentence', index, anchor, start, end, text: selected });

    const readyNow = packRef.current;
    const sentenceNow = readyNow ? storedSentence(readyNow, full) : null;
    if (isFull && sentenceNow?.translation) {
      setLines((prev) => ({ ...prev, [selected]: sentenceNow.translation as string }));
      return;
    }
    const surfaces = tokens
      .slice(start, end + 1)
      .map((tok) => tok.word)
      .filter((word): word is string => Boolean(word));
    const glossesNow = glossLine(sentenceNow, surfaces);
    if (glossesNow) setLines((prev) => ({ ...prev, [selected]: glossesNow }));

    const key = `sent:${selected}`;
    setBusy(key);
    setProblem((cur) => (cur?.key === key ? null : cur));
    void (async () => {
      const ready = await readingPack();
      const sentence = storedSentence(ready, full);
      if (isFull && sentence?.translation) {
        setLines((prev) => ({ ...prev, [selected]: sentence.translation as string }));
        setBusy((cur) => (cur === key ? null : cur));
        return;
      }
      const shown = glossesNow || glossLine(sentence, surfaces);
      if (shown) setLines((prev) => ({ ...prev, [selected]: prev[selected] && prev[selected] !== shown ? prev[selected] : shown }));
      if (!shown) {
        const device = await deviceTranslate(selected);
        if (device) {
          setLines((prev) => (prev[selected] ? prev : { ...prev, [selected]: device }));
        }
      }
      try {
        const known = await cachedPhrase(db, selected);
        const translation = known ?? (await translatePhrase(db, selected));
        setLines((prev) => ({ ...prev, [selected]: translation }));
        setBusy((cur) => (cur === key ? null : cur));
      } catch (err) {
        if (!shown) setProblem({ key, message: shortError(err) });
        setBusy((cur) => (cur === key ? null : cur));
      }
    })();
  }

  return (
    <View>
      <Text style={textStyle}>
        {tokens.map((tok, i) => {
          const inSpan = pop != null && i >= pop.start && i <= pop.end && (pop.mode === 'sentence' || pop.index === i);
          const hit = (pop?.mode === 'word' && pop.index === i) || (pop?.mode === 'sentence' && inSpan);
          return tok.word ? (
            <Text
              key={i}
              onPressIn={() => {
                held.current = false;
              }}
              onLongPress={() => {
                held.current = true;
                onHold(i);
              }}
              onPress={() => {
                if (held.current) return;
                onWord(i, tok.word as string);
              }}
              style={hit ? styles.hit : undefined}
            >
              {tok.text}
            </Text>
          ) : (
            <Text key={i}>{tok.text}</Text>
          );
        })}
      </Text>
      {pop?.mode === 'word' && word && wordLabel ? (
        <View style={styles.gloss}>
          <Text style={styles.glossWord}>{word}</Text>
          <Text style={[styles.glossEn, gloss ? null : styles.pending]}>{wordLabel}</Text>
        </View>
      ) : null}
      {pop?.mode === 'sentence' && phraseLabel ? (
        <View style={styles.gloss}>
          <Text style={styles.sentence} numberOfLines={4}>
            {pop.text}
          </Text>
          <Text style={[styles.glossEn, phraseLine ? null : styles.pending]}>{phraseLabel}</Text>
        </View>
      ) : null}
    </View>
  );
}

export function glossLabel(word: string): string | null {
  return lookupGloss(word);
}

const styles = StyleSheet.create({
  hit: {
    backgroundColor: colors.accentSoft,
    borderRadius: radius.sm,
  },
  gloss: {
    marginTop: space.sm,
    paddingVertical: space.sm,
    paddingHorizontal: space.md,
    borderRadius: radius.sm,
    backgroundColor: colors.accentSoft,
  },
  glossWord: { ...type.label, color: colors.accent },
  sentence: { ...type.caption, color: colors.text },
  glossEn: { ...type.body, marginTop: 2 },
  pending: { color: colors.muted },
});
