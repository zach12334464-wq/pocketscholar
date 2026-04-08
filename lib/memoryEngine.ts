import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from './supabase';

const MEMORY_STORAGE_KEY = 'mastery_memory';
const MAX_RECENT_TOPICS = 8;

type StudyMode = 'ask' | 'notebook' | 'quiz';

type TopicMemory = {
  topic: string;
  subject: string;
  askedCount: number;
  successCount: number;
  lastSeenAt: string;
  modes: StudyMode[];
};

export type MemoryProfile = {
  recentTopics: string[];
  recentSubjects: string[];
  strongTopics: string[];
  reviewTopics: string[];
  topics: TopicMemory[];
  updatedAt: string;
};

function createEmptyProfile(): MemoryProfile {
  return {
    recentTopics: [],
    recentSubjects: [],
    strongTopics: [],
    reviewTopics: [],
    topics: [],
    updatedAt: new Date().toISOString(),
  };
}

function normalizeText(value: string) {
  return value.trim();
}

function uniqueStrings(values: string[]) {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}

export async function getMemoryProfile(): Promise<MemoryProfile> {
  const raw = await AsyncStorage.getItem(await getScopedMemoryProfileKey());
  if (!raw) {
    return createEmptyProfile();
  }

  try {
    const parsed = JSON.parse(raw) as Partial<MemoryProfile>;
    return {
      recentTopics: Array.isArray(parsed.recentTopics) ? parsed.recentTopics.map((item) => String(item).trim()).filter(Boolean) : [],
      recentSubjects: Array.isArray(parsed.recentSubjects) ? parsed.recentSubjects.map((item) => String(item).trim()).filter(Boolean) : [],
      strongTopics: Array.isArray(parsed.strongTopics) ? parsed.strongTopics.map((item) => String(item).trim()).filter(Boolean) : [],
      reviewTopics: Array.isArray(parsed.reviewTopics) ? parsed.reviewTopics.map((item) => String(item).trim()).filter(Boolean) : [],
      topics: Array.isArray(parsed.topics)
        ? parsed.topics
            .map((topic) => ({
              topic: String(topic?.topic ?? '').trim(),
              subject: String(topic?.subject ?? '').trim(),
              askedCount: Number(topic?.askedCount ?? 0) || 0,
              successCount: Number(topic?.successCount ?? 0) || 0,
              lastSeenAt: String(topic?.lastSeenAt ?? '').trim() || new Date().toISOString(),
              modes: Array.isArray(topic?.modes) ? topic.modes.filter((mode): mode is StudyMode => mode === 'ask' || mode === 'notebook' || mode === 'quiz') : [],
            }))
            .filter((topic) => topic.topic)
        : [],
      updatedAt: String(parsed.updatedAt ?? '').trim() || new Date().toISOString(),
    };
  } catch {
    return createEmptyProfile();
  }
}

async function saveMemoryProfile(profile: MemoryProfile) {
  await AsyncStorage.setItem(await getScopedMemoryProfileKey(), JSON.stringify(profile));
}

async function getScopedMemoryProfileKey() {
  const { data } = await supabase.auth.getSession();
  const userId = data.session?.user?.id?.trim();
  return userId ? `${MEMORY_STORAGE_KEY}:${userId}` : MEMORY_STORAGE_KEY;
}

export async function recordStudyActivity(input: {
  topic: string;
  subject?: string;
  mode: StudyMode;
  success?: boolean;
}) {
  const topic = normalizeText(input.topic);
  if (!topic) {
    return;
  }

  const subject = normalizeText(input.subject || '');
  const profile = await getMemoryProfile();
  const existing = profile.topics.find((item) => item.topic.toLowerCase() === topic.toLowerCase());
  const nowIso = new Date().toISOString();

  if (existing) {
    existing.subject = subject || existing.subject;
    existing.askedCount += 1;
    if (input.success) {
      existing.successCount += 1;
    }
    existing.lastSeenAt = nowIso;
    existing.modes = uniqueStrings([...existing.modes, input.mode]) as StudyMode[];
  } else {
    profile.topics.unshift({
      topic,
      subject,
      askedCount: 1,
      successCount: input.success ? 1 : 0,
      lastSeenAt: nowIso,
      modes: [input.mode],
    });
  }

  profile.topics.sort((left, right) => new Date(right.lastSeenAt).getTime() - new Date(left.lastSeenAt).getTime());
  profile.topics = profile.topics.slice(0, 30);
  profile.recentTopics = uniqueStrings([topic, ...profile.recentTopics]).slice(0, MAX_RECENT_TOPICS);
  if (subject) {
    profile.recentSubjects = uniqueStrings([subject, ...profile.recentSubjects]).slice(0, MAX_RECENT_TOPICS);
  }
  profile.strongTopics = profile.topics
    .filter((item) => item.askedCount >= 2 && item.successCount / Math.max(item.askedCount, 1) >= 0.7)
    .map((item) => item.topic)
    .slice(0, 5);
  profile.reviewTopics = profile.topics
    .filter((item) => item.askedCount >= 2 && item.successCount / Math.max(item.askedCount, 1) < 0.5)
    .map((item) => item.topic)
    .slice(0, 5);
  profile.updatedAt = nowIso;
  await saveMemoryProfile(profile);
  return profile;
}

export async function buildMemoryContextText() {
  const profile = await getMemoryProfile();
  const parts: string[] = [];

  if (profile.recentTopics.length > 0) {
    parts.push(`Recent topics: ${profile.recentTopics.join(', ')}`);
  }
  if (profile.strongTopics.length > 0) {
    parts.push(`Stronger topics: ${profile.strongTopics.join(', ')}`);
  }
  if (profile.reviewTopics.length > 0) {
    parts.push(`Needs review: ${profile.reviewTopics.join(', ')}`);
  }
  if (profile.recentSubjects.length > 0) {
    parts.push(`Recent subjects: ${profile.recentSubjects.join(', ')}`);
  }

  return parts.join('\n');
}
