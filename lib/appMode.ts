import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Network from 'expo-network';

export type AppConnectivityMode = 'online' | 'offline';

const APP_MODE_KEY = 'app_connectivity_mode';
const connectivityModeListeners = new Set<(mode: AppConnectivityMode) => void>();

export async function getAppConnectivityMode(): Promise<AppConnectivityMode> {
  const stored = (await AsyncStorage.getItem(APP_MODE_KEY))?.trim();
  const networkState = await Network.getNetworkStateAsync();

  if (networkState.isConnected === false) {
    return 'offline';
  }

  return stored === 'offline' ? 'offline' : 'online';
}

export async function setAppConnectivityMode(mode: AppConnectivityMode) {
  await AsyncStorage.setItem(APP_MODE_KEY, mode);
  for (const listener of connectivityModeListeners) {
    listener(mode);
  }
  return mode;
}

export function subscribeToAppConnectivityMode(listener: (mode: AppConnectivityMode) => void) {
  connectivityModeListeners.add(listener);
  return () => {
    connectivityModeListeners.delete(listener);
  };
}
