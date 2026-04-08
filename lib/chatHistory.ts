import AsyncStorage from '@react-native-async-storage/async-storage';

export type StoredChatFeature = 'ask' | 'notebook';
export type StoredChatRole = 'user' | 'ai' | 'system';

export interface StoredChatMessage {
  id: string;
  role: StoredChatRole;
  text: string;
  createdAt: string;
  sources?: string[];
  answerBadge?: string;
  answerDetail?: string;
  followUpQuestions?: string[];
}

export interface StoredChatThread {
  id: string;
  title: string;
  feature: StoredChatFeature;
  messages: StoredChatMessage[];
  createdAt: string;
  updatedAt: string;
}

const STORAGE_KEYS: Record<StoredChatFeature, string> = {
  ask: 'chat_threads_ask_v2',
  notebook: 'chat_threads_notebook_v2',
};

const ASK_MERGED_INTO_NOTEBOOK_FLAG_KEY = 'chat_ask_merged_into_notebook_v1';

function createId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function nowIso() {
  return new Date().toISOString();
}

function isStoredChatMessage(value: unknown): value is StoredChatMessage {
  if (!value || typeof value !== 'object') {
    return false;
  }

  const candidate = value as Partial<StoredChatMessage>;
  return (
    typeof candidate.id === 'string' &&
    (candidate.role === 'user' || candidate.role === 'ai' || candidate.role === 'system') &&
    typeof candidate.text === 'string' &&
    typeof candidate.createdAt === 'string' &&
    (candidate.answerBadge === undefined || typeof candidate.answerBadge === 'string') &&
    (candidate.answerDetail === undefined || typeof candidate.answerDetail === 'string') &&
    (candidate.followUpQuestions === undefined ||
      (Array.isArray(candidate.followUpQuestions) && candidate.followUpQuestions.every((item) => typeof item === 'string'))) &&
    (candidate.sources === undefined ||
      (Array.isArray(candidate.sources) && candidate.sources.every((item) => typeof item === 'string')))
  );
}

function isStoredChatThread(value: unknown, feature: StoredChatFeature): value is StoredChatThread {
  if (!value || typeof value !== 'object') {
    return false;
  }

  const candidate = value as Partial<StoredChatThread>;
  return (
    typeof candidate.id === 'string' &&
    typeof candidate.title === 'string' &&
    candidate.feature === feature &&
    Array.isArray(candidate.messages) &&
    candidate.messages.every(isStoredChatMessage) &&
    typeof candidate.createdAt === 'string' &&
    typeof candidate.updatedAt === 'string'
  );
}

function normalizeThreads(raw: unknown, feature: StoredChatFeature) {
  if (!Array.isArray(raw)) {
    return [];
  }

  return raw
    .filter((thread) => isStoredChatThread(thread, feature))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

function summarizeTitle(text: string) {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (!normalized) {
    return 'New chat';
  }

  return normalized.length > 36 ? `${normalized.slice(0, 36).trimEnd()}...` : normalized;
}

function getThreadTitle(thread: StoredChatThread) {
  const firstUserMessage = thread.messages.find((message) => message.role === 'user')?.text;
  return firstUserMessage ? summarizeTitle(firstUserMessage) : thread.title || 'New chat';
}

export function createStoredMessage(
  role: StoredChatRole,
  text: string,
  options: { sources?: string[]; answerBadge?: string; answerDetail?: string; followUpQuestions?: string[] } = {}
): StoredChatMessage {
  return {
    id: createId(),
    role,
    text,
    createdAt: nowIso(),
    ...(options.sources && options.sources.length > 0 ? { sources: options.sources } : {}),
    ...(options.answerBadge ? { answerBadge: options.answerBadge } : {}),
    ...(options.answerDetail ? { answerDetail: options.answerDetail } : {}),
    ...(options.followUpQuestions && options.followUpQuestions.length > 0 ? { followUpQuestions: options.followUpQuestions } : {}),
  };
}

async function getStoredThreads(feature: StoredChatFeature) {
  const raw = await AsyncStorage.getItem(STORAGE_KEYS[feature]);
  if (!raw) {
    return [];
  }

  try {
    return normalizeThreads(JSON.parse(raw), feature);
  } catch {
    return [];
  }
}

async function saveStoredThreads(feature: StoredChatFeature, threads: StoredChatThread[]) {
  const normalized = [...threads].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  await AsyncStorage.setItem(STORAGE_KEYS[feature], JSON.stringify(normalized));
  return normalized;
}

/** One-time: legacy `ask` threads move into `notebook` so the main drawer never looks empty for old installs. */
async function mergeAskThreadsIntoNotebookOnce() {
  const done = await AsyncStorage.getItem(ASK_MERGED_INTO_NOTEBOOK_FLAG_KEY);
  if (done === '1') {
    return;
  }

  const askRaw = await AsyncStorage.getItem(STORAGE_KEYS.ask);
  let askThreads: StoredChatThread[] = [];
  if (askRaw) {
    try {
      askThreads = normalizeThreads(JSON.parse(askRaw), 'ask');
    } catch {
      askThreads = [];
    }
  }

  if (askThreads.length === 0) {
    await AsyncStorage.setItem(ASK_MERGED_INTO_NOTEBOOK_FLAG_KEY, '1');
    return;
  }

  const notebookThreads = await getStoredThreads('notebook');
  const migrated = askThreads.map((thread) => ({ ...thread, feature: 'notebook' as const }));
  const byId = new Map<string, StoredChatThread>();
  for (const thread of migrated) {
    byId.set(thread.id, thread);
  }
  for (const thread of notebookThreads) {
    if (!byId.has(thread.id)) {
      byId.set(thread.id, thread);
    }
  }
  const merged = [...byId.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  await saveStoredThreads('notebook', merged);
  await AsyncStorage.removeItem(STORAGE_KEYS.ask);
  await AsyncStorage.setItem(ASK_MERGED_INTO_NOTEBOOK_FLAG_KEY, '1');
}

export async function getChatThreads(feature: StoredChatFeature) {
  if (feature === 'notebook') {
    await mergeAskThreadsIntoNotebookOnce();
  }
  return getStoredThreads(feature);
}

export async function createChatThread(feature: StoredChatFeature, title = 'New chat') {
  const thread: StoredChatThread = {
    id: createId(),
    title,
    feature,
    messages: [],
    createdAt: nowIso(),
    updatedAt: nowIso(),
  };

  const threads = await getStoredThreads(feature);
  await saveStoredThreads(feature, [thread, ...threads]);
  return thread;
}

export async function ensureFreshChatThread(feature: StoredChatFeature) {
  const threads = await getStoredThreads(feature);
  const emptyThread = threads.find((thread) => thread.messages.length === 0);

  if (emptyThread) {
    return {
      activeThread: emptyThread,
      threads,
    };
  }

  const thread = await createChatThread(feature);
  return {
    activeThread: thread,
    threads: [thread, ...threads],
  };
}

export async function getChatThread(feature: StoredChatFeature, threadId: string) {
  const threads = await getStoredThreads(feature);
  return threads.find((thread) => thread.id === threadId) ?? null;
}

export async function appendStoredMessage(feature: StoredChatFeature, threadId: string, message: StoredChatMessage) {
  const threads = await getStoredThreads(feature);
  const updated = threads.map((thread) => {
    if (thread.id !== threadId) {
      return thread;
    }

    const messages = [...thread.messages, message];
    return {
      ...thread,
      messages,
      title: thread.messages.some((item) => item.role === 'user') ? thread.title : getThreadTitle({ ...thread, messages }),
      updatedAt: message.createdAt,
    };
  });

  return saveStoredThreads(feature, updated);
}

export async function deleteStoredMessage(feature: StoredChatFeature, threadId: string, messageId: string) {
  const threads = await getStoredThreads(feature);
  const updated = threads.map((thread) => {
    if (thread.id !== threadId) {
      return thread;
    }

    const messages = thread.messages.filter((message) => message.id !== messageId);
    return {
      ...thread,
      messages,
      title: getThreadTitle({ ...thread, messages }),
      updatedAt: messages[messages.length - 1]?.createdAt ?? thread.createdAt,
    };
  });

  return saveStoredThreads(feature, updated);
}

export async function deleteChatThread(feature: StoredChatFeature, threadId: string) {
  const threads = await getStoredThreads(feature);
  const updated = threads.filter((thread) => thread.id !== threadId);
  await saveStoredThreads(feature, updated);
  return updated;
}

export async function clearStoredMessages(feature: StoredChatFeature) {
  await AsyncStorage.removeItem(STORAGE_KEYS[feature]);
}

export function getStoredMessageKey(feature: StoredChatFeature) {
  return STORAGE_KEYS[feature];
}
