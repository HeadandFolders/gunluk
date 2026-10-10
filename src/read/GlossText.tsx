import { useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { useDb } from '../db/client';
import { LlmError } from '../llm/types';
import { colors, radius, space, type } from '../ui/theme';
import { saveGloss } from '../db/repo/vocab';
import { lookupGloss } from './gloss';
import { cachedGloss, cachedSentence, glossKey, translateSentence, translateWord } from './translate';

interface Token {
  text: string;
  word: string | null;
}

type Pop =
  | { mode: 'word'; index: number }
  | { mode: 'sentence'; start: number; end: number; text: string };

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

/** Tap a word for its English gloss. Hold a word for the whole sentence. */
export function GlossText({ text, textStyle }: { text: string; textStyle?: object }) {
  const db = useDb();
  const tokens = useMemo(() => tokenize(text), [text]);
  const [pop, setPop] = useState<Pop | null>(null);
  const [glosses, setGlosses] = useState<Record<string, string>>({});
  const [sentences, setSentences] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<{ key: string; message: string } | null>(null);
  const held = useRef(false);

  const word = pop?.mode === 'word' ? (tokens[pop.index]?.word ?? null) : null;
  const wordKey = word ? glossKey(word) : '';
  const gloss = word ? (lookupGloss(word) ?? cachedGloss(word) ?? glosses[wordKey] ?? null) : null;
  const wordLoading = Boolean(word && !gloss && busy === wordKey);
  const wordFailure = word && !gloss && problem?.key === wordKey ? problem.message : null;
  const wordLabel = gloss ?? (wordLoading ? 'Çevriliyor…' : wordFailure);

  const sentence = pop?.mode === 'sentence' ? pop.text : null;
  const sentenceKey = sentence ? `sent:${sentence}` : '';
  const sentenceGloss = sentence ? (cachedSentence(sentence) ?? sentences[sentence] ?? null) : null;
  const sentenceLoading = Boolean(sentence && !sentenceGloss && busy === sentenceKey);
  const sentenceFailure = sentence && !sentenceGloss && problem?.key === sentenceKey ? problem.message : null;
  const sentenceLabel = sentenceGloss ?? (sentenceLoading ? 'Çevriliyor…' : sentenceFailure);

  function onWord(index: number, surface: string) {
    const next = pop?.mode === 'word' && pop.index === index ? null : index;
    if (next === null) {
      setPop(null);
      return;
    }
    setPop({ mode: 'word', index: next });
    const key = glossKey(surface);
    const local = key ? (lookupGloss(surface) ?? cachedGloss(surface)) : null;
    if (key && local) void saveGloss(db, key, local, surface);
    if (!key || local || glosses[key]) return;
    setBusy(key);
    setProblem((cur) => (cur?.key === key ? null : cur));
    translateWord(db, surface).then(
      (nextGloss) => {
        setGlosses((prev) => ({ ...prev, [key]: nextGloss }));
        setBusy((cur) => (cur === key ? null : cur));
      },
      (err) => {
        setProblem({ key, message: shortError(err) });
        setBusy((cur) => (cur === key ? null : cur));
      },
    );
  }

  function onSentence(index: number) {
    const { start, end } = sentenceBounds(tokens, index);
    const nextText = sentenceText(tokens, start, end);
    if (pop?.mode === 'sentence' && pop.text === nextText) {
      setPop(null);
      return;
    }
    setPop({ mode: 'sentence', start, end, text: nextText });
    if (!nextText || cachedSentence(nextText) || sentences[nextText]) return;
    const key = `sent:${nextText}`;
    setBusy(key);
    setProblem((cur) => (cur?.key === key ? null : cur));
    translateSentence(db, nextText).then(
      (nextGloss) => {
        setSentences((prev) => ({ ...prev, [nextText]: nextGloss }));
        setBusy((cur) => (cur === key ? null : cur));
      },
      (err) => {
        setProblem({ key, message: shortError(err) });
        setBusy((cur) => (cur === key ? null : cur));
      },
    );
  }

  return (
    <View>
      <Text style={textStyle}>
        {tokens.map((tok, i) => {
          const inSentence = pop?.mode === 'sentence' && i >= pop.start && i <= pop.end;
          const hit = (pop?.mode === 'word' && pop.index === i) || inSentence;
          return tok.word ? (
            <Text
              key={i}
              onPressIn={() => {
                held.current = false;
              }}
              onLongPress={() => {
                held.current = true;
                onSentence(i);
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
      {pop?.mode === 'sentence' && sentenceLabel ? (
        <View style={styles.gloss}>
          <Text style={styles.sentence} numberOfLines={4}>
            {pop.text}
          </Text>
          <Text style={[styles.glossEn, sentenceGloss ? null : styles.pending]}>{sentenceLabel}</Text>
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
