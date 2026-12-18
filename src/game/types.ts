export type GameLang = 'en' | 'tr';

/** One playable pair. Languages are explicit — never inferred from column order. */
export type GameWord = {
  /** `game_words.id`. The same id is used in both directions. */
  id: string;
  prompt_text: string;
  prompt_lang: GameLang;
  /** Main answer first, then same-length alternatives. */
  answer_text: string[];
  answer_lang: GameLang;
};

/** A row before validation. The loader must set langs; text is not trusted. */
export type GameCandidate = {
  prompt_text: string;
  prompt_lang: GameLang;
  answer_text: string;
  answer_lang: GameLang;
  /** Extra Turkish answers, same letter count as answer_text. */
  alt_answers?: string[];
};

/** Which way the round is played. Stored explicitly, not inferred from text. */
export type GuessDirection = 'en-tr' | 'tr-en';

export type GamePhase = 'start' | 'play' | 'over';

/** Seconds allowed for each word. Change this to retune the round. */
export const WORD_TIME_SECONDS = 16;
/** Gentle background pulse, and the stronger timer pulse, start at this mark. */
export const PULSE_THRESHOLD = 3;
