import { Ionicons } from '@expo/vector-icons';
import { Stack, router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { applyAccepted, toSegments, type LocatedItem } from '../../src/correct/align';
import { correctEntry, deepCorrectEntry } from '../../src/correct/pipeline';
import { CATEGORY_INFO, SEVERITY_LABEL, type Severity } from '../../src/correct/taxonomy';
import { useDb } from '../../src/db/client';
import {
  getLatestCorrection,
  setItemAccepted,
  type Correction,
} from '../../src/db/repo/corrections';
import { getEntry, updateEntryBody } from '../../src/db/repo/entries';
import { rememberCorrection } from '../../src/db/repo/vocab';
import type { CorrectionItem } from '../../src/db/schema';
import { resolveDeepRoute, type DeepRoute } from '../../src/llm/deep';
import { ModelBanner, useModelStatus } from '../../src/llm/ModelBanner';
import { getModelStatus } from '../../src/llm/runtime';
import { LlmError } from '../../src/llm/types';
import { Button, Card, EmptyState, SectionLabel } from '../../src/ui/components';
import { colors, radius, space, type } from '../../src/ui/theme';

function asLocated(item: CorrectionItem): LocatedItem & { accepted: boolean | null } {
  return {
    spanStart: item.spanStart,
    spanEnd: item.spanEnd,
    original: item.original,
    replacement: item.replacement,
    category: item.category,
    severity: item.severity,
    explanation: item.explanation,
    accepted: item.accepted ?? null,
  };
}

export default function CorrectionScreen() {
  const { entryId } = useLocalSearchParams<{ entryId: string }>();
  const db = useDb();

  const [body, setBody] = useState('');
  const [head, setHead] = useState<Correction | null>(null);
  const [items, setItems] = useState<CorrectionItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [deepBusy, setDeepBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dropped, setDropped] = useState(0);
  const [deepRoute, setDeepRoute] = useState<DeepRoute>('none');
  const model = useModelStatus();

  const load = useCallback(async () => {
    const entry = await getEntry(db, entryId);
    setBody(entry?.bodyTr ?? '');
    const existing = await getLatestCorrection(db, entryId);
    setHead(existing?.correction ?? null);
    setItems(existing?.items ?? []);
  }, [db, entryId]);

  useFocusEffect(
    useCallback(() => {
      load();
      // Probing on focus keeps the button honest about where it would send the
      // entry, since the desktop is only up some of the time.
      resolveDeepRoute(db).then(setDeepRoute).catch(() => setDeepRoute('none'));
    }, [db, load]),
  );

  async function run() {
    setBusy(true);
    setError(null);
    setDropped(0);
    try {
      const result = await correctEntry(db, entryId);
      setDropped(result.droppedCount);
      await load();
    } catch (e) {
      if (getModelStatus().phase === 'error') {
        setError(null);
        return;
      }
      setError(e instanceof LlmError ? e.message : 'Beklenmeyen bir hata oldu. Tekrar dene.');
    } finally {
      setBusy(false);
    }
  }

  async function runDeep() {
    setDeepBusy(true);
    setError(null);
    setDropped(0);
    try {
      const result = await deepCorrectEntry(db, entryId);
      setDropped(result.droppedCount);
      await load();
    } catch (e) {
      setError(e instanceof LlmError ? e.message : 'Derin kontrol yapılamadı. Tekrar dene.');
    } finally {
      setDeepBusy(false);
    }
  }

  async function decide(item: CorrectionItem, accepted: boolean | null) {
    const next = item.accepted === accepted ? null : accepted;
    await setItemAccepted(db, item.id, next);
    setItems((prev) => prev.map((i) => (i.id === item.id ? { ...i, accepted: next } : i)));
    if (next === true) {
      await rememberCorrection(db, item.replacement, item.explanation, entryId);
    }
  }

  const working = busy || deepBusy;
  const located = items.map(asLocated);
  const segments = toSegments(body, located);
  const finalText = applyAccepted(body, located);
  const acceptedCount = items.filter((i) => i.accepted).length;

  async function commit() {
    await updateEntryBody(db, entryId, finalText);
    router.back();
  }

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <Stack.Screen options={{ title: 'Düzeltmeler' }} />

      <ModelBanner />

      {error ? (
        <Card style={styles.errorCard}>
          <Text style={[type.body, { color: colors.danger }]}>{error}</Text>
        </Card>
      ) : null}

      {!head && !working ? (
        <>
          <EmptyState
            icon="checkmark-circle-outline"
            title="Henüz düzeltme yok"
            body="Düzelt’e basınca telefondaki model her cümleyi yeniden yazar. Model uygulama açılınca yüklenir ve bu ziyaret boyunca hazır kalır. Kelime seçimi için Derin kontrol’ü kullan."
          />
          <Button label="Düzelt" icon="sparkles-outline" onPress={run} />
          <DeepButton route={deepRoute} onPress={runDeep} />
        </>
      ) : null}

      {working ? (
        <View style={styles.busy}>
          <ActivityIndicator color={colors.accent} />
          <Text style={[type.caption, { marginTop: space.md }]}>
            {deepBusy
              ? deepRoute === 'lan'
                ? 'Bilgisayardaki büyük model inceliyor…'
                : 'Gemini inceliyor…'
              : model.phase === 'downloading' || model.phase === 'loading'
                ? model.message
                : 'Cümleler yeniden yazılıyor…'}
          </Text>
        </View>
      ) : null}

      {head && !working ? (
        <>
          {head.overallNote ? (
            <Card style={styles.note}>
              <Text style={type.body}>{head.overallNote}</Text>
            </Card>
          ) : null}

          <SectionLabel>Yazın</SectionLabel>
          <Card>
            <Text style={type.body}>
              {segments.map((seg, i) =>
                seg.kind === 'text' ? (
                  <Text key={i}>{seg.text}</Text>
                ) : (
                  <ChangeSpan key={i} item={seg.item} />
                ),
              )}
            </Text>
          </Card>

          {items.length === 0 ? (
            <Card style={styles.clean}>
              <Ionicons name="checkmark-circle" size={22} color={colors.success} />
              <Text style={[type.body, { flex: 1 }]}>Hata bulunamadı. Çok iyi!</Text>
            </Card>
          ) : (
            <>
              <View style={styles.itemsHeader}>
                <SectionLabel>{items.length} düzeltme</SectionLabel>
                <Text style={type.caption}>{acceptedCount} kabul edildi</Text>
              </View>

              {items.map((item) => (
                <ItemCard key={item.id} item={item} onDecide={decide} />
              ))}

              {acceptedCount > 0 ? (
                <>
                  <SectionLabel>Kabul ettiklerinle</SectionLabel>
                  <Card>
                    <Text style={type.body}>{finalText}</Text>
                  </Card>
                  <View style={{ marginTop: space.sm }}>
                    <Button label="Yazıya geçir" icon="checkmark" onPress={() => void commit()} />
                  </View>
                </>
              ) : null}
            </>
          )}

          {dropped > 0 ? (
            <Text style={[type.caption, styles.dropped]}>
              {dropped} öneri yazında birebir bulunamadığı için atlandı.
            </Text>
          ) : null}

          {head.model ? (
            <Text style={[type.caption, styles.dropped]}>İnceleyen: {head.model}</Text>
          ) : null}

          <View style={{ marginTop: space.lg, gap: space.sm }}>
            <Button label="Yeniden düzelt" icon="refresh" variant="secondary" onPress={run} />
            <DeepButton route={deepRoute} onPress={runDeep} />
          </View>
        </>
      ) : null}
    </ScrollView>
  );
}

/**
 * Hidden until a deep backend is configured, so the button never offers a
 * review it cannot deliver.
 */
function DeepButton({ route, onPress }: { route: DeepRoute; onPress: () => void }) {
  if (route === 'none') return null;
  return (
    <Button
      label={route === 'cloud' ? 'Derin kontrol (Gemini)' : 'Derin kontrol (bilgisayar)'}
      icon="telescope-outline"
      variant="secondary"
      onPress={onPress}
    />
  );
}

function ChangeSpan({ item }: { item: LocatedItem & { accepted: boolean | null } }) {
  if (item.accepted === false) return <Text>{item.original}</Text>;
  if (item.accepted === true) return <Text style={styles.inserted}>{item.replacement}</Text>;
  return (
    <Text>
      <Text style={styles.removed}>{item.original}</Text>
      <Text style={styles.inserted}> {item.replacement}</Text>
    </Text>
  );
}

function ItemCard({
  item,
  onDecide,
}: {
  item: CorrectionItem;
  onDecide: (item: CorrectionItem, accepted: boolean | null) => void;
}) {
  const info = CATEGORY_INFO[item.category];

  return (
    <Card style={styles.item}>
      <View style={styles.itemTop}>
        <Text style={styles.chip}>{info.label}</Text>
        <Text style={type.caption}>{SEVERITY_LABEL[item.severity as Severity]}</Text>
      </View>

      <Text style={[type.body, { marginTop: space.sm }]}>
        <Text style={styles.removed}>{item.original}</Text>
        <Text>{'  →  '}</Text>
        <Text style={styles.inserted}>{item.replacement}</Text>
      </Text>

      {item.explanation ? (
        <Text style={[type.caption, { marginTop: space.sm }]}>{item.explanation}</Text>
      ) : null}

      <View style={styles.actions}>
        <Pressable
          onPress={() => onDecide(item, true)}
          style={[styles.action, item.accepted === true && styles.actionAccepted]}
        >
          <Ionicons
            name="checkmark"
            size={16}
            color={item.accepted === true ? '#fff' : colors.success}
          />
          <Text style={[styles.actionLabel, item.accepted === true && { color: '#fff' }]}>
            Kabul et
          </Text>
        </Pressable>

        <Pressable
          onPress={() => onDecide(item, false)}
          style={[styles.action, item.accepted === false && styles.actionRejected]}
        >
          <Ionicons
            name="close"
            size={16}
            color={item.accepted === false ? '#fff' : colors.muted}
          />
          <Text style={[styles.actionLabel, item.accepted === false && { color: '#fff' }]}>
            Katılmıyorum
          </Text>
        </Pressable>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  content: { padding: space.lg, paddingBottom: space.xxl * 2 },
  errorCard: { borderColor: colors.danger, marginBottom: space.lg },
  busy: { alignItems: 'center', paddingVertical: space.xxl },
  note: { backgroundColor: colors.accentSoft, borderColor: colors.accentSoft, marginBottom: space.lg },
  clean: { flexDirection: 'row', alignItems: 'center', gap: space.md, marginTop: space.lg },
  removed: { textDecorationLine: 'line-through', color: colors.danger },
  inserted: { color: colors.success, fontWeight: '600' },
  itemsHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: space.xl,
  },
  item: { marginBottom: space.sm },
  itemTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  chip: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.accent,
    backgroundColor: colors.accentSoft,
    paddingHorizontal: space.sm,
    paddingVertical: 3,
    borderRadius: radius.sm,
    overflow: 'hidden',
  },
  actions: { flexDirection: 'row', gap: space.sm, marginTop: space.md },
  action: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    paddingVertical: space.sm,
    paddingHorizontal: space.md,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
  },
  actionAccepted: { backgroundColor: colors.success, borderColor: colors.success },
  actionRejected: { backgroundColor: colors.muted, borderColor: colors.muted },
  actionLabel: { fontSize: 14, color: colors.text },
  dropped: { marginTop: space.md, fontStyle: 'italic' },
});
