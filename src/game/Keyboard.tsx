import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { playKeyFeedback } from './sounds';
import { arcade } from './theme';

const ROW1 = ['Q', 'W', 'E', 'R', 'T', 'Y', 'U', 'I', 'O', 'P', 'Ğ', 'Ü'] as const;
const ROW2 = ['A', 'S', 'D', 'F', 'G', 'H', 'J', 'K', 'L', 'Ş', 'İ'] as const;
const ROW3 = ['Z', 'X', 'C', 'V', 'B', 'N', 'M', 'Ö', 'Ç'] as const;

type Props = {
  onKey: (letter: string) => void;
  onBackspace: () => void;
  disabled?: boolean;
};

function Key({
  label,
  wide,
  onPress,
  disabled,
}: {
  label: string;
  wide?: boolean;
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
        wide && styles.keyWide,
        flash && styles.keyFlash,
        pressed && styles.keyPressed,
        disabled && styles.keyDisabled,
      ]}
    >
      <Text style={[styles.keyLabel, wide && styles.keyLabelWide]}>{label}</Text>
    </Pressable>
  );
}

export function TurkishKeyboard({ onKey, onBackspace, disabled }: Props) {
  return (
    <View style={styles.wrap}>
      <View style={styles.row}>
        {ROW1.map((k) => (
          <Key key={k} label={k} onPress={() => onKey(k)} disabled={disabled} />
        ))}
      </View>
      <View style={styles.row}>
        {ROW2.map((k) => (
          <Key key={k} label={k} onPress={() => onKey(k)} disabled={disabled} />
        ))}
      </View>
      <View style={styles.row}>
        {ROW3.map((k) => (
          <Key key={k} label={k} onPress={() => onKey(k)} disabled={disabled} />
        ))}
        <Key label="⌫" wide onPress={onBackspace} disabled={disabled} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    width: '100%',
    backgroundColor: arcade.keyboardBg,
    borderRadius: 16,
    borderWidth: 3,
    borderColor: arcade.ink,
    paddingHorizontal: 6,
    paddingVertical: 10,
    gap: 6,
    // Hard offset “shadow” via border twin (Android elevation is soft/blurry).
    borderBottomWidth: 7,
    borderRightWidth: 7,
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 4,
  },
  key: {
    flexGrow: 1,
    flexBasis: 0,
    minWidth: 22,
    maxWidth: 36,
    height: 42,
    borderRadius: 8,
    backgroundColor: arcade.key,
    borderWidth: 2,
    borderColor: arcade.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  keyWide: {
    maxWidth: 56,
    flexGrow: 1.4,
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
    fontSize: 11,
    color: arcade.ink,
  },
  keyLabelWide: {
    fontSize: 14,
  },
});
