import AsyncStorage from '@react-native-async-storage/async-storage';
import { getSecureApiKey, setSecureApiKey } from './secureKeyStorage';

const GEMINI_KEY_SECURE = 'pocketscholar_gemini_api_key';
const GEMINI_KEY_STORAGE = 'gemini_api_key';
const GEMINI_MODEL_STORAGE = 'gemini_model';
const DEFAULT_GEMINI_MODEL = 'gemini-1.5-flash';

function readEnvValue(name: string): string {
  if (name === 'EXPO_PUBLIC_GEMINI_API_KEY') return (process.env.EXPO_PUBLIC_GEMINI_API_KEY ?? '').trim();
  if (name === 'EXPO_PUBLIC_GEMINI_MODEL') return (process.env.EXPO_PUBLIC_GEMINI_MODEL ?? '').trim();
  return '';
}

export async function getGeminiApiKey() {
  const stored = await getSecureApiKey(GEMINI_KEY_SECURE, GEMINI_KEY_STORAGE);
  if (stored) return stored;
  return readEnvValue('EXPO_PUBLIC_GEMINI_API_KEY');
}

export async function setGeminiApiKey(value: string) {
  return setSecureApiKey(GEMINI_KEY_SECURE, GEMINI_KEY_STORAGE, value);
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
