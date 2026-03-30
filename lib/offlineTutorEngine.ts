import type { ParsedIntent, ReadingLevel } from './nlu';

export type TutorCandidate = {
  sentence: string;
  score: number;
  sourceTopic: string;
  sentenceType: 'definition' | 'example' | 'formula' | 'explanation' | 'fact';
};

const SEMANTIC_ALIASES: Record<string, string[]> = {
  maths: ['mathematics', 'math', 'arithmetic'],
  math: ['mathematics', 'maths', 'arithmetic'],
  fractions: ['numerator', 'denominator', 'ratio', 'division', 'part of a whole'],
  algebra: ['equation', 'variable', 'expression', 'solve'],
  biology: ['life science', 'cells', 'genetics', 'organisms'],
  chemistry: ['atoms', 'reactions', 'elements', 'periodic table'],
  physics: ['forces', 'motion', 'energy', 'matter'],
  geography: ['maps', 'climate', 'population', 'earth'],
  history: ['timeline', 'events', 'period', 'historical'],
  essay: ['writing', 'paragraph', 'argument', 'structure'],
};

const TUTOR_PATTERNS = /\b(help me|teach me|step by step|walk me through|i am confused|i'm confused|dont understand|don't understand|make it simple|break it down|how do i)\b/i;

const MISCONCEPTION_PATTERNS = /\b(many people think|common misconception|mistakenly|often thought|not the same as)\b/i;

function normalizeWords(value: string) {
  return value
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .map((part) => part.trim())
    .filter((part) => part.length > 2);
}

export function buildSemanticTerms(query: string, topic: string, entities: string[]) {
  const words = normalizeWords(`${query} ${topic} ${entities.join(' ')}`);
  const expanded = new Set<string>([query, topic, ...entities]);

  for (const word of words) {
    expanded.add(word);
    const aliases = SEMANTIC_ALIASES[word] ?? [];
    aliases.forEach((alias) => expanded.add(alias));
  }

  if (words.includes('fractions')) {
    ['fraction', 'numerator denominator', 'divide', 'pieces'].forEach((term) => expanded.add(term));
  }

  return Array.from(expanded).map((term) => term.trim()).filter(Boolean);
}

export function rerankTutorCandidates(
  candidates: TutorCandidate[],
  query: string,
  intent: ParsedIntent,
  currentTopic: string
) {
  const queryWords = new Set(normalizeWords(`${query} ${currentTopic}`));

  return [...candidates]
    .map((candidate) => {
      let boosted = candidate.score;
      const sourceTopic = candidate.sourceTopic.toLowerCase();
      const sentenceLower = candidate.sentence.toLowerCase();

      if (sourceTopic === currentTopic.toLowerCase()) boosted += 8;
      if (sourceTopic.includes(currentTopic.toLowerCase()) || currentTopic.toLowerCase().includes(sourceTopic)) boosted += 4;
      if (intent.intent === 'definition' && candidate.sentenceType === 'definition') boosted += 8;
      if (intent.intent === 'example' && candidate.sentenceType === 'example') boosted += 8;
      if (intent.intent === 'formula' && candidate.sentenceType === 'formula') boosted += 10;
      if ((intent.intent === 'howTo' || intent.intent === 'explanation') && /\bwhen|causes|results in|leads to|process\b/.test(sentenceLower)) boosted += 6;
      if ((intent.sentiment === 'confused' || intent.intent === 'helpMe') && candidate.sentence.length < 150) boosted += 4;

      let overlap = 0;
      for (const word of queryWords) {
        if (sentenceLower.includes(word)) overlap += 1;
      }
      boosted += Math.min(overlap * 2, 10);

      return { ...candidate, score: boosted };
    })
    .sort((left, right) => right.score - left.score);
}

export function isTutorMode(query: string, intent: ParsedIntent) {
  return TUTOR_PATTERNS.test(query) || intent.intent === 'helpMe' || intent.sentiment === 'confused' || intent.intent === 'howTo';
}

export function buildTutorResponse(topic: string, facts: string[], readingLevel: ReadingLevel) {
  const [first = '', second = '', third = ''] = facts;
  const intro =
    readingLevel === 'beginner'
      ? `Let us do ${topic} step by step.`
      : `Let us work through ${topic} carefully, one step at a time.`;

  const steps = [
    first ? `1. Start with the main idea: ${first}` : '',
    second ? `2. Next, focus on this part: ${second}` : '',
    third ? `3. Then connect it to this: ${third}` : '',
  ].filter(Boolean);

  const close =
    readingLevel === 'beginner'
      ? 'If you want, I can turn this into one tiny practice question next.'
      : 'If you want, I can turn this into a worked example next.';

  return [intro, ...steps, close].join('\n');
}

export function extractMisconceptionNote(sentences: string[]) {
  const match = sentences.find((sentence) => MISCONCEPTION_PATTERNS.test(sentence));
  if (!match) return '';
  return `Watch out: ${match}`;
}

export function shouldGateLowConfidence(score: number, directFactCount: number, hasExactTopicMatch: boolean) {
  if (score < 28) return true;
  if (directFactCount < 2 && !hasExactTopicMatch) return true;
  return false;
}

export function buildConfidenceGuard(topic: string, subject: string) {
  return `I only have thin offline coverage for ${topic} right now, so I do not want to guess. Download more ${subject} content or ask me for a simpler part of the topic.`;
}
