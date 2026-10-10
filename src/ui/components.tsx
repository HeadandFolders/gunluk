import { Ionicons } from '@expo/vector-icons';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, radius, space, type } from './theme';

/** Diagonal black-and-white border used only for Threads posts. */
export function ThreadsFrame({ children }: { children: ReactNode }) {
  return (
    <View style={styles.threadsFrame}>
      <View pointerEvents="none" style={styles.threadsStripes}>
        {Array.from({ length: 160 }, (_, i) => (
          <View
            key={i}
            style={{ flex: 1, backgroundColor: i % 2 === 0 ? '#111111' : '#FFFFFF' }}
          />
        ))}
      </View>
      <View style={styles.threadsInner}>{children}</View>
    </View>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: object }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function Button({
  label,
  onPress,
  icon,
  variant = 'primary',
}: {
  label: string;
  onPress: () => void;
  icon?: keyof typeof Ionicons.glyphMap;
  variant?: 'primary' | 'secondary';
}) {
  const primary = variant === 'primary';
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        primary ? styles.buttonPrimary : styles.buttonSecondary,
        pressed && styles.pressed,
      ]}
    >
      {icon ? (
        <Ionicons name={icon} size={18} color={primary ? '#fff' : colors.text} />
      ) : null}
      <Text style={[styles.buttonLabel, !primary && { color: colors.text }]}>{label}</Text>
    </Pressable>
  );
}

export function EmptyState({
  icon,
  title,
  body,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  body: string;
}) {
  return (
    <View style={styles.empty}>
      <Ionicons name={icon} size={40} color={colors.border} />
      <Text style={[type.heading, styles.emptyTitle]}>{title}</Text>
      <Text style={[type.caption, styles.emptyBody]}>{body}</Text>
    </View>
  );
}

/** CEFR band, e.g. "B1". */
export function LevelBadge({ level }: { level: string | null }) {
  if (!level) return null;
  return (
    <View style={styles.badge}>
      <Text style={styles.badgeLabel}>{level}</Text>
    </View>
  );
}

export function SectionLabel({ children }: { children: ReactNode }) {
  return <Text style={[type.label, styles.sectionLabel]}>{children}</Text>;
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: space.lg,
  },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.sm,
    paddingVertical: space.md,
    paddingHorizontal: space.lg,
    borderRadius: radius.md,
  },
  buttonPrimary: { backgroundColor: colors.accent },
  buttonSecondary: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  buttonLabel: { color: '#fff', fontSize: 16, fontWeight: '600' },
  pressed: { opacity: 0.75 },
  empty: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: space.xxl * 2,
    paddingHorizontal: space.xl,
  },
  emptyTitle: {
    alignSelf: 'stretch',
    textAlign: 'center',
    marginTop: space.md,
    lineHeight: 28,
  },
  emptyBody: { alignSelf: 'stretch', textAlign: 'center', marginTop: space.sm, lineHeight: 18 },
  badge: {
    paddingHorizontal: space.sm,
    paddingVertical: 2,
    borderRadius: radius.sm,
    backgroundColor: colors.accentSoft,
  },
  badgeLabel: { fontSize: 12, fontWeight: '700', color: colors.accent },
  sectionLabel: {
    textTransform: 'uppercase',
    letterSpacing: 0.8,
    marginBottom: space.sm,
  },
  threadsFrame: {
    borderRadius: radius.md,
    overflow: 'hidden',
    padding: 8,
    marginBottom: space.sm,
  },
  threadsStripes: {
    position: 'absolute',
    left: '-60%',
    top: '-60%',
    width: '220%',
    height: '220%',
    transform: [{ rotate: '-45deg' }],
  },
  threadsInner: {
    backgroundColor: colors.bg,
    borderRadius: radius.sm,
  },
});
