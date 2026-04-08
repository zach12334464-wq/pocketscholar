import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';
import * as Linking from 'expo-linking';
import { Platform } from 'react-native';
import 'react-native-url-polyfill/auto';

const APP_SCHEME = 'noteai';

/** Non-secret placeholders so `createClient` never throws at import; real auth requires env vars below. */
const PLACEHOLDER_SUPABASE_URL = 'https://configure-project.supabase.co';
const PLACEHOLDER_SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.e30.configure_EXPO_PUBLIC_SUPABASE';

const SUPABASE_URL_RAW = process.env.EXPO_PUBLIC_SUPABASE_URL?.trim() ?? '';
const SUPABASE_ANON_KEY_RAW = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY?.trim() ?? '';

const isSupabaseUrlValid = (() => {
  if (!SUPABASE_URL_RAW) return false;
  try {
    const parsedUrl = new URL(SUPABASE_URL_RAW);
    return parsedUrl.protocol === 'https:';
  } catch {
    return false;
  }
})();

const supabaseConfigured = isSupabaseUrlValid && Boolean(SUPABASE_ANON_KEY_RAW);

const clientUrl = supabaseConfigured ? SUPABASE_URL_RAW : PLACEHOLDER_SUPABASE_URL;
const clientKey = supabaseConfigured ? SUPABASE_ANON_KEY_RAW : PLACEHOLDER_SUPABASE_ANON_KEY;

export const supabaseConfig = {
  url: supabaseConfigured ? SUPABASE_URL_RAW : '',
  hasAnonKey: supabaseConfigured,
  isUrlValid: isSupabaseUrlValid,
};

export function getSupabaseRedirectUrl(path = 'auth') {
  const normalizedPath = path.replace(/^\/+/, '');
  if (Platform.OS === 'web') {
    return Linking.createURL(`/${normalizedPath}`);
  }
  return `${APP_SCHEME}://${normalizedPath}`;
}

export function getSupabaseCallbackUrl() {
  return `${APP_SCHEME}://auth/callback`;
}

export const supabase = createClient(clientUrl, clientKey, {
  auth: {
    storage: Platform.OS === 'web' ? undefined : AsyncStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
});
