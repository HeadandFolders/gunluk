import { Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { useDb } from '../../src/db/client';
import {
  getApiKey,
  getSetting,
  setApiKey,
  setSetting,
  SETTING_KEYS,
} from '../../src/db/repo/settings';
import { resolveProvider } from '../../src/llm';
import { LlmError } from '../../src/llm/types';
import { Button, Card, SectionLabel } from '../../src/ui/components';
import { colors, radius, space, type } from '../../src/ui/theme';

function Field({
  label,
  hint,
  value,
  onChangeText,
  placeholder,
  secure,
}: {
  label: string;
  hint?: string;
  value: string;
  onChangeText: (v: string) => void;
  placeholder?: string;
  secure?: boolean;
}) {
  return (
    <View style={styles.field}>
      <Text style={type.label}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={colors.muted}
        style={styles.input}
        autoCapitalize="none"
        autoCorrect={false}
        secureTextEntry={secure}
      />
      {hint ? <Text style={type.caption}>{hint}</Text> : null}
    </View>
  );
}

export default function LlmSettingsScreen() {
  const db = useDb();

  const [baseUrl, setBaseUrl] = useState('');
  const [model, setModel] = useState('');
  const [key, setKey] = useState('');
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [testing, setTesting] = useState(false);

  useEffect(() => {
    (async () => {
      setBaseUrl((await getSetting(db, SETTING_KEYS.llmBaseUrl)) ?? '');
      setModel((await getSetting(db, SETTING_KEYS.llmModel)) ?? '');
      setKey((await getApiKey()) ?? '');
    })();
  }, [db]);

  async function save() {
    await setSetting(db, SETTING_KEYS.llmBaseUrl, baseUrl.trim());
    await setSetting(db, SETTING_KEYS.llmModel, model.trim());
    await setApiKey(key.trim());
    setStatus({ ok: true, text: 'Kaydedildi.' });
  }

  async function test() {
    await save();
    setTesting(true);
    setStatus(null);
    try {
      const provider = await resolveProvider(db);
      const res = await provider.complete({
        messages: [{ role: 'user', content: 'Yalnızca "tamam" yaz.' }],
        maxTokens: 8,
      });
      setStatus({ ok: true, text: `Bağlantı başarılı: "${res.text.trim().slice(0, 40)}"` });
    } catch (e) {
      setStatus({
        ok: false,
        text: e instanceof LlmError ? e.message : 'Bağlantı kurulamadı.',
      });
    } finally {
      setTesting(false);
    }
  }

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <Stack.Screen options={{ title: 'Düzeltme modeli' }} />

      <SectionLabel>Bağlantı</SectionLabel>
      <Card>
        <Field
          label="Adres"
          value={baseUrl}
          onChangeText={setBaseUrl}
          placeholder="https://api.openai.com/v1"
          hint="Bilgisayarındaki Ollama için: http://<bilgisayarın-IP>:11434/v1"
        />
        <Field
          label="Model"
          value={model}
          onChangeText={setModel}
          placeholder="gpt-4.1-mini"
          hint="Ollama'da örneğin: cere-llama-3-8b-tr"
        />
        <Field
          label="API anahtarı"
          value={key}
          onChangeText={setKey}
          placeholder="sk-…"
          secure
          hint="Cihazın güvenli deposunda saklanır. Yerel modellerde boş bırakılabilir."
        />
      </Card>

      <View style={styles.actions}>
        <Button label={testing ? 'Deneniyor…' : 'Kaydet ve dene'} icon="flash-outline" onPress={test} />
      </View>

      {testing ? <ActivityIndicator color={colors.accent} /> : null}

      {status ? (
        <Text
          style={[
            type.caption,
            { marginTop: space.md, color: status.ok ? colors.success : colors.danger },
          ]}
        >
          {status.text}
        </Text>
      ) : null}

      <Text style={[type.caption, styles.note]}>
        Bu geçici bir çözüm. Cihaz üstünde çalışan Türkçe modeli eklendiğinde düzeltmeler
        internet olmadan da çalışacak.
      </Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: space.lg, paddingBottom: space.xxl },
  field: { marginBottom: space.lg, gap: space.xs },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    paddingHorizontal: space.md,
    paddingVertical: space.md,
    fontSize: 16,
    color: colors.text,
    backgroundColor: colors.bg,
  },
  actions: { marginTop: space.lg },
  note: { marginTop: space.xl, lineHeight: 20 },
});
