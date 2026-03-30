import AsyncStorage from '@react-native-async-storage/async-storage';
import type { ParsedIntent } from './nlu';

export type OfflineAnswerStyle = 'simple' | 'direct' | 'detailed' | 'mini_lite';

export interface OfflineSubjectProfile {
  subject: string;
  timesAsked: number;
  confusedCount: number;
  frustratedCount: number;
  lowConfidenceCount: number;
  highConfidenceCount: number;
  preferredStyle: OfflineAnswerStyle;
  updatedAt: string;
}

type OfflineProfileStore = Record<string, OfflineSubjectProfile>;

const OFFLINE_PROFILE_KEY = 'offline_subject_profile_v1';

function normalize(value: string) {
  return value.trim().toLowerCase();
}

function defaultProfile(subject: string): OfflineSubjectProfile {
  return {
    subject,
    timesAsked: 0,
    confusedCount: 0,
    frustratedCount: 0,
    lowConfidenceCount: 0,
    highConfidenceCount: 0,
    preferredStyle: 'direct',
    updatedAt: new Date().toISOString(),
  };
}

function choosePreferredStyle(profile: OfflineSubjectProfile): OfflineAnswerStyle {
  if (profile.confusedCount + profile.frustratedCount >= 3) {
    return 'simple';
  }
  if (profile.highConfidenceCount >= 4 && profile.lowConfidenceCount <= 1) {
    return 'detailed';
  }
  if (profile.timesAsked >= 5) {
    return 'mini_lite';
  }
  return 'direct';
}

async function readStore() {
  const raw = await AsyncStorage.getItem(OFFLINE_PROFILE_KEY);
  if (!raw) return {} as OfflineProfileStore;

  try {
    return JSON.parse(raw) as OfflineProfileStore;
  } catch {
    return {} as OfflineProfileStore;
  }
}

async function writeStore(store: OfflineProfileStore) {
  await AsyncStorage.setItem(OFFLINE_PROFILE_KEY, JSON.stringify(store));
}

export async function getOfflineSubjectProfile(subject: string) {
  const store = await readStore();
  return store[normalize(subject)] ?? defaultProfile(subject);
}

export async function updateOfflineSubjectProfile(params: {
  subject: string;
  intent: ParsedIntent;
  confidenceScore: number;
}) {
  const key = normalize(params.subject);
  const store = await readStore();
  const current = store[key] ?? defaultProfile(params.subject);

  const next: OfflineSubjectProfile = {
    ...current,
    subject: params.subject,
    timesAsked: current.timesAsked + 1,
    confusedCount: current.confusedCount + (params.intent.sentiment === 'confused' ? 1 : 0),
    frustratedCount: current.frustratedCount + (params.intent.sentiment === 'frustrated' ? 1 : 0),
    lowConfidenceCount: current.lowConfidenceCount + (params.confidenceScore < 40 ? 1 : 0),
    highConfidenceCount: current.highConfidenceCount + (params.confidenceScore >= 70 ? 1 : 0),
    updatedAt: new Date().toISOString(),
    preferredStyle: current.preferredStyle,
  };

  next.preferredStyle = choosePreferredStyle(next);
  store[key] = next;
  await writeStore(store);
  return next;
}
