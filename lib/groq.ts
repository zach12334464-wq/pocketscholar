import AsyncStorage from '@react-native-async-storage/async-storage';
import { getSecureApiKey, setSecureApiKey } from './secureKeyStorage';

const GROQ_KEY_SECURE = 'pocketscholar_groq_api_key';
const GROQ_KEY_STORAGE = 'groq_api_key';
const GROQ_MODEL_STORAGE = 'groq_model';
const DEFAULT_GROQ_MODEL = 'llama-3.3-70b-versatile';

function readEnvValue(name: string): string {
  if (name === 'EXPO_PUBLIC_GROQ_API_KEY') return (process.env.EXPO_PUBLIC_GROQ_API_KEY ?? '').trim();
  if (name === 'EXPO_PUBLIC_GROQ_MODEL') return (process.env.EXPO_PUBLIC_GROQ_MODEL ?? '').trim();
  return '';
}

export async function getGroqApiKey() {
  const stored = await getSecureApiKey(GROQ_KEY_SECURE, GROQ_KEY_STORAGE);
  if (stored) return stored;
  return readEnvValue('EXPO_PUBLIC_GROQ_API_KEY');
}

export async function setGroqApiKey(value: string) {
  return setSecureApiKey(GROQ_KEY_SECURE, GROQ_KEY_STORAGE, value);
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
