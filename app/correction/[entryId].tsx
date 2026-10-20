import { Ionicons } from '@expo/vector-icons';
import { Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';

import { toSegments, type LocatedItem } from '../../src/correct/align';
import { correctEntry, deepCorrectEntry } from '../../src/correct/pipeline';
import { CATEGORY_INFO, SEVERITY_LABEL, type Severity } from '../../src/correct/taxonomy';
import { useDb } from '../../src/db/client';
import { getLatestCorrection, type Correction } from '../../src/db/repo/corrections';
import { getEntry } from '../../src/db/repo/entries';
import type { CorrectionItem } from '../../src/db/schema';
import { resolveDeepRoute, type DeepRoute } from '../../src/llm/deep';
import { ModelBanner, useModelStatus } from '../../src/llm/ModelBanner';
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

  const working = busy || deepBusy;
  const segments = toSegments(body, items.map(asLocated));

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
            body="Çevrimiçiyken Düzelt, Ayarlar’da kayıtlı API modelini kullanır. Telefon çevrimdışıyken aynı düğme Kumru’ya düşer."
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
                : 'API modeli inceliyor…'
              : model.phase === 'downloading' || model.phase === 'loading'
                ? model.message
                : 'Düzeltme yazılıyor…'}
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
              </View>

              {items.map((item) => (
                <ItemCard key={item.id} item={item} />
              ))}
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
      label={route === 'cloud' ? 'Derin kontrol' : 'Derin kontrol (bilgisayar)'}
      icon="telescope-outline"
      variant="secondary"
      onPress={onPress}
    />
  );
}

function ChangeSpan({ item }: { item: LocatedItem }) {
  return (
    <Text>
      <Text style={styles.removed}>{item.original}</Text>
      <Text style={styles.inserted}> {item.replacement}</Text>
    </Text>
  );
}

function ItemCard({ item }: { item: CorrectionItem }) {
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
  dropped: { marginTop: space.md, fontStyle: 'italic' },
});
