import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

/** Persist API keys in SecureStore on native; AsyncStorage on web (SecureStore unsupported). Migrates legacy AsyncStorage keys once. */
export async function getSecureApiKey(secureKey: string, legacyAsyncKey: string): Promise<string> {
  if (Platform.OS === 'web') {
    return (await AsyncStorage.getItem(legacyAsyncKey))?.trim() || '';
  }

  const fromSecure = (await SecureStore.getItemAsync(secureKey))?.trim() || '';
  if (fromSecure) return fromSecure;

  const legacy = (await AsyncStorage.getItem(legacyAsyncKey))?.trim() || '';
  if (legacy) {
    await SecureStore.setItemAsync(secureKey, legacy);
    await AsyncStorage.removeItem(legacyAsyncKey);
    return legacy;
  }

  return '';
}

export async function setSecureApiKey(secureKey: string, legacyAsyncKey: string, value: string): Promise<string> {
  const trimmed = value.trim();
  if (!trimmed) {
    if (Platform.OS === 'web') {
      await AsyncStorage.removeItem(legacyAsyncKey);
    } else {
      try {
        await SecureStore.deleteItemAsync(secureKey);
      } catch {
        /* non-fatal if missing */
      }
      await AsyncStorage.removeItem(legacyAsyncKey);
    }
    return '';
  }

  if (Platform.OS === 'web') {
    await AsyncStorage.setItem(legacyAsyncKey, trimmed);
  } else {
    await SecureStore.setItemAsync(secureKey, trimmed);
    await AsyncStorage.removeItem(legacyAsyncKey);
  }
  return trimmed;
}
