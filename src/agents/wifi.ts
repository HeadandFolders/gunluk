import * as Network from 'expo-network';

/**
 * True on Wi-Fi, Ethernet, or a VPN (Android often reports the VPN as the
 * active network while the phone is on Wi-Fi). Cellular is left alone.
 */
export async function isUnmetered(): Promise<boolean> {
  try {
    const state = await Network.getNetworkStateAsync();
    return unmeteredLink(state);
  } catch {
    return false;
  }
}

function unmeteredLink(state: Network.NetworkState): boolean {
  if (state.isConnected !== true || !state.type) return false;
  return (
    state.type === Network.NetworkStateType.WIFI ||
    state.type === Network.NetworkStateType.ETHERNET ||
    state.type === Network.NetworkStateType.VPN
  );
}

/** Reports the current unmetered link, then each change. */
export function subscribeUnmetered(onChange: (up: boolean) => void): () => void {
  const consider = (state: Network.NetworkState) => onChange(unmeteredLink(state));
  const sub = Network.addNetworkStateListener(consider);
  void Network.getNetworkStateAsync().then(consider).catch(() => onChange(false));
  return () => sub.remove();
}

/** Wi-Fi is up and the system has not declared the internet unreachable. */
function wifiReady(state: Network.NetworkState): boolean {
  return unmeteredLink(state) && state.isInternetReachable !== false;
}

/**
 * Fires when Wi-Fi becomes usable.
 * Android often reports the radio a moment before the internet is confirmed,
 * so that gap is checked again instead of being dropped.
 */
export function subscribeWifi(onUp: () => void): () => void {
  let wasUp = false;
  let seen = false;
  let attempts = 0;
  let recheck: ReturnType<typeof setTimeout> | undefined;

  const consider = (state: Network.NetworkState) => {
    const up = wifiReady(state);
    if (seen && up && !wasUp) onUp();
    wasUp = up;
    if (recheck) clearTimeout(recheck);
    recheck = undefined;
    if (up || !unmeteredLink(state)) {
      attempts = 0;
      return;
    }
    if (attempts >= 8) return;
    attempts += 1;
    recheck = setTimeout(() => {
      void Network.getNetworkStateAsync().then(consider).catch(() => undefined);
    }, 1500);
  };

  const sub = Network.addNetworkStateListener((state) => {
    seen = true;
    consider(state);
  });

  void Network.getNetworkStateAsync()
    .then((state) => {
      wasUp = wifiReady(state);
      seen = true;
    })
    .catch(() => {
      seen = true;
    });

  return () => {
    if (recheck) clearTimeout(recheck);
    sub.remove();
  };
}

/** A real Wi-Fi link. Cellular, Ethernet, and VPN do not count. */
export async function isWifi(): Promise<boolean> {
  const state = await readNetworkState();
  if (!state) return false;
  return state.isConnected === true && state.type === Network.NetworkStateType.WIFI;
}

/** Any connection, including cellular. Lesson text is prepared on Wi-Fi; corrections may use this. */
export async function isOnline(): Promise<boolean> {
  const state = await readNetworkState();
  if (!state) return false;
  return state.isConnected === true && state.isInternetReachable !== false;
}

/** A stuck radio report must not leave Gönder sitting on Gönderiliyor. */
async function readNetworkState(): Promise<Network.NetworkState | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      Network.getNetworkStateAsync(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('network-state-timeout')), 2500);
      }),
    ]);
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}
