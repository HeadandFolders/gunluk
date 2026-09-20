import { Ionicons } from '@expo/vector-icons';
import Constants from 'expo-constants';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useDb } from '../../src/db/client';
import { listEntries } from '../../src/db/repo/entries';
import { getSetting, SETTING_KEYS } from '../../src/db/repo/settings';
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
  const [count, setCount] = useState(0);
  const [model, setModel] = useState('');

  useFocusEffect(
    useCallback(() => {
      let active = true;
      (async () => {
        const [rows, m] = await Promise.all([
          listEntries(db, 10000),
          getSetting(db, SETTING_KEYS.llmModel),
        ]);
        if (!active) return;
        setCount(rows.length);
        setModel(m ?? '');
      })();
      return () => {
        active = false;
      };
    }, [db]),
  );

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <SectionLabel>Düzeltme</SectionLabel>
      <View style={styles.group}>
        <Row
          icon="sparkles-outline"
          title="Düzeltme modeli"
          detail={model || 'Ayarlanmadı'}
          onPress={() => router.push('/settings/llm')}
        />
      </View>

      <SectionLabel>Cihazdaki modeller</SectionLabel>
      <View style={styles.group}>
        <Row icon="eye-outline" title="Yazı tanıma" detail="El yazısını okur" pending />
        <Row
          icon="cloud-offline-outline"
          title="Çevrimdışı düzeltme"
          detail="Türkçe model cihazda çalışır"
          pending
        />
      </View>

      <SectionLabel>Wi-Fi ajanları</SectionLabel>
      <View style={styles.group}>
        <Row icon="heart-outline" title="İlgi alanları" detail="Hangi konuları okumak istersin" pending />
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
        Yazma ve arama tamamen cihazda çalışır. Düzeltme şimdilik bir sunucuya bağlanır; cihaz
        üstü Türkçe model eklendiğinde o da çevrimdışı olacak.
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
