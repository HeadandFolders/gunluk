import { Stack, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { useDb } from '../../src/db/client';
import {
  DEFAULT_LLM_MODEL,
  effectiveSetting,
  getDeepApiKey,
  getSetting,
  setDeepApiKey,
  setSetting,
  SETTING_KEYS,
} from '../../src/db/repo/settings';
import { lanReachable } from '../../src/llm/deep';
import { CLOUD_PROVIDER_PRESETS, createCloudProvider, presetForBaseUrl } from '../../src/llm/providers';
import { LlmError } from '../../src/llm/types';
import { ModelBanner, useModelStatus } from '../../src/llm/ModelBanner';
import { Button, Card, SectionLabel } from '../../src/ui/components';
import { colors, radius, space, type } from '../../src/ui/theme';

export default function LlmSettingsScreen() {
  const db = useDb();
  const model = useModelStatus();

  const [key, setKey] = useState('');
  const [hasKey, setHasKey] = useState(false);
  const [deepModel, setDeepModel] = useState('');
  const [baseUrl, setBaseUrl] = useState('');
  const [lanUrl, setLanUrl] = useState('');
  const [lanModel, setLanModel] = useState('');
  const [lanState, setLanState] = useState<'unknown' | 'up' | 'down'>('unknown');
  const [saved, setSaved] = useState(false);
  const [checking, setChecking] = useState(false);
  const [keyStatus, setKeyStatus] = useState<{ ok: boolean; text: string } | null>(null);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      (async () => {
        const [stored, cloudModel, cloudUrl, url, lan] = await Promise.all([
          getDeepApiKey(),
          getSetting(db, SETTING_KEYS.deepModel),
          getSetting(db, SETTING_KEYS.deepBaseUrl),
          getSetting(db, SETTING_KEYS.deepLanBaseUrl),
          getSetting(db, SETTING_KEYS.deepLanModel),
        ]);
        if (!alive) return;
        setHasKey(Boolean(stored));
        setDeepModel(effectiveSetting(SETTING_KEYS.deepModel, cloudModel));
        setBaseUrl(cloudUrl ?? '');
        setLanUrl(url ?? '');
        setLanModel(lan ?? '');
      })();
      return () => {
        alive = false;
      };
    }, [db]),
  );

  async function save() {
    const entered = key.trim();
    if (entered) {
      await setDeepApiKey(entered);
      setHasKey(true);
      setKey('');
    }
    await setSetting(db, SETTING_KEYS.deepModel, deepModel.trim());
    await setSetting(db, SETTING_KEYS.deepBaseUrl, baseUrl.trim());
    await setSetting(db, SETTING_KEYS.deepLanBaseUrl, lanUrl.trim());
    await setSetting(db, SETTING_KEYS.deepLanModel, lanModel.trim());
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);

    const pingKey = entered || (await getDeepApiKey());
    if (!pingKey) return;
    setChecking(true);
    setKeyStatus(null);
    try {
      const provider = createCloudProvider({
        apiKey: pingKey,
        model: effectiveSetting(SETTING_KEYS.deepModel, deepModel.trim() || null),
        baseUrl: effectiveSetting(SETTING_KEYS.deepBaseUrl, baseUrl.trim() || null),
      });
      const response = await provider.complete({
        messages: [{ role: 'user', content: 'hi' }],
        maxTokens: 64,
        temperature: 0,
      });
      setKeyStatus(
        response.text.trim()
          ? { ok: true, text: 'Anahtar çalışıyor' }
          : { ok: false, text: 'Model boş yanıt döndürdü.' },
      );
    } catch (err) {
      setKeyStatus({
        ok: false,
        text: err instanceof LlmError ? err.message : 'Anahtar doğrulanamadı.',
      });
    } finally {
      setChecking(false);
    }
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
          kullanılan kelimeleri ve doğal olmayan ifadeleri de söyler. Anahtarın
          gittiği adres aşağıda. Kota dolarsa ya da ağ yoksa bilgisayardaki
          modele düşer.
        </Text>
      </Card>

      <Card>
        <Text style={type.label}>API anahtarı</Text>
        <Text style={[type.caption, { marginTop: space.xs }]}>
          OpenAI uyumlu herhangi bir anahtar. Aşağıdan bir servis seç, ya da
          adres ve model adını kendin yaz.
        </Text>
        <TextInput
          value={key}
          onChangeText={setKey}
          placeholder={hasKey ? 'Kayıtlı — değiştirmek için yeni anahtar yaz' : 'API anahtarı'}
          placeholderTextColor={colors.muted}
          style={styles.input}
          autoCapitalize="none"
          autoCorrect={false}
          secureTextEntry
        />
        {checking ? (
          <Text style={[type.caption, { marginTop: space.sm, color: colors.muted }]}>Kontrol ediliyor…</Text>
        ) : keyStatus ? (
          <Text
            style={[
              type.caption,
              { marginTop: space.sm, color: keyStatus.ok ? colors.success : colors.danger },
            ]}
          >
            {keyStatus.text}
          </Text>
        ) : null}
        {hasKey ? (
          <Pressable onPress={clearKey} hitSlop={8}>
            <Text style={[type.caption, { color: colors.danger, marginTop: space.sm }]}>
              Anahtarı sil
            </Text>
          </Pressable>
        ) : null}

        <Text style={[type.label, { marginTop: space.lg }]}>Servis</Text>
        <View style={styles.choices}>
          {CLOUD_PROVIDER_PRESETS.map((preset) => {
            const on = presetForBaseUrl(baseUrl)?.id === preset.id;
            return (
              <Pressable
                key={preset.id}
                onPress={() => {
                  setBaseUrl(preset.baseUrl);
                  setDeepModel(preset.model);
                }}
                style={[styles.choice, on && styles.choiceOn]}
              >
                <Text style={[type.caption, on && styles.choiceOnLabel]}>{preset.label}</Text>
              </Pressable>
            );
          })}
        </View>

        <Text style={[type.label, { marginTop: space.lg }]}>Adres</Text>
        <TextInput
          value={baseUrl}
          onChangeText={setBaseUrl}
          placeholder="https://api.groq.com/openai/v1"
          placeholderTextColor={colors.muted}
          style={styles.input}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
        />
        <Text style={[type.label, { marginTop: space.lg }]}>Model</Text>
        <TextInput
          value={deepModel}
          onChangeText={setDeepModel}
          placeholder="llama-3.3-70b-versatile"
          placeholderTextColor={colors.muted}
          style={styles.input}
          autoCapitalize="none"
          autoCorrect={false}
        />

        <Text style={[type.caption, { marginTop: space.md, color: colors.muted }]}>
          Derin kontrolde yazdığın metin bu adrese gider. Günlüğün telefonda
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

      <Button
        label={checking ? 'Kontrol ediliyor…' : saved ? 'Kaydedildi' : 'Kaydet'}
        icon="save-outline"
        onPress={() => {
          if (!checking) void save();
        }}
      />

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
