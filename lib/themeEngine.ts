import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';

export type ThemeMode = 'light' | 'dark';

export interface ColorPalette {
  // Backgrounds
  bgPrimary: string;
  bgSecondary: string;
  bgTertiary: string;
  
  // Text
  textPrimary: string;
  textSecondary: string;
  textTertiary: string;
  
  // Accents
  accentPrimary: string;    // #e94560 (pink/red)
  accentSecondary: string;  // #f97316 (orange)
  accentSuccess: string;    // green
  accentError: string;      // red
  
  // Borders & UI
  borderDefault: string;
  borderLight: string;
  borderDark: string;
  borderSecondary: string;
  
  // Card/Container
  cardBg: string;
  cardBgAlt: string;
  cardBorder: string;
  
  // Specific UI elements
  inputBg: string;
  inputBorder: string;
  buttonBg: string;
  buttonBgAlt: string;
  buttonText: string;
  
  // Status colors
  statusSuccess: string;
  statusSuccessText: string;
  statusSuccessBg: string;
  statusSuccessBorder: string;
  statusWarning: string;
  statusWarningText: string;
  statusWarningBg: string;
  statusWarningBorder: string;
  statusError: string;
  statusInfo: string;
  statusErrorText: string;
  statusErrorBg: string;
  statusErrorBorder: string;
}

const THEME_STORAGE_KEY = 'app_theme_mode';

const DARK_MODE: ColorPalette = {
  // Backgrounds
  bgPrimary: '#0d0d1a',
  bgSecondary: '#16213e',
  bgTertiary: '#1e1e3a',
  
  // Text
  textPrimary: '#ffffff',
  textSecondary: '#d1d5db',
  textTertiary: '#94a3b8',
  
  // Accents
  accentPrimary: '#e94560',
  accentSecondary: '#f97316',
  accentSuccess: '#1d5c41',
  accentError: '#dc2626',
  
  // Borders & UI
  borderDefault: '#223156',
  borderLight: '#1e1e3a',
  borderDark: '#28406a',
  borderSecondary: '#223156',
  
  // Card/Container
  cardBg: '#11162a',
  cardBgAlt: '#16213e',
  cardBorder: '#223156',
  
  // Specific UI elements
  inputBg: '#16213e',
  inputBorder: '#1e1e3a',
  buttonBg: '#e94560',
  buttonBgAlt: '#f97316',
  buttonText: '#ffffff',
  
  // Status colors
  statusSuccess: '#10b981',
  statusSuccessText: '#d1fae5',
  statusSuccessBg: '#0f766e',
  statusSuccessBorder: '#134d36',
  statusWarning: '#f59e0b',
  statusWarningText: '#f59e0b',
  statusWarningBg: '#fef3c7',
  statusWarningBorder: '#78350f',
  statusError: '#ef4444',
  statusInfo: '#3b82f6',
  statusErrorText: '#fecdd3',
  statusErrorBg: '#2b1020',
  statusErrorBorder: '#4c1d2f',
};

const LIGHT_MODE: ColorPalette = {
  // Backgrounds
  bgPrimary: '#ffffff',
  bgSecondary: '#f3f4f6',
  bgTertiary: '#e5e7eb',
  
  // Text
  textPrimary: '#1f2937',
  textSecondary: '#374151',
  textTertiary: '#6b7280',
  
  // Accents
  accentPrimary: '#e94560',
  accentSecondary: '#f97316',
  accentSuccess: '#059669',
  accentError: '#dc2626',
  
  // Borders & UI
  borderDefault: '#d1d5db',
  borderLight: '#e5e7eb',
  borderDark: '#9ca3af',
  borderSecondary: '#d1d5db',
  
  // Card/Container
  cardBg: '#f9fafb',
  cardBgAlt: '#f3f4f6',
  cardBorder: '#e5e7eb',
  
  // Specific UI elements
  inputBg: '#f3f4f6',
  inputBorder: '#d1d5db',
  buttonBg: '#e94560',
  buttonBgAlt: '#f97316',
  buttonText: '#ffffff',
  
  // Status colors
  statusSuccess: '#10b981',
  statusSuccessText: '#064e3b',
  statusSuccessBg: '#d1fae5',
  statusSuccessBorder: '#10b981',
  statusWarning: '#f59e0b',
  statusWarningText: '#92400e',
  statusWarningBg: '#fef3c7',
  statusWarningBorder: '#f59e0b',
  statusError: '#ef4444',
  statusInfo: '#3b82f6',
  statusErrorText: '#b91c1c',
  statusErrorBg: '#fef2f2',
  statusErrorBorder: '#fecaca',
};

async function getSavedThemeMode(): Promise<ThemeMode> {
  try {
    const saved = await AsyncStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'light' || saved === 'dark') {
      return saved;
    }
  } catch {
    // Fallback to dark
  }
  return 'dark';
}

async function saveThemeMode(mode: ThemeMode): Promise<void> {
  try {
    await AsyncStorage.setItem(THEME_STORAGE_KEY, mode);
  } catch {
    // Silent fail
  }
}

export async function getThemeMode(): Promise<ThemeMode> {
  return getSavedThemeMode();
}

export async function setThemeMode(mode: ThemeMode): Promise<void> {
  await saveThemeMode(mode);
}

export function getColorPalette(mode: ThemeMode): ColorPalette {
  return mode === 'light' ? LIGHT_MODE : DARK_MODE;
}

export function toggleTheme(current: ThemeMode): ThemeMode {
  return current === 'light' ? 'dark' : 'light';
}

/**
 * Hook to use theme throughout the app.
 * Returns current theme mode and color palette.
 */
export function useAppTheme() {
  const [themeMode, setThemeModeState] = useState<ThemeMode>('dark');
  const [isLoaded, setIsLoaded] = useState(false);

  useEffect(() => {
    getSavedThemeMode().then((mode) => {
      setThemeModeState(mode);
      setIsLoaded(true);
    });
  }, []);

  const setTheme = async (mode: ThemeMode) => {
    await saveThemeMode(mode);
    setThemeModeState(mode);
  };

  const colors = getColorPalette(themeMode);

  return {
    mode: themeMode,
    colors,
    setTheme,
    isLoaded,
  };
}
