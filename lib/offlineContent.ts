import AsyncStorage from '@react-native-async-storage/async-storage';

export interface OfflineArticle {
  id: string;
  title: string;
  summary: string;
  content?: string;
  source: string;
  sourceId?: string;
  sourceType?: 'subject' | 'encyclopedia' | 'document';
  subject?: string;
  tags?: string[];
  description?: string;
  url?: string;
  savedAt: string;
}

export interface SubjectPackSection {
  heading: string;
  content: string;
}

export interface SubjectPackTopic {
  title: string;
  summary: string;
  sections: SubjectPackSection[];
  keyFacts: string[];
  sources: string[];
  fullText: string;
}

export interface SubjectPack {
  id: string;
  label: string;
  topics: SubjectPackTopic[];
  downloadedAt: string;
  expectedTopicCount?: number;
  savedTopicCount?: number;
  isPartial?: boolean;
  missingTopics?: string[];
}

export interface SubjectPackContextMatch {
  packId: string;
  packLabel: string;
  topicTitle: string;
  excerpt: string;
  score: number;
}

export interface SubjectPackContextResult {
  matches: SubjectPackContextMatch[];
  contextText: string;
  primaryTopic: string;
  primarySubject: string;
  hasContent: boolean;
}

export const SUBJECT_PACKS_KEY = 'offline_packs';
export const ENCYCLOPEDIA_KEY = 'encyclopedia_saved_articles';
export const USER_LIBRARY_KEY = 'user_library_sources_v1';
export const LEGACY_LIBRARY_KEY = 'saved_articles';

const STOP_WORDS = new Set([
  'about',
  'again',
  'also',
  'and',
  'are',
  'can',
  'does',
  'from',
  'have',
  'into',
  'just',
  'more',
  'that',
  'the',
  'their',
  'them',
  'there',
  'these',
  'they',
  'this',
  'what',
  'when',
  'where',
  'which',
  'with',
  'would',
  'your',
]);

function uniqueStrings(values: string[]) {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}

function tokenize(value: string) {
  return uniqueStrings(
    value
      .toLowerCase()
      .split(/[^a-z0-9]+/i)
      .map((part) => part.trim())
      .filter((part) => part.length > 2 && !STOP_WORDS.has(part))
  );
}

function splitSentences(text: string) {
  return text
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?])\s+/)
    .map((sentence) => sentence.trim())
    .filter(Boolean);
}

function normalizeSections(value: unknown): SubjectPackSection[] {
  if (!Array.isArray(value)) return [];

  return value
    .map((section) => {
      if (!section || typeof section !== 'object') return null;
      const heading = 'heading' in section ? String(section.heading ?? '').trim() : '';
      const content = 'content' in section ? String(section.content ?? '').trim() : '';
      if (!heading && !content) return null;
      return {
        heading: heading || 'Overview',
        content,
      };
    })
    .filter(Boolean) as SubjectPackSection[];
}

function normalizeTextArray(value: unknown) {
  return Array.isArray(value) ? value.map((item) => String(item).trim()).filter(Boolean) : [];
}

function normalizeSubjectPackTopic(topic: unknown): SubjectPackTopic | null {
  if (!topic || typeof topic !== 'object') return null;

  const title = 'title' in topic ? String(topic.title ?? '').trim() : '';
  if (!title) return null;

  const legacyContent = 'content' in topic ? String(topic.content ?? '').trim() : '';
  const summary = 'summary' in topic ? String(topic.summary ?? '').trim() : legacyContent.slice(0, 400);
  const sections = normalizeSections('sections' in topic ? topic.sections : []);
  const keyFacts = normalizeTextArray('keyFacts' in topic ? topic.keyFacts : []);
  const sources = normalizeTextArray('sources' in topic ? topic.sources : []);
  const fullText =
    ('fullText' in topic ? String(topic.fullText ?? '').trim() : '') ||
    [summary, ...sections.map((section) => `${section.heading}\n${section.content}`), keyFacts.join('\n'), legacyContent]
      .filter(Boolean)
      .join('\n\n')
      .trim();

  return {
    title,
    summary,
    sections,
    keyFacts,
    sources,
    fullText,
  };
}

function normalizeSubjectPack(pack: unknown): SubjectPack | null {
  if (!pack || typeof pack !== 'object') return null;

  const candidate = pack as Partial<SubjectPack> & { topics?: unknown[] };
  const id = typeof candidate.id === 'string' ? candidate.id.trim() : '';
  const label = typeof candidate.label === 'string' ? candidate.label.trim() : '';
  const topics = Array.isArray(candidate.topics)
    ? (candidate.topics.map(normalizeSubjectPackTopic).filter(Boolean) as SubjectPackTopic[])
    : [];

  if (!id || !label) return null;

  return {
    id,
    label,
    topics,
    downloadedAt: typeof candidate.downloadedAt === 'string' ? candidate.downloadedAt.trim() : new Date().toISOString(),
    expectedTopicCount: typeof candidate.expectedTopicCount === 'number' ? candidate.expectedTopicCount : topics.length,
    savedTopicCount: typeof candidate.savedTopicCount === 'number' ? candidate.savedTopicCount : topics.length,
    isPartial: Boolean(candidate.isPartial),
    missingTopics: normalizeTextArray((candidate as { missingTopics?: unknown[] }).missingTopics),
  };
}

function normalizeOfflineArticle(value: unknown): OfflineArticle | null {
  if (!value || typeof value !== 'object') return null;
  const candidate = value as Partial<OfflineArticle>;
  const id = typeof candidate.id === 'string' ? candidate.id.trim() : '';
  const title = typeof candidate.title === 'string' ? candidate.title.trim() : '';
  const summary = typeof candidate.summary === 'string' ? candidate.summary.trim() : '';
  if (!id || !title) return null;

  return {
    id,
    title,
    summary,
    content: typeof candidate.content === 'string' ? candidate.content : undefined,
    source: typeof candidate.source === 'string' ? candidate.source.trim() : 'Library',
    sourceId: typeof candidate.sourceId === 'string' ? candidate.sourceId.trim() : undefined,
    sourceType:
      candidate.sourceType === 'subject' || candidate.sourceType === 'encyclopedia' || candidate.sourceType === 'document'
        ? candidate.sourceType
        : undefined,
    subject: typeof candidate.subject === 'string' ? candidate.subject.trim() : undefined,
    tags: normalizeTextArray(candidate.tags),
    description: typeof candidate.description === 'string' ? candidate.description.trim() : undefined,
    url: typeof candidate.url === 'string' ? candidate.url.trim() : undefined,
    savedAt: typeof candidate.savedAt === 'string' ? candidate.savedAt.trim() : new Date().toISOString(),
  };
}

async function readJsonArray<T>(key: string, normalizer: (value: unknown) => T | null): Promise<T[]> {
  const raw = await AsyncStorage.getItem(key);
  if (!raw) return [];

  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map(normalizer).filter(Boolean) as T[];
  } catch {
    return [];
  }
}

async function saveJsonArray(key: string, value: unknown[]) {
  await AsyncStorage.setItem(key, JSON.stringify(value));
}

export async function getStoredSubjectPacks(): Promise<SubjectPack[]> {
  return readJsonArray(SUBJECT_PACKS_KEY, normalizeSubjectPack);
}

export async function saveSubjectPack(pack: SubjectPack) {
  const current = await getStoredSubjectPacks();
  const normalized = normalizeSubjectPack(pack);
  if (!normalized) {
    throw new Error('Could not save this subject pack.');
  }

  const next = [normalized, ...current.filter((item) => item.id !== normalized.id)];
  await saveJsonArray(SUBJECT_PACKS_KEY, next);
  return next;
}

export async function removeSubjectPack(packId: string) {
  const current = await getStoredSubjectPacks();
  const next = current.filter((pack) => pack.id !== packId);
  await saveJsonArray(SUBJECT_PACKS_KEY, next);
  return next;
}

export async function getLibraryArticles(): Promise<OfflineArticle[]> {
  const [encyclopedia, uploaded, legacy] = await Promise.all([
    readJsonArray(ENCYCLOPEDIA_KEY, normalizeOfflineArticle),
    readJsonArray(USER_LIBRARY_KEY, normalizeOfflineArticle),
    readJsonArray(LEGACY_LIBRARY_KEY, normalizeOfflineArticle),
  ]);

  return [...encyclopedia, ...uploaded, ...legacy]
    .filter((article, index, array) => array.findIndex((item) => item.id === article.id) === index)
    .sort((left, right) => String(right.savedAt).localeCompare(String(left.savedAt)));
}

export async function saveEncyclopediaArticle(article: OfflineArticle) {
  const current = await readJsonArray(ENCYCLOPEDIA_KEY, normalizeOfflineArticle);
  const normalized = normalizeOfflineArticle(article);
  if (!normalized) {
    throw new Error('Could not save this article.');
  }

  const next = [normalized, ...current.filter((item) => item.id !== normalized.id)];
  await saveJsonArray(ENCYCLOPEDIA_KEY, next);
  return next;
}

export async function saveUserLibrarySource(article: OfflineArticle) {
  const current = await readJsonArray(USER_LIBRARY_KEY, normalizeOfflineArticle);
  const normalized = normalizeOfflineArticle(article);
  if (!normalized) {
    throw new Error('Could not save this library source.');
  }

  const next = [normalized, ...current.filter((item) => item.id !== normalized.id)];
  await saveJsonArray(USER_LIBRARY_KEY, next);
  return next;
}

export async function removeUserLibrarySource(articleId: string) {
  const current = await readJsonArray(USER_LIBRARY_KEY, normalizeOfflineArticle);
  const next = current.filter((article) => article.id !== articleId);
  await saveJsonArray(USER_LIBRARY_KEY, next);
  return next;
}

function scoreExcerpt(queryTokens: string[], topicTitle: string, excerpt: string) {
  const lowerTopic = topicTitle.toLowerCase();
  const lowerExcerpt = excerpt.toLowerCase();
  let score = 0;

  for (const token of queryTokens) {
    if (lowerTopic.includes(token)) score += 5;
    if (lowerExcerpt.includes(token)) score += 2;
  }

  if (lowerExcerpt.includes(queryTokens.join(' '))) {
    score += 6;
  }

  return score;
}

function buildTopicExcerpts(topic: SubjectPackTopic) {
  return uniqueStrings([
    topic.summary,
    ...topic.sections.map((section) => `${section.heading}: ${section.content}`),
    ...topic.keyFacts,
    ...splitSentences(topic.fullText).slice(0, 12),
  ]).filter((excerpt) => excerpt.length > 20);
}

export async function searchSubjectPackContext(query: string, maxMatches = 6): Promise<SubjectPackContextResult> {
  const packs = await getStoredSubjectPacks();
  const queryTokens = tokenize(query);
  const results: SubjectPackContextMatch[] = [];

  for (const pack of packs) {
    for (const topic of pack.topics) {
      const excerpts = buildTopicExcerpts(topic);
      for (const excerpt of excerpts) {
        const score = scoreExcerpt(queryTokens, topic.title, excerpt);
        if (score <= 0) continue;
        results.push({
          packId: pack.id,
          packLabel: pack.label,
          topicTitle: topic.title,
          excerpt,
          score,
        });
      }
    }
  }

  const matches = results
    .sort((left, right) => right.score - left.score)
    .filter((match, index, array) =>
      array.findIndex((item) => item.packId === match.packId && item.topicTitle === match.topicTitle && item.excerpt === match.excerpt) === index
    )
    .slice(0, maxMatches);

  const primary = matches[0];
  const contextText = matches
    .map((match, index) => `[Source ${index + 1}] ${match.packLabel} - ${match.topicTitle}\n${match.excerpt}`)
    .join('\n\n');

  return {
    matches,
    contextText,
    primaryTopic: primary?.topicTitle || '',
    primarySubject: primary?.packLabel || '',
    hasContent: matches.length > 0,
  };
}
