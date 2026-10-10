import { CameraView, useCameraPermissions } from 'expo-camera';
import { Directory, File, Paths } from 'expo-file-system';
import { Stack, router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import {
  Image,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { createCapturedEntry } from '../src/db/repo/capture';
import { useDb } from '../src/db/client';
import { newId } from '../src/lib/id';
import { renderInkPng } from '../src/ocr/png';
import { recognizeImage, type Recognition } from '../src/ocr/recognize';
import { LlmError } from '../src/llm/types';
import { Button } from '../src/ui/components';
import { colors, radius, space, type } from '../src/ui/theme';

const INK_W = 360;
const INK_H = 480;

type Point = { x: number; y: number };
type Review = {
  uri: string;
  source: 'scanned' | 'ink';
  text: string;
  ocr: Recognition | null;
};

function scansDir(): Directory {
  const dir = new Directory(Paths.document, 'scans');
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  return dir;
}

export default function ScanScreen() {
  const db = useDb();
  const camera = useRef<CameraView>(null);
  const [permission, requestPermission] = useCameraPermissions();
  const [mode, setMode] = useState<'choose' | 'camera' | 'ink' | 'review'>('choose');
  const [review, setReview] = useState<Review | null>(null);
  const [reading, setReading] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [strokes, setStrokes] = useState<Point[][]>([]);
  const [box, setBox] = useState({ w: 1, h: 1 });
  const strokesRef = useRef(strokes);
  strokesRef.current = strokes;
  const readUri = useRef<string | null>(null);

  const reviewUri = review?.uri ?? null;
  useEffect(() => {
    if (!reviewUri || readUri.current === reviewUri) return;
    readUri.current = reviewUri;
    let alive = true;
    setReading(true);
    setNote(null);
    recognizeImage(db, reviewUri)
      .then((ocr) => {
        if (!alive) return;
        setReview((prev) => (prev && prev.uri === reviewUri ? { ...prev, text: prev.text || ocr.text, ocr } : prev));
      })
      .catch((err) => {
        if (!alive) return;
        setNote(err instanceof LlmError ? err.message : 'Yazı okunamadı. Metni kendin yazabilirsin.');
      })
      .finally(() => {
        if (alive) setReading(false);
      });
    return () => {
      alive = false;
    };
  }, [db, reviewUri]);

  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: (event) => {
        const point = { x: event.nativeEvent.locationX, y: event.nativeEvent.locationY };
        const next = [...strokesRef.current, [point]];
        strokesRef.current = next;
        setStrokes(next);
      },
      onPanResponderMove: (event) => {
        const point = { x: event.nativeEvent.locationX, y: event.nativeEvent.locationY };
        const copy = strokesRef.current.map((stroke) => stroke.slice());
        const stroke = copy[copy.length - 1];
        const prev = stroke?.[stroke.length - 1];
        if (!stroke || (prev && Math.hypot(point.x - prev.x, point.y - prev.y) < 3)) return;
        stroke.push(point);
        strokesRef.current = copy;
        setStrokes(copy);
      },
    }),
  ).current;

  async function shoot() {
    const photo = await camera.current?.takePictureAsync({ quality: 0.4 });
    if (!photo?.uri) return;
    const dest = new File(scansDir(), `${newId()}.jpg`);
    await new File(photo.uri).copy(dest);
    setReview({ uri: dest.uri, source: 'scanned', text: '', ocr: null });
    setMode('review');
  }

  function finishInk() {
    if (!strokesRef.current.some((stroke) => stroke.length > 0)) return;
    const mapped = strokesRef.current.map((stroke) =>
      stroke.map((point) => ({
        x: (point.x / box.w) * INK_W,
        y: (point.y / box.h) * INK_H,
      })),
    );
    const png = renderInkPng(INK_W, INK_H, mapped);
    const dest = new File(scansDir(), `${newId()}.png`);
    dest.create();
    dest.write(png);
    setReview({ uri: dest.uri, source: 'ink', text: '', ocr: null });
    setMode('review');
  }

  async function save() {
    if (!review) return;
    const id = await createCapturedEntry(db, {
      source: review.source,
      imageUri: review.uri,
      bodyTr: review.text,
      ocr: review.ocr
        ? { provider: review.ocr.provider, model: review.ocr.model, rawText: review.ocr.text }
        : null,
    });
    router.replace(`/entry/${id}`);
  }

  return (
    <View style={styles.root}>
      <Stack.Screen options={{ title: 'Yazı tanıma' }} />

      {mode === 'choose' ? (
        <View style={styles.choose}>
          <Text style={[type.body, styles.lead]}>
            Defterinin fotoğrafını çek, ya da parmağınla yaz. Okunan metni kaydetmeden önce düzeltirsin.
          </Text>
          <Button label="Fotoğraf" icon="camera-outline" onPress={() => setMode('camera')} />
          <View style={{ height: space.sm }} />
          <Button label="Parmakla yaz" icon="brush-outline" variant="secondary" onPress={() => setMode('ink')} />
        </View>
      ) : null}

      {mode === 'camera' ? (
        !permission ? (
          <View style={styles.choose} />
        ) : permission.granted ? (
          <View style={styles.cameraWrap}>
            <CameraView ref={camera} style={styles.camera} facing="back" />
            <View style={styles.shutterRow}>
              <Pressable onPress={() => void shoot()} style={styles.shutter}>
                <Text style={styles.shutterLabel}>Çek</Text>
              </Pressable>
            </View>
          </View>
        ) : (
          <View style={styles.choose}>
            <Text style={type.body}>El yazısını okumak için kameraya izin ver.</Text>
            <View style={{ height: space.md }} />
            <Button label="İzin ver" icon="camera-outline" onPress={() => void requestPermission()} />
          </View>
        )
      ) : null}

      {mode === 'ink' ? (
        <View style={styles.inkWrap}>
          <View
            style={styles.pad}
            onLayout={(event) =>
              setBox({ w: event.nativeEvent.layout.width, h: event.nativeEvent.layout.height })
            }
            {...pan.panHandlers}
          >
            {strokes.flatMap((stroke, s) =>
              stroke.map((point, i) => (
                <View key={`${s}-${i}`} style={[styles.dot, { left: point.x - 3, top: point.y - 3 }]} />
              )),
            )}
          </View>
          <View style={styles.inkActions}>
            <Button
              label="Temizle"
              icon="trash-outline"
              variant="secondary"
              onPress={() => {
                strokesRef.current = [];
                setStrokes([]);
              }}
            />
            <View style={{ height: space.sm }} />
            <Button label="Oku" icon="eye-outline" onPress={finishInk} />
          </View>
        </View>
      ) : null}

      {mode === 'review' && review ? (
        <ScrollView contentContainerStyle={styles.review} keyboardShouldPersistTaps="handled">
          <Image source={{ uri: review.uri }} style={styles.preview} resizeMode="contain" />
          <Text style={[type.caption, { marginTop: space.md }]}>
            {reading ? 'Okunuyor…' : 'Metni kontrol et, sonra günlüğe kaydet.'}
          </Text>
          {note ? <Text style={[type.caption, styles.note]}>{note}</Text> : null}
          <TextInput
            value={review.text}
            onChangeText={(text) => setReview({ ...review, text })}
            multiline
            placeholder="Okunan metin"
            placeholderTextColor={colors.muted}
            style={styles.transcript}
            textAlignVertical="top"
          />
          <Button label="Günlüğe kaydet" icon="checkmark" onPress={() => void save()} />
        </ScrollView>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  choose: { padding: space.lg },
  lead: { marginBottom: space.lg },
  cameraWrap: { flex: 1 },
  camera: { flex: 1 },
  shutterRow: { position: 'absolute', bottom: 32, left: 0, right: 0, alignItems: 'center' },
  shutter: {
    backgroundColor: colors.accent,
    paddingHorizontal: space.xl,
    paddingVertical: space.md,
    borderRadius: radius.lg,
  },
  shutterLabel: { color: '#fff', fontSize: 16, fontWeight: '600' },
  inkWrap: { flex: 1, padding: space.lg },
  pad: {
    flex: 1,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    overflow: 'hidden',
  },
  dot: {
    position: 'absolute',
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.text,
  },
  inkActions: { marginTop: space.md },
  review: { padding: space.lg, paddingBottom: space.xxl },
  preview: { width: '100%', height: 220, backgroundColor: colors.surfaceAlt, borderRadius: radius.md },
  note: { marginTop: space.sm, color: colors.danger, lineHeight: 18 },
  transcript: {
    ...type.editor,
    minHeight: 180,
    marginVertical: space.md,
  },
});
