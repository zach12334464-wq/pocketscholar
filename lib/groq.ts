import AsyncStorage from '@react-native-async-storage/async-storage';

const GROQ_KEY_STORAGE = 'groq_api_key';
const GROQ_MODEL_STORAGE = 'groq_model';
const DEFAULT_GROQ_MODEL = 'llama-3.3-70b-versatile';

function readEnvValue(name: string) {
  const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env;
  return env?.[name]?.trim() || '';
}

export async function getGroqApiKey() {
  const stored = (await AsyncStorage.getItem(GROQ_KEY_STORAGE))?.trim() || '';
  if (stored) return stored;
  return readEnvValue('EXPO_PUBLIC_GROQ_API_KEY');
}

export async function setGroqApiKey(value: string) {
  const trimmed = value.trim();
  if (!trimmed) {
    await AsyncStorage.removeItem(GROQ_KEY_STORAGE);
    return '';
  }

  await AsyncStorage.setItem(GROQ_KEY_STORAGE, trimmed);
  return trimmed;
}

export async function getGroqModel() {
  const stored = (await AsyncStorage.getItem(GROQ_MODEL_STORAGE))?.trim() || '';
  if (stored) return stored;
  return readEnvValue('EXPO_PUBLIC_GROQ_MODEL') || DEFAULT_GROQ_MODEL;
}

export async function setGroqModel(value: string) {
  const trimmed = value.trim();
  if (!trimmed) {
    await AsyncStorage.removeItem(GROQ_MODEL_STORAGE);
    return DEFAULT_GROQ_MODEL;
  }

  await AsyncStorage.setItem(GROQ_MODEL_STORAGE, trimmed);
  return trimmed;
}
