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

  const heading = 'heading' in section ? String(section.heading ?? '').trim() : '';
  const content = 'content' in section ? String(section.content ?? '').trim() : '';
  if (!heading && !content) return null;

  return {
    heading: heading || 'Overview',
    content,
  };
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

function makeSummary(topic: string, subject: string, text: string) {
  const sentences = splitIntoSentences(text);
  if (sentences.length >= 2) {
    return sentences.slice(0, 2).join(' ');
  }

  const compact = cleanText(text);
  if (compact.length >= 80) {
    return compact.slice(0, 220).trim();
  }

  return `${topic} is part of ${subject}. This offline study note gives a basic overview, key ideas, and important facts to help with revision.`;
}

function buildFallbackSections(topic: string, summary: string, text: string): PocketScholarSection[] {
  const sentences = splitIntoSentences(text);
  const overviewSentences = sentences.slice(0, 3);
  const detailSentences = sentences.slice(3, 7);

  const sections: PocketScholarSection[] = [
    {
      heading: 'Overview',
      content: overviewSentences.join(' ').trim() || summary,
    },
  ];

  if (detailSentences.length > 0) {
    sections.push({
      heading: 'Important Details',
      content: detailSentences.join(' ').trim(),
    });
  } else {
    sections.push({
      heading: 'Why It Matters',
      content: `${topic} is useful because it helps students understand a core idea inside this subject and connect it to related topics.`,
    });
  }

  return sections;
}

function makeKeyFacts(topic: string, subject: string, summary: string, sections: PocketScholarSection[], keyFacts: string[]) {
  const cleanedFacts = keyFacts.map((fact) => cleanText(fact)).filter((fact) => fact.length > 20);
  if (cleanedFacts.length >= 3) {
    return cleanedFacts.slice(0, 5);
  }

  const sentencePool = [summary, ...sections.map((section) => section.content)]
    .flatMap(splitIntoSentences)
    .filter((sentence) => sentence.length > 25);

  const fallbackFacts = sentencePool.slice(0, 4);
  while (fallbackFacts.length < 3) {
    fallbackFacts.push(`${topic} is an important concept within ${subject}.`);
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

  return buildFallbackSections(topic, summary, text);
}

function buildFullText(summary: string, sections: PocketScholarSection[], keyFacts: string[]) {
  return [summary, ...sections.map((section) => `${section.heading}\n${section.content}`), keyFacts.length ? `Key facts\n${keyFacts.join('\n')}` : '']
    .filter(Boolean)
    .join('\n\n')
    .trim();
}

export async function fetchPocketScholarTopic(
  topic: string,
  subject: string,
  options: { timeoutMs?: number } = {}
): Promise<PocketScholarTopicContent> {
  const params = new URLSearchParams({ topic, subject });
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
    throw new Error(`PocketScholar topic request failed with status ${response.status}`);
  }

  const data = (await response.json()) as Partial<PocketScholarTopicContent>;
  const requestedTopic = cleanText(data.topic ?? topic) || topic;
  const requestedSubject = cleanText(data.subject ?? subject) || subject;
  const sections = Array.isArray(data.sections) ? data.sections.map(normalizeSection).filter(Boolean) as PocketScholarSection[] : [];
  const keyFacts = Array.isArray(data.keyFacts) ? data.keyFacts.map((fact) => cleanText(fact)).filter(Boolean) : [];
  const sources = Array.isArray(data.sources) ? data.sources.map((source) => String(source).trim()).filter(Boolean) : [];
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
