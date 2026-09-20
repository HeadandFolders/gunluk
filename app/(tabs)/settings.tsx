import { Ionicons } from '@expo/vector-icons';
import Constants from 'expo-constants';
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { useDb } from '../../src/db/client';
import { listEntries } from '../../src/db/repo/entries';
import { SectionLabel } from '../../src/ui/components';
import { colors, radius, space, type } from '../../src/ui/theme';

function Row({
  icon,
  title,
  detail,
  pending,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  detail: string;
  pending?: boolean;
}) {
  return (
    <View style={styles.row}>
      <Ionicons name={icon} size={20} color={pending ? colors.muted : colors.accent} />
      <View style={styles.rowText}>
        <Text style={type.body}>{title}</Text>
        <Text style={type.caption}>{detail}</Text>
      </View>
      {pending ? <Text style={styles.badge}>yakında</Text> : null}
    </View>
  );
}

export default function SettingsScreen() {
  const db = useDb();
  const [count, setCount] = useState(0);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      listEntries(db, 10000).then((rows) => {
        if (active) setCount(rows.length);
      });
      return () => {
        active = false;
      };
    }, [db]),
  );

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <SectionLabel>Cihazdaki modeller</SectionLabel>
      <View style={styles.group}>
        <Row
          icon="eye-outline"
          title="Yazı tanıma"
          detail="Qwen2.5-VL-3B · el yazısını okur"
          pending
        />
        <Row
          icon="checkmark-circle-outline"
          title="Düzeltme"
          detail="Cere-Llama-3-8B-tr · Türkçe dilbilgisi"
          pending
        />
      </View>

      <SectionLabel>Wi-Fi ajanları</SectionLabel>
      <View style={styles.group}>
        <Row icon="key-outline" title="OpenAI anahtarı" detail="Makale derlemesi için" pending />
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
        Yazma, tarama ve düzeltme tamamen cihazda çalışır. İnternet yalnızca yeni okuma
        malzemesi getirmek için kullanılır.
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
