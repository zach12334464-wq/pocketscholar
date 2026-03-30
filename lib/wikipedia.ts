export interface WikipediaArticle {
  title: string;
  content: string;
  summary: string;
  description?: string;
  url: string;
  source: string;
  sourceId: 'wikiversity' | 'wikipedia' | 'simple-wikipedia' | 'wikibooks';
}

export interface WikipediaSearchResult {
  id: string;
  title: string;
  snippet: string;
  source: string;
  sourceId: 'wikiversity' | 'wikipedia' | 'simple-wikipedia' | 'wikibooks';
}

export interface TopicFetchResult {
  title: string;
  content: string;
  sources: string[];
}

const MIN_USEFUL_CONTENT_LENGTH = 200;

const SOURCE_CONFIG = {
  wikiversity: {
    label: 'Wikiversity',
    api: 'https://en.wikiversity.org/w/api.php',
    webBaseUrl: 'https://en.wikiversity.org/wiki/',
  },
  'simple-wikipedia': {
    label: 'Simple Wikipedia',
    api: 'https://simple.wikipedia.org/w/api.php',
    webBaseUrl: 'https://simple.wikipedia.org/wiki/',
  },
  wikipedia: {
    label: 'Wikipedia',
    api: 'https://en.wikipedia.org/w/api.php',
    webBaseUrl: 'https://en.wikipedia.org/wiki/',
  },
  wikibooks: {
    label: 'Wikibooks',
    api: 'https://en.wikibooks.org/w/api.php',
    webBaseUrl: 'https://en.wikibooks.org/wiki/',
  },
} as const;

const PACK_SOURCE_ORDER = [
  { sourceId: 'wikiversity', sectionLabel: 'Lesson' },
  { sourceId: 'simple-wikipedia', sectionLabel: 'Overview' },
  { sourceId: 'wikipedia', sectionLabel: 'Detailed Reference' },
] as const;

function cleanSnippet(snippet?: string) {
  return (snippet ?? '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
}

function cleanExtract(text?: string) {
  return (text ?? '')
    .replace(/\r/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n([A-Z][A-Za-z ]{2,})\n/g, '\n\n$1\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function buildSummary(text: string) {
  return text
    .split('\n')
    .map((part) => part.trim())
    .filter(Boolean)
    .slice(0, 2)
    .join('\n\n')
    .slice(0, 900)
    .trim();
}

function buildUrl(sourceId: keyof typeof SOURCE_CONFIG, title: string) {
  return `${SOURCE_CONFIG[sourceId].webBaseUrl}${encodeURIComponent(title.replace(/ /g, '_'))}`;
}

async function fetchRawArticle(title: string, sourceId: keyof typeof SOURCE_CONFIG) {
  const source = SOURCE_CONFIG[sourceId];
  const res = await fetch(
    `${source.api}?action=query&prop=extracts|description|info&inprop=url&explaintext=true&titles=${encodeURIComponent(title)}&format=json&origin=*`
  );
  const data = await res.json();
  const page = Object.values(data.query?.pages ?? {})[0] as
    | {
        title?: string;
        extract?: string;
        description?: string;
        canonicalurl?: string;
        fullurl?: string;
      }
    | undefined;

  const articleTitle = page?.title ?? title;
  const content = cleanExtract(page?.extract);

  return {
    title: articleTitle,
    content,
    description: page?.description,
    url: page?.canonicalurl ?? page?.fullurl ?? buildUrl(sourceId, articleTitle),
    source: source.label,
    sourceId,
  };
}

export async function searchWikipediaSource(sourceId: keyof typeof SOURCE_CONFIG, query: string): Promise<WikipediaSearchResult[]> {
  const source = SOURCE_CONFIG[sourceId];
  const res = await fetch(
    `${source.api}?action=query&list=search&srsearch=${encodeURIComponent(query)}&format=json&origin=*&srlimit=8`
  );
  const data = await res.json();

  return (data.query?.search ?? []).map((item: { pageid: number; title: string; snippet: string }) => ({
    id: `${sourceId}-${item.pageid}`,
    title: item.title,
    snippet: cleanSnippet(item.snippet),
    source: source.label,
    sourceId,
  }));
}

export async function searchAllWikipediaSources(query: string) {
  const sourceIds: Array<'wikiversity' | 'wikipedia' | 'simple-wikipedia' | 'wikibooks'> = ['wikiversity', 'wikipedia', 'simple-wikipedia', 'wikibooks'];
  const resultSets = await Promise.all(sourceIds.map((sourceId) => searchWikipediaSource(sourceId, query)));
  return resultSets.flat();
}

export async function fetchWikipediaArticle(
  title: string,
  sourceId: 'wikiversity' | 'wikipedia' | 'simple-wikipedia' | 'wikibooks' = 'wikipedia'
): Promise<WikipediaArticle> {
  const article = await fetchRawArticle(title, sourceId);
  const content = article.content || 'No article text is available for this topic yet.';

  return {
    ...article,
    content,
    summary: buildSummary(content) || content.slice(0, 900),
  };
}

export async function fetchCombinedTopicContent(title: string): Promise<TopicFetchResult> {
  const settled = await Promise.allSettled(
    PACK_SOURCE_ORDER.map(async ({ sourceId, sectionLabel }) => {
      const article = await fetchRawArticle(title, sourceId);
      return {
        sectionLabel,
        content: article.content,
        source: article.source,
      };
    })
  );

  const successfulSections = settled
    .flatMap((item) => (item.status === 'fulfilled' ? [item.value] : []))
    .filter((item) => item.content.length >= MIN_USEFUL_CONTENT_LENGTH);

  if (successfulSections.length === 0) {
    return {
      title,
      content: 'Content unavailable for this topic.',
      sources: [],
    };
  }

  return {
    title,
    content: successfulSections.map((section) => `[${section.sectionLabel}]\n${section.content}`).join('\n\n'),
    sources: successfulSections.map((section) => section.source),
  };
}
