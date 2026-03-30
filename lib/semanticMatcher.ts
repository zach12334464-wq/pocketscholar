function normalizeText(value: string) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenize(value: string) {
  return normalizeText(value)
    .split(' ')
    .map((part) => part.trim())
    .filter((part) => part.length > 2);
}

function buildCharTrigrams(value: string) {
  const normalized = ` ${normalizeText(value)} `;
  const trigrams = new Set<string>();
  for (let index = 0; index < normalized.length - 2; index += 1) {
    trigrams.add(normalized.slice(index, index + 3));
  }
  return trigrams;
}

function jaccardScore<T>(left: Set<T>, right: Set<T>) {
  if (left.size === 0 || right.size === 0) return 0;
  let overlap = 0;
  for (const item of left) {
    if (right.has(item)) overlap += 1;
  }
  return overlap / (left.size + right.size - overlap);
}

const SEMANTIC_EQUIVALENTS: Record<string, string[]> = {
  maths: ['mathematics', 'math', 'arithmetic'],
  math: ['mathematics', 'maths', 'arithmetic'],
  fraction: ['fractions', 'ratio', 'division'],
  fractions: ['fraction', 'ratio', 'numerator', 'denominator'],
  algebra: ['equation', 'variable', 'expression'],
  dna: ['genetics', 'genes', 'chromosome'],
  respiration: ['breathing', 'energy release'],
  electricity: ['current', 'voltage', 'circuit'],
  climate: ['weather', 'environment'],
};

export function expandSemanticQuery(query: string, topic = '') {
  const tokens = tokenize(`${query} ${topic}`);
  const expanded = new Set(tokens);
  for (const token of tokens) {
    const equivalents = SEMANTIC_EQUIVALENTS[token] ?? [];
    equivalents.forEach((item) => expanded.add(item));
  }
  return Array.from(expanded);
}

export function scoreSemanticSimilarity(sentence: string, query: string, topic = '') {
  const queryTokens = new Set(expandSemanticQuery(query, topic));
  const sentenceTokens = new Set(tokenize(sentence));
  const tokenScore = jaccardScore(queryTokens, sentenceTokens);

  const queryTrigrams = buildCharTrigrams(`${query} ${topic}`);
  const sentenceTrigrams = buildCharTrigrams(sentence);
  const trigramScore = jaccardScore(queryTrigrams, sentenceTrigrams);

  const phraseBoost = normalizeText(sentence).includes(normalizeText(topic)) ? 0.2 : 0;
  return tokenScore * 0.65 + trigramScore * 0.35 + phraseBoost;
}

export function scoreTopicSemanticMatch(topicTitle: string, summary: string, query: string) {
  return Math.max(
    scoreSemanticSimilarity(topicTitle, query, topicTitle),
    scoreSemanticSimilarity(`${topicTitle} ${summary}`, query, topicTitle)
  );
}
