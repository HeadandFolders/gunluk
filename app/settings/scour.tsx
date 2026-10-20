import { Stack, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { DeviceEventEmitter } from 'react-native';

import { ARTICLES_CHANGED, startUserScour } from '../../src/agents/user-scour';
import {
  applySchedule,
  cancelSchedule,
  DEFAULT_SCHEDULE,
  onWifi,
  type ScourSchedule,
} from '../../src/agents/schedule';
import { lastScourAt } from '../../src/agents/scour';
import { useDb } from '../../src/db/client';
import {
  getScourSchedule,
  isScourEnabled,
  setScourEnabled,
  setScourSchedule,
} from '../../src/db/repo/scour';
import { Button, Card, SectionLabel } from '../../src/ui/components';
import { colors, radius, space, type } from '../../src/ui/theme';

/** Whole hours only: the exact minute is not under our control anyway. */
const HOURS = [6, 7, 8, 9, 12, 18, 21];

export default function ScourSettingsScreen() {
  const db = useDb();
  const [enabled, setEnabled] = useState(true);
  const [schedule, setSchedule] = useState<ScourSchedule>(DEFAULT_SCHEDULE);
  const [last, setLast] = useState<number | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [denied, setDenied] = useState(false);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      (async () => {
        const [on, time, when] = await Promise.all([
          isScourEnabled(db),
          getScourSchedule(db),
          lastScourAt(db),
        ]);
        if (!alive) return;
        setEnabled(on);
        setSchedule(time);
        setLast(when);
      })();
      return () => {
        alive = false;
      };
    }, [db]),
  );

  useEffect(() => {
    const sub = DeviceEventEmitter.addListener(ARTICLES_CHANGED, () => {
      void lastScourAt(db).then(setLast);
    });
    return () => sub.remove();
  }, [db]);

  async function toggle(next: boolean) {
    setEnabled(next);
    setDenied(false);
    await setScourEnabled(db, next);
    if (!next) {
      await cancelSchedule();
      return;
    }
    // Asking for notification permission is part of turning it on: without it
    // there is no way to reach the user when the morning window is missed.
    if (!(await applySchedule(schedule))) {
      setDenied(true);
      setEnabled(false);
      await setScourEnabled(db, false);
    }
  }

  async function pickHour(hour: number) {
    const next = { hour, minute: 0 };
    setSchedule(next);
    await setScourSchedule(db, next);
    if (enabled) await applySchedule(next);
  }

  async function runNow() {
    setMessage(null);
    if (!(await onWifi())) {
      setMessage('Wi-Fi yok. Mobil veriyle yazı indirilmez.');
      return;
    }
    startUserScour(db);
    setMessage('Wi-Fi’de arka planda aranıyor.');
  }

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <Stack.Screen options={{ title: 'Yeni yazılar' }} />

      <Card>
        <View style={styles.row}>
          <View style={{ flex: 1 }}>
            <Text style={type.body}>Her gün yeni yazı ara</Text>
            <Text style={[type.caption, { marginTop: space.xs }]}>
              Yalnızca Wi-Fi’da çalışır. Mobil veri harcanmaz.
            </Text>
          </View>
          <Switch value={enabled} onValueChange={toggle} />
        </View>
        {denied ? (
          <Text style={[type.caption, { marginTop: space.md, color: colors.danger }]}>
            Bildirim izni verilmedi. Telefon ayarlarından izin verirsen çevrimdışı
            kaldığın günlerde haber verebilirim.
          </Text>
        ) : null}
      </Card>

      <SectionLabel>Saat</SectionLabel>
      <Card>
        <View style={styles.hours}>
          {HOURS.map((hour) => (
            <Pressable
              key={hour}
              onPress={() => pickHour(hour)}
              style={[styles.hour, schedule.hour === hour && styles.hourOn]}
            >
              <Text style={[type.caption, schedule.hour === hour && styles.hourOnLabel]}>
                {String(hour).padStart(2, '0')}:00
              </Text>
            </Pressable>
          ))}
        </View>
        <Text style={[type.caption, { marginTop: space.md }]}>
          O saatte Wi-Fi’daysan yazılar sessizce alınır. O saatte değilsen, gün
          içinde Wi-Fi’ya bağlandığında arama arkada sürer. Android uyku saatini
          birkaç dakika kaydırabilir.
        </Text>
      </Card>

      <SectionLabel>Durum</SectionLabel>
      <Card>
        <Text style={type.body}>
          {last ? `Son arama: ${new Date(last).toLocaleString('tr-TR')}` : 'Henüz aranmadı.'}
        </Text>
        {message ? (
          <Text style={[type.caption, { marginTop: space.sm }]}>{message}</Text>
        ) : null}
      </Card>

      <Button label="Şimdi ara" icon="search-outline" variant="secondary" onPress={runNow} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: space.lg, paddingBottom: space.xxl, gap: space.lg },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  hours: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  hour: {
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
  },
  hourOn: { backgroundColor: colors.accentSoft, borderColor: colors.accent },
  hourOnLabel: { color: colors.accent, fontWeight: '600' },
});
