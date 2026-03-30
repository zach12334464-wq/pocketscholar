import AsyncStorage from '@react-native-async-storage/async-storage';

export type OnlineAiPlan = 'free' | 'premium';
export type OnlineAiProvider = 'groq' | 'gemini';

const PLAN_STORAGE_KEY = 'online_ai_plan';
const PROVIDER_STORAGE_KEY = 'online_ai_provider';

export async function getOnlineAiPlan(): Promise<OnlineAiPlan> {
  const stored = (await AsyncStorage.getItem(PLAN_STORAGE_KEY))?.trim();
  return stored === 'premium' ? 'premium' : 'free';
}

export async function setOnlineAiPlan(value: OnlineAiPlan) {
  await AsyncStorage.setItem(PLAN_STORAGE_KEY, value);
  return value;
}

export async function getPreferredOnlineAiProvider(): Promise<OnlineAiProvider> {
  const stored = (await AsyncStorage.getItem(PROVIDER_STORAGE_KEY))?.trim();
  return stored === 'gemini' ? 'gemini' : 'groq';
}

export async function setPreferredOnlineAiProvider(value: OnlineAiProvider) {
  await AsyncStorage.setItem(PROVIDER_STORAGE_KEY, value);
  return value;
}

export async function getEffectiveOnlineAiProvider(): Promise<OnlineAiProvider> {
  const plan = await getOnlineAiPlan();
  if (plan === 'free') {
    return 'groq';
  }

  return getPreferredOnlineAiProvider();
}

export async function shouldUseOnlineChatLimiter() {
  const plan = await getOnlineAiPlan();
  return plan === 'free';
}
