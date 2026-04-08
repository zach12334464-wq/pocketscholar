import AsyncStorage from '@react-native-async-storage/async-storage';
import type { StoredChatMessage } from './chatHistory';
import { supabase } from './supabase';

const CHAT_MEMORY_STORAGE_KEY = 'chat_memory_v1';
const MAX_USER_FACTS = 18;
const MAX_THREAD_FACTS = 18;
const MAX_CONTEXT_FACTS = 6;
const MAX_SOURCE_TEXT_LENGTH = 120;

type UserFactCategory = 'identity' | 'preference' | 'profile' | 'personality';

export interface UserMemoryFact {
  id: string;
  key: string;
  value: string;
  category: UserFactCategory;
  sourceText: string;
  createdAt: string;
  updatedAt: string;
}

interface ChatMemoryStore {
  userFacts: UserMemoryFact[];
  updatedAt: string;
}

interface ThreadMemoryFact {
  id: string;
  subject: string;
  verb: string;
  value: string;
  sourceText: string;
  createdAt: string;
}

function createId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function nowIso() {
  return new Date().toISOString();
}

function createEmptyStore(): ChatMemoryStore {
  return {
    userFacts: [],
    updatedAt: nowIso(),
  };
}

function cleanText(value: string, maxLength = 80) {
  const normalized = value.replace(/\s+/g, ' ').trim();
  return normalized.slice(0, maxLength).trim();
}

function cleanSourceText(value: string) {
  return cleanText(value, MAX_SOURCE_TEXT_LENGTH);
}

function toTitleCase(value: string) {
  return value
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function sentenceCase(value: string) {
  const trimmed = cleanText(value, 120);
  if (!trimmed) return '';
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

function uniqueStrings(values: string[]) {
  return [...new Set(values.map((value) => cleanText(value, 80)).filter(Boolean))];
}

async function getChatMemoryStore(): Promise<ChatMemoryStore> {
  const raw = await AsyncStorage.getItem(await getScopedChatMemoryKey());
  if (!raw) {
    return createEmptyStore();
  }

  try {
    const parsed = JSON.parse(raw) as Partial<ChatMemoryStore>;
    const userFacts = Array.isArray(parsed.userFacts)
      ? parsed.userFacts
          .map((fact) => ({
            id: typeof fact?.id === 'string' ? fact.id : createId(),
            key: cleanText(String(fact?.key ?? ''), 40).toLowerCase(),
            value: cleanText(String(fact?.value ?? ''), 80),
            category:
              fact?.category === 'identity' || fact?.category === 'preference' || fact?.category === 'profile' || fact?.category === 'personality'
                ? fact.category
                : 'profile',
            sourceText: cleanSourceText(String(fact?.sourceText ?? '')),
            createdAt: typeof fact?.createdAt === 'string' ? fact.createdAt : nowIso(),
            updatedAt: typeof fact?.updatedAt === 'string' ? fact.updatedAt : nowIso(),
          }))
          .filter((fact) => fact.key && fact.value)
      : [];

    return {
      userFacts,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : nowIso(),
    };
  } catch {
    return createEmptyStore();
  }
}

async function saveChatMemoryStore(store: ChatMemoryStore) {
  await AsyncStorage.setItem(
    await getScopedChatMemoryKey(),
    JSON.stringify({
      ...store,
      userFacts: store.userFacts.slice(0, MAX_USER_FACTS),
      updatedAt: nowIso(),
    })
  );
}

async function getScopedChatMemoryKey() {
  const { data } = await supabase.auth.getSession();
  const userId = data.session?.user?.id?.trim();
  return userId ? `${CHAT_MEMORY_STORAGE_KEY}:${userId}` : CHAT_MEMORY_STORAGE_KEY;
}

function upsertUserFact(store: ChatMemoryStore, input: Omit<UserMemoryFact, 'id' | 'createdAt' | 'updatedAt'>) {
  const key = input.key.toLowerCase();
  const value = cleanText(input.value, 80);
  if (!key || !value) {
    return;
  }

  const existing = store.userFacts.find((fact) => fact.key === key);
  const timestamp = nowIso();

  if (existing) {
    existing.value = value;
    existing.category = input.category;
    existing.sourceText = cleanSourceText(input.sourceText);
    existing.updatedAt = timestamp;
  } else {
    store.userFacts.unshift({
      id: createId(),
      key,
      value,
      category: input.category,
      sourceText: cleanSourceText(input.sourceText),
      createdAt: timestamp,
      updatedAt: timestamp,
    });
  }

  store.userFacts.sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
  store.userFacts = store.userFacts.slice(0, MAX_USER_FACTS);
}

function extractUserFactsFromText(text: string) {
  const sourceText = cleanSourceText(text);
  const facts: Array<{ key: string; value: string; category: UserFactCategory; sourceText: string }> = [];

  const patterns: Array<{ regex: RegExp; map: (match: RegExpMatchArray) => { key: string; value: string; category: UserFactCategory } | null }> = [
    {
      regex: /\b(?:my name is|call me)\s+([A-Za-z][A-Za-z\s'-]{1,30})\b/i,
      map: (match) => ({ key: 'name', value: toTitleCase(match[1]), category: 'identity' }),
    },
    {
      regex: /\bi am from\s+([A-Za-z][A-Za-z\s,'-]{1,40})\b/i,
      map: (match) => ({ key: 'origin', value: sentenceCase(match[1]), category: 'profile' }),
    },
    {
      regex: /\bi live in\s+([A-Za-z][A-Za-z\s,'-]{1,40})\b/i,
      map: (match) => ({ key: 'location', value: sentenceCase(match[1]), category: 'profile' }),
    },
    {
      regex: /\bmy favorite\s+([A-Za-z][A-Za-z\s'-]{1,24})\s+is\s+([^.!?\n]{1,40})/i,
      map: (match) => ({
        key: `favorite_${cleanText(match[1], 24).toLowerCase().replace(/\s+/g, '_')}`,
        value: sentenceCase(match[2]),
        category: 'preference',
      }),
    },
    {
      regex: /\bi prefer\s+([^.!?\n]{2,50})/i,
      map: (match) => ({ key: 'preference', value: sentenceCase(match[1]), category: 'preference' }),
    },
    {
      regex: /\bi like\s+([^.!?\n]{2,50})/i,
      map: (match) => ({ key: 'likes', value: sentenceCase(match[1]), category: 'preference' }),
    },
    {
      regex: /\bi (?:really )?(?:love|enjoy)\s+([^.!?\n]{2,50})/i,
      map: (match) => ({ key: 'likes', value: sentenceCase(match[1]), category: 'preference' }),
    },
    {
      regex: /\bi am (quiet|shy|introverted|outgoing|extroverted|funny|serious|creative|curious|competitive|calm|emotional|sensitive|friendly|kind)\b/i,
      map: (match) => ({ key: 'personality_trait', value: sentenceCase(match[1]), category: 'personality' }),
    },
    {
      regex: /\bmy personality is (.+?)(?:[.!?\n]|$)/i,
      map: (match) => ({ key: 'personality_style', value: sentenceCase(match[1]), category: 'personality' }),
    },
    {
      regex: /\bi (?:usually|normally) (overthink|stay calm|panic|joke around|keep to myself|talk a lot)(?:[.!?\n]|$)/i,
      map: (match) => ({ key: 'personality_pattern', value: sentenceCase(match[1]), category: 'personality' }),
    },
  ];

  for (const pattern of patterns) {
    const match = text.match(pattern.regex);
    if (!match) {
      continue;
    }

    const mapped = pattern.map(match);
    if (!mapped?.key || !mapped?.value) {
      continue;
    }

    facts.push({ ...mapped, sourceText });
  }

  return facts.slice(0, 3);
}

function buildThreadFactsFromMessages(messages: StoredChatMessage[]) {
  const facts: ThreadMemoryFact[] = [];

  for (const message of messages) {
    if (message.role !== 'user') {
      continue;
    }

    const sourceText = cleanSourceText(message.text);
    const normalized = message.text.replace(/\s+/g, ' ').trim();
    const matches = [
      normalized.match(/\b([A-Za-z][A-Za-z0-9\s'-]{1,30})\s+(is|are|was|were)\s+([^.!?\n]{1,60})/i),
      normalized.match(/\bthe\s+([A-Za-z][A-Za-z0-9\s'-]{1,30})\s+(is|are|was|were)\s+([^.!?\n]{1,60})/i),
    ].filter(Boolean) as RegExpMatchArray[];

    for (const match of matches) {
      const subject = cleanText(match[1], 40).toLowerCase();
      const verb = cleanText(match[2], 8).toLowerCase();
      const value = cleanText(match[3], 80);

      if (!subject || !value || /^(i|you|we|they|he|she)$/.test(subject)) {
        continue;
      }

      const existingIndex = facts.findIndex((fact) => fact.subject === subject && fact.verb === verb);
      const fact: ThreadMemoryFact = {
        id: `${subject}:${verb}`,
        subject,
        verb,
        value,
        sourceText,
        createdAt: message.createdAt,
      };

      if (existingIndex >= 0) {
        facts.splice(existingIndex, 1);
      }

      facts.unshift(fact);
    }
  }

  return facts.slice(0, MAX_THREAD_FACTS);
}

function findUserFact(store: ChatMemoryStore, key: string) {
  return store.userFacts.find((fact) => fact.key === key);
}

function findThreadFactBySubject(facts: ThreadMemoryFact[], rawSubject: string) {
  const normalizedSubject = cleanText(rawSubject, 40).toLowerCase().replace(/^the\s+/i, '');
  return facts.find((fact) => fact.subject === normalizedSubject);
}

export async function rememberUserMessage(text: string) {
  const extractedFacts = extractUserFactsFromText(text);
  if (extractedFacts.length === 0) {
    return getChatMemoryStore();
  }

  const store = await getChatMemoryStore();
  extractedFacts.forEach((fact) => upsertUserFact(store, fact));
  await saveChatMemoryStore(store);
  return store;
}

export async function getUserMemoryFacts() {
  const store = await getChatMemoryStore();
  return store.userFacts;
}

export async function setUserMemoryFact(input: { key: string; value: string; category?: UserFactCategory; sourceText?: string }) {
  const store = await getChatMemoryStore();
  upsertUserFact(store, {
    key: input.key,
    value: input.value,
    category: input.category ?? 'profile',
    sourceText: input.sourceText ?? `Manual update: ${input.key} = ${input.value}`,
  });
  await saveChatMemoryStore(store);
  return store.userFacts;
}

export async function deleteUserMemoryFact(key: string) {
  const store = await getChatMemoryStore();
  const normalizedKey = cleanText(key, 40).toLowerCase();
  store.userFacts = store.userFacts.filter((fact) => fact.key !== normalizedKey);
  await saveChatMemoryStore(store);
  return store.userFacts;
}

export async function clearUserMemory() {
  await AsyncStorage.removeItem(await getScopedChatMemoryKey());
}

export async function buildChatMemoryContextText(messages: StoredChatMessage[]) {
  const store = await getChatMemoryStore();
  const threadFacts = buildThreadFactsFromMessages(messages);
  const parts: string[] = [];

  if (store.userFacts.length > 0) {
    const userSummary = store.userFacts
      .slice(0, MAX_CONTEXT_FACTS)
      .map((fact) => `${fact.key.replace(/_/g, ' ')}: ${fact.value}`)
      .join('; ');
    parts.push(`Known user details: ${userSummary}`);
  }

  if (threadFacts.length > 0) {
    const threadSummary = threadFacts
      .slice(0, MAX_CONTEXT_FACTS)
      .map((fact) => `${fact.subject} ${fact.verb} ${fact.value}`)
      .join('; ');
    parts.push(`Current chat facts: ${threadSummary}`);
  }

  return parts.join('\n');
}

export async function answerFromChatMemory(question: string, messages: StoredChatMessage[]) {
  const normalizedQuestion = question.trim().toLowerCase();
  const store = await getChatMemoryStore();
  const threadFacts = buildThreadFactsFromMessages(messages);

  if (/\bwhat(?:'s| is) my name\b/i.test(question)) {
    const name = findUserFact(store, 'name');
    if (name) {
      return {
        text: `You told me your name is ${name.value}.`,
        detail: 'Remembered from your saved user memory.',
      };
    }
  }

  if (/\bwhere do i live\b/i.test(question) || /\bwhere am i from\b/i.test(question)) {
    const location = findUserFact(store, 'location') ?? findUserFact(store, 'origin');
    if (location) {
      return {
        text: `You told me ${location.key === 'origin' ? `you are from ${location.value}` : `you live in ${location.value}`}.`,
        detail: 'Remembered from your saved user memory.',
      };
    }
  }

  if (/\bwhat do you know about me\b/i.test(question) || /\bwhat do you remember about me\b/i.test(question)) {
    if (store.userFacts.length > 0) {
      const summary = uniqueStrings(store.userFacts.slice(0, 5).map((fact) => `${fact.key.replace(/_/g, ' ')}: ${fact.value}`)).join('; ');
      return {
        text: `Here is what I have saved about you: ${summary}.`,
        detail: 'Remembered from your saved user memory.',
      };
    }
  }

  const saidWasMatch = question.match(/\bwhat did i say\s+(.+?)\s+was\b/i);
  if (saidWasMatch) {
    const fact = findThreadFactBySubject(threadFacts, saidWasMatch[1]);
    if (fact) {
      return {
        text: `You said ${fact.subject} ${fact.verb} ${fact.value}.`,
        detail: 'Remembered from this chat.',
      };
    }

    return {
      text: `I do not have a saved chat fact for "${cleanText(saidWasMatch[1], 40)}" yet in this conversation.`,
      detail: 'No matching fact was found in this chat memory.',
    };
  }

  const genericRememberMatch = question.match(/\bdo you remember\s+(?:what\s+)?(.+?)\s+(?:is|was)\b/i);
  if (genericRememberMatch) {
    const fact = findThreadFactBySubject(threadFacts, genericRememberMatch[1]);
    if (fact) {
      return {
        text: `Yes. In this chat, you said ${fact.subject} ${fact.verb} ${fact.value}.`,
        detail: 'Remembered from this chat.',
      };
    }
  }

  if (normalizedQuestion === 'what did i say?' || normalizedQuestion === 'what did i just say?') {
    const lastUserMessage = [...messages].reverse().find((message) => message.role === 'user' && message.text.trim());
    if (lastUserMessage) {
      return {
        text: `Your last message was: "${cleanSourceText(lastUserMessage.text)}"`,
        detail: 'Remembered from this chat.',
      };
    }
  }

  return null;
}
