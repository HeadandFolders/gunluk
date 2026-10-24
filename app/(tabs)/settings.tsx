import { Ionicons } from '@expo/vector-icons';
import Constants from 'expo-constants';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';

import { useDb } from '../../src/db/client';
import { listEntries } from '../../src/db/repo/entries';
import { syncInstalledModels, type InstalledModel } from '../../src/db/repo/models';
import { DEFAULT_LLM_MODEL } from '../../src/db/repo/settings';
import { isGameSoundOn, setGameSoundOn } from '../../src/game/score';
import { setGameSoundEnabled } from '../../src/game/sounds';
import { useModelStatus } from '../../src/llm/ModelBanner';
import { SectionLabel } from '../../src/ui/components';
import { colors, radius, space, type } from '../../src/ui/theme';

function Row({
  icon,
  title,
  detail,
  pending,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  detail: string;
  pending?: boolean;
  onPress?: () => void;
}) {
  const content = (
    <>
      <Ionicons name={icon} size={20} color={pending ? colors.muted : colors.accent} />
      <View style={styles.rowText}>
        <Text style={type.body}>{title}</Text>
        <Text style={type.caption} numberOfLines={1}>
          {detail}
        </Text>
      </View>
      {pending ? <Text style={styles.badge}>yakında</Text> : null}
      {onPress ? <Ionicons name="chevron-forward" size={18} color={colors.muted} /> : null}
    </>
  );

  if (!onPress) return <View style={styles.row}>{content}</View>;

  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.row, pressed && { opacity: 0.6 }]}>
      {content}
    </Pressable>
  );
}

export default function SettingsScreen() {
  const db = useDb();
  const router = useRouter();
  const [count, setCount] = useState(0);
  const [models, setModels] = useState<InstalledModel[]>([]);
  const [soundOn, setSoundOn] = useState(true);
  const model = useModelStatus();

  useFocusEffect(
    useCallback(() => {
      let active = true;
      (async () => {
        const [rows, sound] = await Promise.all([listEntries(db, 10000), isGameSoundOn(db)]);
        if (!active) return;
        setCount(rows.length);
        setSoundOn(sound);
        setGameSoundEnabled(sound);
        try {
          const installed = await syncInstalledModels(db);
          if (active) setModels(installed);
        } catch {
          // The journal count still stands if the model files cannot be read.
        }
      })();
      return () => {
        active = false;
      };
    }, [db]),
  );

  async function toggleSound(next: boolean) {
    setSoundOn(next);
    setGameSoundEnabled(next);
    await setGameSoundOn(db, next);
  }

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <SectionLabel>Oyun</SectionLabel>
      <View style={styles.group}>
        <View style={styles.row}>
          <Ionicons name="volume-high-outline" size={20} color={colors.accent} />
          <View style={styles.rowText}>
            <Text style={type.body}>Klavye sesi</Text>
            <Text style={type.caption} numberOfLines={1}>
              Guess the Word tıklama sesleri
            </Text>
          </View>
          <Switch value={soundOn} onValueChange={(v) => void toggleSound(v)} />
        </View>
      </View>

      <SectionLabel>Düzeltme</SectionLabel>
      <View style={styles.group}>
        <Row
          icon="hardware-chip-outline"
          title="Yerel model"
          detail={model.phase === 'ready' ? `${DEFAULT_LLM_MODEL} · hazır` : model.message || DEFAULT_LLM_MODEL}
          onPress={() => router.push('/settings/llm')}
        />
        <Row
          icon="telescope-outline"
          title="Derin kontrol"
          detail="Kelime seçimi için büyük model"
          onPress={() => router.push('/settings/llm')}
        />
      </View>

      <SectionLabel>Cihazdaki modeller</SectionLabel>
      <View style={styles.group}>
        {models.map((item) => (
          <Row
            key={item.id}
            icon={item.role === 'ocr' ? 'eye-outline' : 'hardware-chip-outline'}
            title={item.role === 'ocr' ? 'Yazı tanıma' : 'Düzeltme dosyası'}
            detail={
              item.role === 'ocr'
                ? 'Cihazda yok · fotoğraf Gemini ile okunur'
                : item.state === 'ready'
                  ? `${item.name} · hazır`
                  : 'Henüz indirilmedi'
            }
            onPress={() => router.push(item.role === 'ocr' ? '/scan' : '/settings/llm')}
          />
        ))}
      </View>

      <SectionLabel>Öğrenme</SectionLabel>
      <View style={styles.group}>
        <Row
          icon="book-outline"
          title="Kelime dersleri"
          detail="Listede en az yirmi kelime durur"
          onPress={() => router.push('/settings/lessons')}
        />
        <Row
          icon="chatbubble-ellipses-outline"
          title="Soru listesi"
          detail="Albert Safin tarzı; beğenmediğini kaydır"
          onPress={() => router.push('/settings/questions')}
        />
        <Row
          icon="stats-chart-outline"
          title="Hata türleri"
          detail="Kabul edilen düzeltmelerin özeti"
          onPress={() => router.push('/settings/progress')}
        />
        <Row
          icon="heart-outline"
          title="İlgi alanları"
          detail="Konuları aç, kapat, ağırlık ver"
          onPress={() => router.push('/settings/interests')}
        />
      </View>

      <SectionLabel>Wi-Fi ajanları</SectionLabel>
      <View style={styles.group}>
        <Row
          icon="newspaper-outline"
          title="Yeni yazılar"
          detail="Her gün Wi-Fi’da kaynakları tara"
          onPress={() => router.push('/settings/scour')}
        />
        <Row
          icon="library-outline"
          title="Kaynaklar"
          detail="Akış ekle veya ilgi alanına göre bul"
          onPress={() => router.push('/settings/sources')}
        />
        <Row
          icon="share-outline"
          title="Paylaşılan bağlantılar"
          detail="Konu çıkarılır; önerilen yazılar Türkçe kalır"
          onPress={() => router.push('/settings/shares')}
        />
        <Row
          icon="card-outline"
          title="Harcama"
          detail="Bulut çağrıları için aylık sınır"
          onPress={() => router.push('/settings/budget')}
        />
      </View>

      <SectionLabel>Veri</SectionLabel>
      <View style={styles.group}>
        <Row icon="document-text-outline" title="Yazı sayısı" detail={`${count} kayıt`} />
        <Row
          icon="information-circle-outline"
          title="Sürüm"
          detail={`Expo SDK ${Constants.expoConfig?.sdkVersion ?? '—'}`}
        />
      </View>

      <Text style={[type.caption, styles.note]}>
        Düzelt telefondaki modele gider ve internet gerektirmez. Derin kontrol,
        sen basmadıkça çalışmaz.
      </Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: space.lg, paddingBottom: space.xxl },
  group: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: space.lg,
    marginBottom: space.xl,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingVertical: space.md,
  },
  rowText: { flex: 1 },
  badge: {
    fontSize: 11,
    color: colors.muted,
    backgroundColor: colors.surfaceAlt,
    paddingHorizontal: space.sm,
    paddingVertical: 2,
    borderRadius: radius.sm,
    overflow: 'hidden',
  },
  note: { marginTop: space.sm, lineHeight: 20 },
});
