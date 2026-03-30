import AsyncStorage from '@react-native-async-storage/async-storage';

export const ONBOARDING_COMPLETE_KEY = 'onboarding_complete';

export async function getOnboardingComplete() {
  const value = await AsyncStorage.getItem(ONBOARDING_COMPLETE_KEY);
  return value === 'true';
}

export async function setOnboardingComplete(value: boolean) {
  if (value) {
    await AsyncStorage.setItem(ONBOARDING_COMPLETE_KEY, 'true');
    return;
  }

  await AsyncStorage.removeItem(ONBOARDING_COMPLETE_KEY);
}
