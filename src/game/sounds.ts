import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import * as Haptics from 'expo-haptics';
import { Platform } from 'react-native';

const CLICKS = [
  require('../../assets/sounds/click1.wav'),
  require('../../assets/sounds/click2.wav'),
  require('../../assets/sounds/click3.wav'),
] as const;

const SUCCESS = require('../../assets/sounds/success.wav');

let ready = false;
let soundEnabled = true;
let clickPlayers: AudioPlayer[] = [];
let clickIndex = 0;
let successPlayer: AudioPlayer | null = null;

export function setGameSoundEnabled(on: boolean): void {
  soundEnabled = on;
}

export async function prepareGameAudio(): Promise<void> {
  if (ready) return;
  try {
    await setAudioModeAsync({
      playsInSilentMode: true,
      interruptionMode: 'mixWithOthers',
      shouldPlayInBackground: false,
    });
  } catch {
    // Still try to create players.
  }

  try {
    clickPlayers = CLICKS.map((src) => createAudioPlayer(src));
    successPlayer = createAudioPlayer(SUCCESS);
    ready = true;
  } catch {
    clickPlayers = [];
    successPlayer = null;
  }
}

function replay(player: AudioPlayer | null | undefined): void {
  if (!player || !soundEnabled) return;
  try {
    player.seekTo(0);
    player.play();
  } catch {
    // Ignore — low-end devices may drop a click under load.
  }
}

/** Mechanical key click + light haptic tick. */
export function playKeyFeedback(): void {
  if (soundEnabled && clickPlayers.length) {
    const player = clickPlayers[clickIndex % clickPlayers.length];
    clickIndex = (clickIndex + 1) % clickPlayers.length;
    replay(player);
  }
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
  if (Platform.OS === 'android') {
    void Haptics.performAndroidHapticsAsync(Haptics.AndroidHaptics.Keyboard_Tap).catch(
      () => undefined,
    );
  }
}

export function playSuccessFeedback(): void {
  replay(successPlayer);
  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
}

export function playErrorFeedback(): void {
  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => undefined);
}
