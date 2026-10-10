import { NativeModules, Platform } from 'react-native';

type KeepAlive = {
  start: () => Promise<void>;
  stop: () => Promise<void>;
};

const native: KeepAlive | undefined = NativeModules.ScourKeepAlive;

/** Holds the process open so a feed fetch survives leaving the app. */
export async function startScourKeepAlive(): Promise<void> {
  if (Platform.OS !== 'android' || !native) return;
  await native.start();
}

export async function stopScourKeepAlive(): Promise<void> {
  if (Platform.OS !== 'android' || !native) return;
  await native.stop().catch(() => undefined);
}
