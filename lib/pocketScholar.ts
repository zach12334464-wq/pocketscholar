export interface PocketScholarSection {
  heading: string;
  content: string;
}

export interface PocketScholarTopicContent {
  topic: string;
  subject: string;
  summary: string;
  sections: PocketScholarSection[];
  keyFacts: string[];
  sources: string[];
  fullText: string;
}

export interface PocketScholarSearchResult {
  topic?: string;
  subject?: string;
  summary?: string;
}

const API_BASE_URL = 'https://pocketscholar-api.onrender.com';
const DEFAULT_FETCH_TIMEOUT_MS = 15000;

function normalizeSection(section: unknown): PocketScholarSection | null {
  if (!section || typeof section !== 'object') return null;

  const heading =
    ('heading' in section ? String(section.heading ?? '').trim() : '') ||
    ('title' in section ? String(section.title ?? '').trim() : '');
  const content = 'content' in section ? String(section.content ?? '').trim() : '';
  if (!heading && !content) return null;

  return {
    heading: heading || 'Overview',
    content,
  };
}

function normalizeSource(source: unknown) {
  if (typeof source === 'string') {
    return source.trim();
  }

  if (source && typeof source === 'object') {
    const name = 'name' in source ? String(source.name ?? '').trim() : '';
    const url = 'url' in source ? String(source.url ?? '').trim() : '';
    return [name, url].filter(Boolean).join(' - ').trim();
  }

  return '';
}

function cleanText(value: unknown) {
  return String(value ?? '')
    .replace(/\r/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function splitIntoSentences(text: string) {
  return cleanText(text)
    .split(/(?<=[.!?])\s+/)
    .map((sentence) => sentence.trim())
    .filter(Boolean);
}

function uniqueStrings(values: string[]) {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}

function splitTextIntoSections(text: string, sectionCount = 3) {
  const sentences = splitIntoSentences(text);
  if (sentences.length === 0) return [];

  const chunkSize = Math.max(2, Math.ceil(sentences.length / sectionCount));
  const sections: PocketScholarSection[] = Array.from({ length: sectionCount }, (_, index) => {
    const start = index * chunkSize;
    const content = sentences.slice(start, start + chunkSize).join(' ').trim();
    const headings = ['Overview', 'Important details', 'Why it matters', 'Study summary', 'Deeper dive', 'Review and connections'];
    return {
      heading: headings[index] ?? `Section ${index + 1}`,
      content,
    };
  }).filter((section) => section.content.length > 20);

  return sections;
}

function makeSummary(topic: string, subject: string, text: string) {
  const sentences = splitIntoSentences(text);
  if (sentences.length >= 3) {
    return sentences.slice(0, 3).join(' ');
  }
  if (sentences.length >= 2) {
    return sentences.slice(0, 2).join(' ');
  }

  const compact = cleanText(text);
  if (compact.length >= 120) {
    return compact.slice(0, 240).trim();
  }

  return `${topic} is part of ${subject}. This study note explains the topic with a clear overview, important details, and key facts for revision.`;
}

function buildFallbackSections(topic: string, summary: string, text: string, sectionCount = 3): PocketScholarSection[] {
  const sections = splitTextIntoSections(text, sectionCount);
  if (sections.length >= 2) {
    return sections;
  }

  const sentences = splitIntoSentences(text);
  const overviewSentences = sentences.slice(0, 3);
  const detailSentences = sentences.slice(3, 7);

  const fallbackSections: PocketScholarSection[] = [
    {
      heading: 'Overview',
      content: overviewSentences.join(' ').trim() || summary,
    },
    {
      heading: 'Why it matters',
      content:
        detailSentences.join(' ').trim() ||
        `${topic} is useful because it helps students understand a core idea inside this subject and connect it to related topics.`,
    },
  ];

  if (sentences.length > 7) {
    fallbackSections.push({
      heading: 'Key ideas',
      content: sentences.slice(7, 12).join(' ').trim() || `${topic} has several related ideas that are important for strong revision.`,
    });
  }

  return fallbackSections;
}

function makeKeyFacts(topic: string, subject: string, summary: string, sections: PocketScholarSection[], keyFacts: string[]) {
  const cleanedFacts = keyFacts.map((fact) => cleanText(fact)).filter((fact) => fact.length > 20);
  if (cleanedFacts.length >= 3) {
    return cleanedFacts.slice(0, 5);
  }

  const sentencePool = [summary, ...sections.map((section) => section.content)]
    .flatMap(splitIntoSentences)
    .filter((sentence) => sentence.length > 25);

  const fallbackFacts = uniqueStrings(sentencePool).slice(0, 5);
  while (fallbackFacts.length < 3) {
    fallbackFacts.push(`${topic} is a central concept in ${subject} and is best learned through reading and self-explanation.`);
  }

  return fallbackFacts.slice(0, 5);
}

function ensureReadableSections(topic: string, summary: string, sections: PocketScholarSection[], text: string) {
  const cleanedSections = sections
    .map((section) => ({
      heading: cleanText(section.heading) || 'Overview',
      content: cleanText(section.content),
    }))
    .filter((section) => section.content.length > 20);

  if (cleanedSections.length >= 2) {
    return cleanedSections;
  }

  const sectionCount = text.length > 900 ? 5 : 3;
  return buildFallbackSections(topic, summary, text, sectionCount);
}

function buildFullText(summary: string, sections: PocketScholarSection[], keyFacts: string[]) {
  return [summary, ...sections.map((section) => `${section.heading}\n${section.content}`), keyFacts.length ? `Key facts\n${keyFacts.join('\n')}` : '']
    .filter(Boolean)
    .join('\n\n')
    .trim();
}

export type PocketScholarTopicDepth = 'standard' | 'extended';

export async function fetchPocketScholarTopic(
  topic: string,
  subject: string,
  options: { timeoutMs?: number; depth?: PocketScholarTopicDepth } = {}
): Promise<PocketScholarTopicContent> {
  const params = new URLSearchParams({ topic, subject });
  if (options.depth === 'extended') {
    params.set('depth', 'extended');
  }
  const controller = new AbortController();
  const timeoutMs = options.timeoutMs ?? DEFAULT_FETCH_TIMEOUT_MS;
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  let response: Response;

  try {
    response = await fetch(`${API_BASE_URL}/topic?${params.toString()}`, {
      signal: controller.signal,
    });
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new Error(`PocketScholar topic request timed out after ${timeoutMs}ms`);
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }

  if (!response.ok) {
    if (response.status === 429) {
      throw new Error('PocketScholar rate limited (429). Please wait a moment and try again.');
    }
    if (response.status === 502 || response.status === 503 || response.status === 504) {
      throw new Error(`PocketScholar temporarily unavailable (${response.status}). Retry shortly.`);
    }
    throw new Error(`PocketScholar topic request failed with status ${response.status}`);
  }

  const data = (await response.json()) as Partial<PocketScholarTopicContent>;
  const requestedTopic = cleanText(data.topic ?? topic) || topic;
  const requestedSubject = cleanText(data.subject ?? subject) || subject;
  const sections = Array.isArray(data.sections) ? data.sections.map(normalizeSection).filter(Boolean) as PocketScholarSection[] : [];
  const keyFacts = Array.isArray(data.keyFacts) ? data.keyFacts.map((fact) => cleanText(fact)).filter(Boolean) : [];
  const sources = Array.isArray(data.sources) ? data.sources.map(normalizeSource).filter(Boolean) : [];
  const rawText = cleanText(data.fullText) || cleanText(data.summary) || sections.map((section) => `${section.heading}. ${section.content}`).join(' ');
  const summary = makeSummary(requestedTopic, requestedSubject, cleanText(data.summary) || rawText);
  const readableSections = ensureReadableSections(requestedTopic, summary, sections, rawText);
  const readableKeyFacts = makeKeyFacts(requestedTopic, requestedSubject, summary, readableSections, keyFacts);
  const fullText = buildFullText(summary, readableSections, readableKeyFacts);

  return {
    topic: requestedTopic,
    subject: requestedSubject,
    summary,
    sections: readableSections,
    keyFacts: readableKeyFacts,
    sources,
    fullText,
  };
}

export async function searchPocketScholarTopics(query: string): Promise<PocketScholarSearchResult[]> {
  const params = new URLSearchParams({ q: query });
  const response = await fetch(`${API_BASE_URL}/search?${params.toString()}`);

  if (!response.ok) {
    throw new Error(`PocketScholar search request failed with status ${response.status}`);
  }

  const data = await response.json();
  return Array.isArray(data) ? (data as PocketScholarSearchResult[]) : [];
}
