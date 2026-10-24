export type GameWord = {
  /** English prompt shown at the top. */
  en: string;
  /** Accepted Turkish answers (same letter count as the primary). */
  tr: string[];
};

export type GamePhase = 'start' | 'play' | 'over';

export const ROUND_SECONDS = 12;
export const PULSE_THRESHOLD = 3;
