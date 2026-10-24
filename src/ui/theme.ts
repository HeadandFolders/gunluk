export const colors = {
  bg: '#FBF7F0',
  surface: '#FFFFFF',
  surfaceAlt: '#F4EDE2',
  text: '#1F1B16',
  muted: '#8A7F72',
  border: '#E8DFD2',
  accent: '#C1440E',
  accentSoft: '#FBEAE3',
  /** Tab bar while the phone is on Wi-Fi. Also the newest Okuma batch. */
  mint: '#98F5C4',
  /**
   * Newest-batch cards. #1F1B16 on #98F5C4 is about 13.8:1.
   * The muted brown (#8A7F72) is only about 3:1 on this green, so those
   * cards use the normal text color for the source line and preview.
   */
  fresh: '#98F5C4',
  freshBorder: '#0E7A45',
  success: '#2E7D4F',
  danger: '#B3261E',
};

export const space = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
};

export const radius = {
  sm: 8,
  md: 12,
  lg: 18,
};

export const type = {
  title: { fontSize: 28, fontWeight: '700' as const, color: colors.text },
  heading: { fontSize: 20, fontWeight: '600' as const, color: colors.text },
  body: { fontSize: 16, lineHeight: 24, color: colors.text },
  /** Comfortable for long-form Turkish writing. */
  editor: { fontSize: 18, lineHeight: 30, color: colors.text },
  label: { fontSize: 13, fontWeight: '600' as const, color: colors.muted },
  caption: { fontSize: 13, color: colors.muted },
};
