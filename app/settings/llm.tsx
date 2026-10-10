import { Stack, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { useDb } from '../../src/db/client';
import {
  DEFAULT_LLM_MODEL,
  getDeepApiKey,
  getSetting,
  setDeepApiKey,
  setSetting,
  SETTING_KEYS,
} from '../../src/db/repo/settings';
import { GEMINI_MODEL_CHOICES } from '../../src/llm/gemini';
import { lanReachable } from '../../src/llm/deep';
import { ModelBanner, useModelStatus } from '../../src/llm/ModelBanner';
import { Button, Card, SectionLabel } from '../../src/ui/components';
import { colors, radius, space, type } from '../../src/ui/theme';

export default function LlmSettingsScreen() {
  const db = useDb();
  const model = useModelStatus();

  const [key, setKey] = useState('');
  const [hasKey, setHasKey] = useState(false);
  const [deepModel, setDeepModel] = useState<string>(GEMINI_MODEL_CHOICES[0].id);
  const [lanUrl, setLanUrl] = useState('');
  const [lanModel, setLanModel] = useState('');
  const [lanState, setLanState] = useState<'unknown' | 'up' | 'down'>('unknown');
  const [saved, setSaved] = useState(false);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      (async () => {
        const [stored, cloudModel, url, lan] = await Promise.all([
          getDeepApiKey(),
          getSetting(db, SETTING_KEYS.deepModel),
          getSetting(db, SETTING_KEYS.deepLanBaseUrl),
          getSetting(db, SETTING_KEYS.deepLanModel),
        ]);
        if (!alive) return;
        setHasKey(Boolean(stored));
        if (cloudModel) setDeepModel(cloudModel);
        setLanUrl(url ?? '');
        setLanModel(lan ?? '');
      })();
      return () => {
        alive = false;
      };
    }, [db]),
  );

  async function save() {
    if (key.trim()) {
      await setDeepApiKey(key.trim());
      setHasKey(true);
      setKey('');
    }
    await setSetting(db, SETTING_KEYS.deepModel, deepModel);
    await setSetting(db, SETTING_KEYS.deepLanBaseUrl, lanUrl.trim());
    await setSetting(db, SETTING_KEYS.deepLanModel, lanModel.trim());
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  }

  async function testLan() {
    setLanState('unknown');
    setLanState((await lanReachable(lanUrl.trim())) ? 'up' : 'down');
  }

  async function clearKey() {
    await setDeepApiKey('');
    setHasKey(false);
  }

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <Stack.Screen options={{ title: 'Düzeltme modeli' }} />

      <SectionLabel>Telefondaki model</SectionLabel>
      <Card>
        <Text style={type.body}>{DEFAULT_LLM_MODEL}</Text>
        <Text style={[type.caption, { marginTop: space.sm }]}>
          VNGRS’nin Türkçe modeli. Uygulama açılınca yüklenir ve bu ziyaret
          boyunca açık kalır. İnternet gerekmez. Ek ve yazım hatalarını bulur;
          kelime seçimi için derin kontrolü kullan.
        </Text>
        {model.phase === 'ready' || model.phase === 'idle' ? (
          <Text style={[type.caption, { marginTop: space.sm, color: phaseColor(model.phase) }]}>
            {model.phase === 'ready' ? 'Hazır' : 'Yükleniyor…'}
          </Text>
        ) : null}
      </Card>

      <SectionLabel>Derin kontrol</SectionLabel>
      <Card>
        <Text style={type.caption}>
          Daha büyük bir model yazıyı bütün olarak okur: yanlış bağlamda
          kullanılan kelimeleri ve doğal olmayan ifadeleri de söyler. Önce
          Gemini’ye gider; anahtar yoksa, kota dolmuşsa veya ağ yoksa
          bilgisayardaki modele düşer.
        </Text>
      </Card>

      <Card>
        <Text style={type.label}>Gemini anahtarı</Text>
        <Text style={[type.caption, { marginTop: space.xs }]}>
          aistudio.google.com/apikey adresinden ücretsiz alınır. Günde 1.500
          isteğe kadar ücretsizdir; günlük bir derin kontrol bunun çok altında
          kalır.
        </Text>
        <TextInput
          value={key}
          onChangeText={setKey}
          placeholder={hasKey ? 'Kayıtlı — değiştirmek için yeni anahtar yaz' : 'AIza…'}
          placeholderTextColor={colors.muted}
          style={styles.input}
          autoCapitalize="none"
          autoCorrect={false}
          secureTextEntry
        />
        {hasKey ? (
          <Pressable onPress={clearKey} hitSlop={8}>
            <Text style={[type.caption, { color: colors.danger, marginTop: space.sm }]}>
              Anahtarı sil
            </Text>
          </Pressable>
        ) : null}

        <Text style={[type.label, { marginTop: space.lg }]}>Gemini modeli</Text>
        <View style={styles.choices}>
          {GEMINI_MODEL_CHOICES.map((choice) => (
            <Pressable
              key={choice.id}
              onPress={() => setDeepModel(choice.id)}
              style={[styles.choice, deepModel === choice.id && styles.choiceOn]}
            >
              <Text style={[type.caption, deepModel === choice.id && styles.choiceOnLabel]}>
                {choice.label}
              </Text>
            </Pressable>
          ))}
        </View>

        <Text style={[type.caption, { marginTop: space.md, color: colors.muted }]}>
          Derin kontrolde yazdığın metin Google’a gider. Günlüğün telefonda
          kalsın istersen yalnızca bilgisayar adresini doldur.
        </Text>
      </Card>

      <Card>
        <Text style={type.label}>Bilgisayardaki model (isteğe bağlı)</Text>
        <Text style={[type.caption, { marginTop: space.xs }]}>
          LM Studio’da sunucuyu açıp adresi yaz. Aynı Wi-Fi’dayken buraya gider,
          hiçbir şey internete çıkmaz.
        </Text>
        <TextInput
          value={lanUrl}
          onChangeText={setLanUrl}
          placeholder="http://192.168.1.103:1234/v1"
          placeholderTextColor={colors.muted}
          style={styles.input}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
        />
        <TextInput
          value={lanModel}
          onChangeText={setLanModel}
          placeholder="qwen3.5-9b"
          placeholderTextColor={colors.muted}
          style={styles.input}
          autoCapitalize="none"
          autoCorrect={false}
        />
        {lanUrl.trim() ? (
          <Pressable onPress={testLan} hitSlop={8}>
            <Text style={[type.caption, { color: colors.accent, marginTop: space.sm }]}>
              {lanState === 'up'
                ? 'Bağlandı'
                : lanState === 'down'
                  ? 'Ulaşılamadı — LM Studio sunucusu açık mı?'
                  : 'Bağlantıyı dene'}
            </Text>
          </Pressable>
        ) : null}
      </Card>

      <Button label={saved ? 'Kaydedildi' : 'Kaydet'} icon="save-outline" onPress={save} />

      <ModelBanner />
    </ScrollView>
  );
}

function phaseColor(phase: string): string {
  if (phase === 'ready') return colors.success;
  if (phase === 'error') return colors.danger;
  return colors.muted;
}

const styles = StyleSheet.create({
  content: { padding: space.lg, paddingBottom: space.xxl, gap: space.lg },
  input: {
    marginTop: space.sm,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    color: colors.text,
    fontSize: 15,
  },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginTop: space.sm },
  choice: {
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
  },
  choiceOn: { backgroundColor: colors.accentSoft, borderColor: colors.accent },
  choiceOnLabel: { color: colors.accent, fontWeight: '600' },
});
