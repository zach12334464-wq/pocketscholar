import AsyncStorage from '@react-native-async-storage/async-storage';

const GEMINI_KEY_STORAGE = 'gemini_api_key';
const GEMINI_MODEL_STORAGE = 'gemini_model';
const DEFAULT_GEMINI_MODEL = 'gemini-1.5-flash';

function readEnvValue(name: string) {
  const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env;
  return env?.[name]?.trim() || '';
}

export async function getGeminiApiKey() {
  const stored = (await AsyncStorage.getItem(GEMINI_KEY_STORAGE))?.trim() || '';
  if (stored) return stored;
  return readEnvValue('EXPO_PUBLIC_GEMINI_API_KEY');
}

export async function setGeminiApiKey(value: string) {
  const trimmed = value.trim();
  if (!trimmed) {
    await AsyncStorage.removeItem(GEMINI_KEY_STORAGE);
    return '';
  }

  await AsyncStorage.setItem(GEMINI_KEY_STORAGE, trimmed);
  return trimmed;
}

export async function getGeminiModel() {
  const stored = (await AsyncStorage.getItem(GEMINI_MODEL_STORAGE))?.trim() || '';
  if (stored) return stored;
  return readEnvValue('EXPO_PUBLIC_GEMINI_MODEL') || DEFAULT_GEMINI_MODEL;
}

export async function setGeminiModel(value: string) {
  const trimmed = value.trim();
  if (!trimmed) {
    await AsyncStorage.removeItem(GEMINI_MODEL_STORAGE);
    return DEFAULT_GEMINI_MODEL;
  }

  await AsyncStorage.setItem(GEMINI_MODEL_STORAGE, trimmed);
  return trimmed;
}
