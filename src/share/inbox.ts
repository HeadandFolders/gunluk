import { NativeModules } from 'react-native';

export const SUGGESTIONS_CHANGED = 'suggestions-changed';

/** Text the user shared into the app, or null when nothing is waiting. */
export async function peekShare(): Promise<string | null> {
  const peek = NativeModules.ShareInbox?.peek as undefined | (() => Promise<string | null>);
  if (!peek) return null;
  try {
    const text = await peek();
    return typeof text === 'string' && text.trim() ? text.trim() : null;
  } catch {
    return null;
  }
}
