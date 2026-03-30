import AsyncStorage from '@react-native-async-storage/async-storage';

export type AppConnectivityMode = 'online' | 'offline';

const APP_MODE_KEY = 'app_connectivity_mode';

export async function getAppConnectivityMode(): Promise<AppConnectivityMode> {
  const raw = await AsyncStorage.getItem(APP_MODE_KEY);
  return raw === 'offline' ? 'offline' : 'online';
}

export async function setAppConnectivityMode(mode: AppConnectivityMode) {
  await AsyncStorage.setItem(APP_MODE_KEY, mode);
  return mode;
}
