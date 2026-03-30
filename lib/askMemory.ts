import AsyncStorage from '@react-native-async-storage/async-storage';
import { SUBJECT_PACK_DEFINITIONS } from './subjectPacks';
import type { ThreadState } from './threadStateEngine';

export interface AskConversationMemory {
  id: string;
  question: string;
  answer: string;
  relatedTopics: string[];
  primaryTopic?: string;
  subject?: string;
  threadId?: string;
  createdAt: string;
}

export interface AskThreadMemorySnapshot {
  threadId: string;
  currentTopic: string;
  currentSubject: string;
  topicTrail: string[];
  lastQuestion: string;
  rollingSummary: string;
  threadState?: ThreadState;
  updatedAt: string;
}

export interface AskGapRecord {
  id: string;
  question: string;
  normalizedTopic: string;
  attempts: number;
  suggestedPackId?: string;
  suggestedPackLabel?: string;
  updatedAt: string;
}

type TopicConfidenceMap = Record<string, number>;

const CONVERSATION_MEMORY_KEY = 'ask_conversation_memory_v1';
const TOPIC_CONFIDENCE_KEY = 'ask_topic_confidence_v1';
const GAP_RECORDS_KEY = 'ask_gap_records_v1';
const THREAD_MEMORY_KEY = 'ask_thread_memory_v1';

function createId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function normalizeText(value: string) {
  return value.trim().toLowerCase();
}

function splitKeywords(query: string) {
  return normalizeText(query)
    .split(/[^a-z0-9]+/i)
    .map((keyword) => keyword.trim())
    .filter((keyword) => keyword.length > 2);
}

function inferTopicLabel(question: string) {
  const keywords = splitKeywords(question);
  if (keywords.length === 0) {
    return 'general topic';
  }

  return keywords.slice(0, 3).join(' ');
}

function inferSubjectLabel(question: string, relatedTopics: string[]) {
  const haystack = normalizeText(`${question} ${relatedTopics.join(' ')}`);
  const matchedPack = SUBJECT_PACK_DEFINITIONS.find((pack) =>
    [pack.label, ...pack.topics]
      .join(' ')
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .some((keyword) => keyword.length > 2 && haystack.includes(keyword))
  );

  return matchedPack?.label;
}

function findSuggestedPack(question: string) {
  const normalized = normalizeText(question);

  return (
    SUBJECT_PACK_DEFINITIONS.find((pack) =>
      [pack.label, ...pack.topics]
        .join(' ')
        .toLowerCase()
        .includes(normalized)
    ) ??
    SUBJECT_PACK_DEFINITIONS.find((pack) =>
      splitKeywords(question).some((keyword) =>
        [pack.label, ...pack.topics]
          .join(' ')
          .toLowerCase()
          .includes(keyword)
      )
    ) ??
    null
  );
}

async function readJson<T>(key: string, fallback: T): Promise<T> {
  const raw = await AsyncStorage.getItem(key);
  if (!raw) {
    return fallback;
  }

  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

async function writeJson(key: string, value: unknown) {
  await AsyncStorage.setItem(key, JSON.stringify(value));
}

function scoreMemory(memory: AskConversationMemory, question: string) {
  const normalized = normalizeText(question);
  const keywords = splitKeywords(question);
  const haystack = [memory.question, memory.answer, memory.relatedTopics.join(' ')].join(' ').toLowerCase();

  let score = 0;
  if (memory.question.toLowerCase().includes(normalized)) score += 12;
  if (memory.answer.toLowerCase().includes(normalized)) score += 6;

  for (const keyword of keywords) {
    if (haystack.includes(keyword)) score += 2;
  }

  return score;
}

export async function saveConversationMemory(question: string, answer: string, relatedTopics: string[], options?: { threadId?: string }) {
  const memories = await readJson<AskConversationMemory[]>(CONVERSATION_MEMORY_KEY, []);
  const nextEntry: AskConversationMemory = {
    id: createId(),
    question,
    answer,
    relatedTopics,
    primaryTopic: relatedTopics[0] || inferTopicLabel(question),
    subject: inferSubjectLabel(question, relatedTopics),
    threadId: options?.threadId,
    createdAt: new Date().toISOString(),
  };

  const updated = [nextEntry, ...memories].slice(0, 120);
  await writeJson(CONVERSATION_MEMORY_KEY, updated);
  return nextEntry;
}

export async function searchConversationMemory(question: string, options?: { threadId?: string; recentTopics?: string[] }) {
  const memories = await readJson<AskConversationMemory[]>(CONVERSATION_MEMORY_KEY, []);
  const ranked = memories
    .map((memory, index) => {
      let score = scoreMemory(memory, question) + Math.max(0, 5 - Math.floor(index / 5));

      if (options?.threadId && memory.threadId === options.threadId) {
        score += 10;
      }

      if (options?.recentTopics?.some((topic) =>
        memory.relatedTopics.some((relatedTopic) => normalizeText(relatedTopic) === normalizeText(topic))
      )) {
        score += 6;
      }

      return { memory, score };
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score);

  return ranked[0] ?? null;
}

export async function saveThreadMemorySnapshot(snapshot: AskThreadMemorySnapshot) {
  const snapshots = await readJson<Record<string, AskThreadMemorySnapshot>>(THREAD_MEMORY_KEY, {});
  snapshots[snapshot.threadId] = snapshot;
  await writeJson(THREAD_MEMORY_KEY, snapshots);
  return snapshot;
}

export async function getThreadMemorySnapshot(threadId: string) {
  const snapshots = await readJson<Record<string, AskThreadMemorySnapshot>>(THREAD_MEMORY_KEY, {});
  return snapshots[threadId] ?? null;
}

export async function clearThreadMemorySnapshot(threadId: string) {
  const snapshots = await readJson<Record<string, AskThreadMemorySnapshot>>(THREAD_MEMORY_KEY, {});
  delete snapshots[threadId];
  await writeJson(THREAD_MEMORY_KEY, snapshots);
}

export async function getTopicConfidence(topics: string[]) {
  const confidence = await readJson<TopicConfidenceMap>(TOPIC_CONFIDENCE_KEY, {});
  return topics.reduce<Record<string, number>>((result, topic) => {
    result[topic] = confidence[topic] ?? 0;
    return result;
  }, {});
}

export async function increaseTopicConfidence(topics: string[]) {
  const uniqueTopics = Array.from(new Set(topics.filter(Boolean)));
  const confidence = await readJson<TopicConfidenceMap>(TOPIC_CONFIDENCE_KEY, {});

  for (const topic of uniqueTopics) {
    confidence[topic] = (confidence[topic] ?? 0) + 1;
  }

  await writeJson(TOPIC_CONFIDENCE_KEY, confidence);
  return confidence;
}

export async function recordKnowledgeGap(question: string) {
  const gapRecords = await readJson<AskGapRecord[]>(GAP_RECORDS_KEY, []);
  const topicLabel = inferTopicLabel(question);
  const suggestedPack = findSuggestedPack(question);

  const existing = gapRecords.find((record) => record.normalizedTopic === topicLabel);
  if (existing) {
    const updatedRecords = gapRecords.map((record) =>
      record.id === existing.id
        ? {
            ...record,
            attempts: record.attempts + 1,
            updatedAt: new Date().toISOString(),
            suggestedPackId: record.suggestedPackId ?? suggestedPack?.id,
            suggestedPackLabel: record.suggestedPackLabel ?? suggestedPack?.label,
          }
        : record
    );
    await writeJson(GAP_RECORDS_KEY, updatedRecords);
    return updatedRecords.find((record) => record.id === existing.id) ?? null;
  }

  const nextRecord: AskGapRecord = {
    id: createId(),
    question,
    normalizedTopic: topicLabel,
    attempts: 1,
    suggestedPackId: suggestedPack?.id,
    suggestedPackLabel: suggestedPack?.label,
    updatedAt: new Date().toISOString(),
  };

  const updated = [nextRecord, ...gapRecords].slice(0, 80);
  await writeJson(GAP_RECORDS_KEY, updated);
  return nextRecord;
}
