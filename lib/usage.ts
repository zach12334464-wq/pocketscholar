import AsyncStorage from '@react-native-async-storage/async-storage';

export const CHAT_LIMIT_DISABLED = true;
export const DAILY_CHAT_LIMIT = CHAT_LIMIT_DISABLED ? 9999 : 50;
export const DAILY_QUIZ_LIMIT = 50;
export const DAILY_TOTAL_LIMIT = DAILY_CHAT_LIMIT + DAILY_QUIZ_LIMIT;
export const CHAT_AD_REWARD = 5;
export const QUIZ_AD_REWARD = 10;

const USAGE_STORAGE_KEY = 'daily_usage_v1';

export interface UsageState {
  date: string;
  chatUsed: number;
  quizUsed: number;
  chatBonus: number;
  quizBonus: number;
}

export interface UsageSnapshot extends UsageState {
  chatRemaining: number;
  quizRemaining: number;
  totalRemaining: number;
  chatLimit: number;
  quizLimit: number;
}

function getTodayKey() {
  return new Date().toISOString().slice(0, 10);
}

function createDefaultUsageState(date = getTodayKey()): UsageState {
  return {
    date,
    chatUsed: 0,
    quizUsed: 0,
    chatBonus: 0,
    quizBonus: 0,
  };
}

function clamp(value: number) {
  return Math.max(0, value);
}

function createSnapshot(state: UsageState): UsageSnapshot {
  const chatLimit = DAILY_CHAT_LIMIT + state.chatBonus;
  const quizLimit = DAILY_QUIZ_LIMIT + state.quizBonus;
  const chatRemaining = clamp(chatLimit - state.chatUsed);
  const quizRemaining = clamp(quizLimit - state.quizUsed);

  return {
    ...state,
    chatRemaining,
    quizRemaining,
    totalRemaining: chatRemaining + quizRemaining,
    chatLimit,
    quizLimit,
  };
}

async function getFreshUsageState() {
  try {
    const raw = await AsyncStorage.getItem(USAGE_STORAGE_KEY);
    if (!raw) {
      const fresh = createDefaultUsageState();
      await AsyncStorage.setItem(USAGE_STORAGE_KEY, JSON.stringify(fresh));
      return fresh;
    }

    const parsed = JSON.parse(raw) as Partial<UsageState>;
    const today = getTodayKey();
    if (parsed.date !== today) {
      const reset = createDefaultUsageState(today);
      await AsyncStorage.setItem(USAGE_STORAGE_KEY, JSON.stringify(reset));
      return reset;
    }

    const hydrated: UsageState = {
      date: today,
      chatUsed: parsed.chatUsed ?? 0,
      quizUsed: parsed.quizUsed ?? 0,
      chatBonus: parsed.chatBonus ?? 0,
      quizBonus: parsed.quizBonus ?? 0,
    };

    return hydrated;
  } catch {
    return createDefaultUsageState();
  }
}

async function updateUsageState(updater: (state: UsageState) => UsageState) {
  const current = await getFreshUsageState();
  const next = updater(current);
  await AsyncStorage.setItem(USAGE_STORAGE_KEY, JSON.stringify(next));
  return createSnapshot(next);
}

export async function getUsageSnapshot() {
  const state = await getFreshUsageState();
  return createSnapshot(state);
}

export async function consumeChatCredit() {
  if (CHAT_LIMIT_DISABLED) {
    return getUsageSnapshot();
  }

  return updateUsageState((state) => ({
    ...state,
    chatUsed: state.chatUsed + 1,
  }));
}

export async function rewardChatCredits(amount = CHAT_AD_REWARD) {
  if (CHAT_LIMIT_DISABLED) {
    return getUsageSnapshot();
  }

  return updateUsageState((state) => ({
    ...state,
    chatBonus: state.chatBonus + amount,
  }));
}

export async function canUseChatOnline() {
  if (CHAT_LIMIT_DISABLED) {
    return true;
  }

  const snapshot = await getUsageSnapshot();
  return snapshot.chatRemaining > 0;
}

export async function consumeQuizCredits(amount: number) {
  return updateUsageState((state) => ({
    ...state,
    quizUsed: state.quizUsed + amount,
  }));
}

export async function rewardQuizCredits(amount = QUIZ_AD_REWARD) {
  return updateUsageState((state) => ({
    ...state,
    quizBonus: state.quizBonus + amount,
  }));
}

export async function canGenerateQuizQuestions(amount: number) {
  const snapshot = await getUsageSnapshot();
  return snapshot.quizRemaining >= amount;
}

export async function clearUsageState() {
  await AsyncStorage.removeItem(USAGE_STORAGE_KEY);
}
