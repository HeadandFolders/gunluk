interface MlkitTranslate {
  translate: (input: {
    text: string;
    sourceLanguage: string;
    targetLanguage: string;
    downloadModelIfNeeded?: boolean;
  }) => Promise<string>;
}

let loaded: MlkitTranslate | null | undefined;

/**
 * On-device Turkish to English, used only when nothing is cached.
 * The native module is optional: a build without it simply has no fallback.
 */
export async function mlkitTranslate(text: string): Promise<string | null> {
  const translator = load();
  const source = text.trim();
  if (!translator || !source) return null;
  try {
    const result = await translator.translate({
      text: source.slice(0, 1200),
      sourceLanguage: 'tr',
      targetLanguage: 'en',
      downloadModelIfNeeded: true,
    });
    const clean = result?.trim();
    return clean || null;
  } catch {
    return null;
  }
}

function load(): MlkitTranslate | null {
  if (loaded !== undefined) return loaded;
  try {
    const mod = require('@react-native-ml-kit/translate') as {
      default?: MlkitTranslate;
      translate?: MlkitTranslate['translate'];
    };
    const candidate = typeof mod.translate === 'function' ? (mod as MlkitTranslate) : mod.default;
    loaded = candidate && typeof candidate.translate === 'function' ? candidate : null;
  } catch {
    loaded = null;
  }
  return loaded;
}
