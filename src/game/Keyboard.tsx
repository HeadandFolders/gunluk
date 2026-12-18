import { useState } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { playKeyFeedback } from './sounds';
import { arcade } from './theme';

const TR_ROW1 = ['Q', 'W', 'E', 'R', 'T', 'Y', 'U', 'I', 'O', 'P', 'Ğ', 'Ü'] as const;
const TR_ROW2 = ['A', 'S', 'D', 'F', 'G', 'H', 'J', 'K', 'L', 'Ş', 'İ'] as const;
const TR_ROW3 = ['Z', 'X', 'C', 'V', 'B', 'N', 'M', 'Ö', 'Ç'] as const;

const EN_ROW1 = ['Q', 'W', 'E', 'R', 'T', 'Y', 'U', 'I', 'O', 'P'] as const;
const EN_ROW2 = ['A', 'S', 'D', 'F', 'G', 'H', 'J', 'K', 'L'] as const;
const EN_ROW3 = ['Z', 'X', 'C', 'V', 'B', 'N', 'M'] as const;

const GAP = 4;
const PAD = 5;
const BORDER = 3;
const SHADOW = 4;

type Props = {
  layout: 'tr' | 'en';
  onKey: (letter: string) => void;
  onBackspace: () => void;
  disabled?: boolean;
};

function Key({
  label,
  width,
  height,
  fontSize,
  onPress,
  disabled,
}: {
  label: string;
  width: number;
  height: number;
  fontSize: number;
  onPress: () => void;
  disabled?: boolean;
}) {
  const [flash, setFlash] = useState(false);

  return (
    <Pressable
      disabled={disabled}
      onPress={() => {
        playKeyFeedback();
        setFlash(true);
        setTimeout(() => setFlash(false), 80);
        onPress();
      }}
      style={({ pressed }) => [
        styles.key,
        { width, height },
        flash && styles.keyFlash,
        pressed && styles.keyPressed,
        disabled && styles.keyDisabled,
      ]}
    >
      <Text style={[styles.keyLabel, { fontSize, lineHeight: fontSize + 4 }]}>{label}</Text>
    </Pressable>
  );
}

export function GameKeyboard({ layout, onKey, onBackspace, disabled }: Props) {
  const { width: screenW, height: screenH } = useWindowDimensions();
  const rows = layout === 'tr' ? [TR_ROW1, TR_ROW2, TR_ROW3] : [EN_ROW1, EN_ROW2, EN_ROW3];
  const widest = Math.max(...rows.map((row) => row.length));
  const chromeX = PAD * 2 + BORDER + (BORDER + SHADOW);
  const chromeY = PAD * 2 + BORDER + (BORDER + SHADOW);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const innerW = (box.w || screenW - 8) - chromeX;
  const innerH = (box.h || Math.round(screenH * 0.4)) - chromeY;
  const keyWidth = Math.max(0, (innerW - (widest - 1) * GAP) / widest);
  const keyHeight = Math.max(0, (innerH - (rows.length - 1) * GAP) / rows.length);
  const fontSize = Math.max(12, Math.min(26, Math.round(Math.min(keyWidth, keyHeight) * 0.42)));

  return (
    <View
      style={styles.wrap}
      onLayout={(event) => {
        const { width, height } = event.nativeEvent.layout;
        setBox((prev) => (prev.w === width && prev.h === height ? prev : { w: width, h: height }));
      }}
    >
      {rows.map((row, index) => (
        <View key={row[0]} style={styles.row}>
          {row.map((k) => (
            <Key
              key={k}
              label={k}
              width={keyWidth}
              height={keyHeight}
              fontSize={fontSize}
              onPress={() => onKey(k)}
              disabled={disabled}
            />
          ))}
          {index === rows.length - 1 ? (
            <Key
              label="⌫"
              width={keyWidth * 1.5}
              height={keyHeight}
              fontSize={fontSize}
              onPress={onBackspace}
              disabled={disabled}
            />
          ) : null}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flex: 1,
    width: '100%',
    backgroundColor: arcade.keyboardBg,
    borderRadius: 16,
    borderWidth: BORDER,
    borderColor: arcade.ink,
    paddingHorizontal: PAD,
    paddingVertical: PAD,
    gap: GAP,
    borderBottomWidth: BORDER + SHADOW,
    borderRightWidth: BORDER + SHADOW,
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: GAP,
  },
  key: {
    borderRadius: 8,
    backgroundColor: arcade.key,
    borderWidth: 2,
    borderColor: arcade.ink,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  keyFlash: {
    backgroundColor: arcade.keyFlash,
  },
  keyPressed: {
    transform: [{ translateX: 1 }, { translateY: 1 }],
  },
  keyDisabled: {
    opacity: 0.45,
  },
  keyLabel: {
    fontFamily: arcade.font,
    color: arcade.ink,
    textAlign: 'center',
    includeFontPadding: false,
  },
});
