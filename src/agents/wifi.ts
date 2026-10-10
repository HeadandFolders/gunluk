import * as Network from 'expo-network';

/**
 * True on Wi-Fi, Ethernet, or a VPN (Android often reports the VPN as the
 * active network while the phone is on Wi-Fi). Cellular is left alone.
 */
export async function isUnmetered(): Promise<boolean> {
  try {
    const state = await Network.getNetworkStateAsync();
    if (state.isConnected !== true || !state.type) return false;
    return (
      state.type === Network.NetworkStateType.WIFI ||
      state.type === Network.NetworkStateType.ETHERNET ||
      state.type === Network.NetworkStateType.VPN
    );
  } catch {
    return false;
  }
}

/** Any connection, including cellular. Lesson text is prepared on Wi-Fi; corrections may use this. */
export async function isOnline(): Promise<boolean> {
  try {
    const state = await Network.getNetworkStateAsync();
    return state.isConnected === true && state.isInternetReachable !== false;
  } catch {
    return false;
  }
}
