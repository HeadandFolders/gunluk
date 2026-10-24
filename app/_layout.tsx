import { useFonts } from 'expo-font';
import * as Notifications from 'expo-notifications';
import { Stack, router } from 'expo-router';
import { SQLiteProvider, type SQLiteDatabase } from 'expo-sqlite';
import { StatusBar } from 'expo-status-bar';
import { Suspense, useEffect, useState } from 'react';
import { ActivityIndicator, DeviceEventEmitter, StatusBar as NativeStatusBar, StyleSheet, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';

import { subscribeUnmetered } from '../src/agents/wifi';

import '../src/agents/scour-task';
import { suggestSharedReads } from '../src/agents/share-reads';
import { acceptShare, processPendingShares } from '../src/agents/shares';
import { ScourListener } from '../src/agents/ScourListener';
import { VocabWifiListener } from '../src/agents/VocabWifiListener';
import { useDb, DATABASE_NAME } from '../src/db/client';
import { migrate } from '../src/db/migrations';
import { seedCatalog, seedCorpus } from '../src/db/seed';
import { startLocalModel, subscribeModel } from '../src/llm/runtime';
import { SUGGESTIONS_CHANGED, peekShare } from '../src/share/inbox';
import { colors } from '../src/ui/theme';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: false,
    shouldSetBadge: false,
  }),
});

async function initDb(db: SQLiteDatabase) {
  await migrate(db);
  await seedCorpus(db);
  try {
    const { ensureReadingDict } = await import('../src/read/dict');
    await ensureReadingDict();
  } catch {
    // The small built-in list still answers taps.
  }
  // The catalog is extra. A failure here must not leave Okuma with no pack.
  try {
    await seedCatalog(db);
  } catch {
    // Corpus articles are already committed.
  }
}

/** The system clock and battery. Green on Wi-Fi; transparent otherwise. */
function ConnectionStatusBar() {
  const [onWifi, setOnWifi] = useState(false);
  const insets = useSafeAreaInsets();
  useEffect(() => subscribeUnmetered(setOnWifi), []);
  const backgroundColor = onWifi ? colors.mint : 'transparent';

  return (
    <>
      <StatusBar style="dark" />
      <NativeStatusBar backgroundColor={backgroundColor} barStyle="dark-content" />
      <View pointerEvents="none" style={[styles.statusScrim, { height: insets.top, backgroundColor }]} />
    </>
  );
}

function Loading() {
  return (
    <View style={styles.loading}>
      <ActivityIndicator color={colors.accent} />
    </View>
  );
}

function ShareListener() {
  const db = useDb();

  useEffect(() => {
    let alive = true;
    async function take(text: string) {
      try {
        await acceptShare(db, text);
        await suggestSharedReads(db);
      } catch {
        // The link stays pending and the Wi-Fi pass tries again.
      }
      if (!alive) return;
      DeviceEventEmitter.emit(SUGGESTIONS_CHANGED);
      router.navigate('/(tabs)/read');
    }

    peekShare().then((text) => {
      if (alive && text) void take(text);
    });
    const sub = DeviceEventEmitter.addListener('gunlukShare', (text: string) => {
      if (text) void take(text);
    });
    const modelSub = subscribeModel((status) => {
      if (status.phase === 'ready') {
        void processPendingShares(db).then(() => suggestSharedReads(db));
      }
    });
    return () => {
      alive = false;
      sub.remove();
      modelSub();
    };
  }, [db]);

  return null;
}

export default function RootLayout() {
  const [fontsLoaded] = useFonts({
    PressStart2P: require('../assets/fonts/PressStart2P-Regular.ttf'),
  });

  useEffect(() => {
    void startLocalModel().catch(() => {
      // The model status already records the failure for the banner and retry.
    });
  }, []);

  if (!fontsLoaded) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator color={colors.accent} />
      </View>
    );
  }

  return (
    <GestureHandlerRootView style={styles.root}>
      <SafeAreaProvider>
        <ConnectionStatusBar />
        <Suspense fallback={<Loading />}>
          <SQLiteProvider databaseName={DATABASE_NAME} onInit={initDb} useSuspense>
            <ShareListener />
            <ScourListener />
            <VocabWifiListener />
            <Stack
              screenOptions={{
                headerStyle: { backgroundColor: colors.bg },
                headerShadowVisible: false,
                headerTintColor: colors.text,
                contentStyle: { backgroundColor: colors.bg },
              }}
            >
              <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
              <Stack.Screen name="entry/[id]" options={{ title: '' }} />
              <Stack.Screen name="correction/[entryId]" options={{ title: 'Düzeltmeler' }} />
              <Stack.Screen name="settings/llm" options={{ title: 'Düzeltme modeli' }} />
              <Stack.Screen name="settings/scour" options={{ title: 'Yeni yazılar' }} />
              <Stack.Screen name="settings/interests" options={{ title: 'İlgi alanları' }} />
              <Stack.Screen name="settings/questions" options={{ title: 'Soru listesi' }} />
              <Stack.Screen name="settings/lessons" options={{ title: 'Kelime dersleri' }} />
              <Stack.Screen name="settings/shares" options={{ title: 'Paylaşılan bağlantılar' }} />
              <Stack.Screen name="settings/sources" options={{ title: 'Kaynaklar' }} />
              <Stack.Screen name="settings/budget" options={{ title: 'Harcama' }} />
              <Stack.Screen name="settings/progress" options={{ title: 'Hata türleri' }} />
              <Stack.Screen name="scan" options={{ title: 'Yazı tanıma' }} />
              <Stack.Screen name="article/[id]" options={{ title: '' }} />
            </Stack>
          </SQLiteProvider>
        </Suspense>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  statusScrim: { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 100 },
  loading: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.bg,
  },
});
