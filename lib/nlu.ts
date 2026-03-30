import { SUBJECT_CATALOG } from './subjectPacks';

export interface ParsedIntent {
  intent: string;
  topic: string;
  subject: string;
  entities: string[];
  sentiment: 'positive' | 'negative' | 'neutral' | 'confused' | 'frustrated';
  complexity: 'simple' | 'medium' | 'complex';
  isFollowUp: boolean;
  referencedTopic: string | null;
}

export type ReadingLevel = 'beginner' | 'intermediate' | 'advanced';

const STOP_WORDS = new Set([
  'a',
  'about',
  'an',
  'and',
  'are',
  'can',
  'do',
  'does',
  'explain',
  'for',
  'give',
  'help',
  'how',
  'i',
  'in',
  'is',
  'it',
  'me',
  'of',
  'on',
  'please',
  'tell',
  'that',
  'the',
  'this',
  'to',
  'what',
  'why',
]);

const SUBJECT_KEYWORDS = SUBJECT_CATALOG.map((subject) => ({
  label: subject.label,
  id: subject.id,
  keywords: new Set(
    [subject.label, subject.id, ...subject.topics, ...subject.advancedTopics]
      .join(' ')
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((value) => value.length > 2)
  ),
}));

const SUBJECT_ALIASES: Record<string, string[]> = {
  Mathematics: ['math', 'maths', 'mathematics', 'arithmetic', 'algebra', 'fractions', 'geometry'],
  'General Science': ['science', 'scientific method', 'matter', 'energy', 'weather', 'solar system'],
  Biology: ['biology', 'cell', 'cells', 'dna', 'genetics', 'photosynthesis', 'respiration'],
  Chemistry: ['chemistry', 'atoms', 'reactions', 'periodic table', 'bonds', 'acids'],
  Physics: ['physics', 'forces', 'motion', 'gravity', 'electricity', 'waves'],
  'English Language': ['english', 'grammar', 'essay', 'paragraph', 'writing', 'comprehension'],
  History: ['history', 'war', 'revolution', 'empire', 'colonialism'],
  Geography: ['geography', 'climate', 'maps', 'population', 'migration'],
};

const EXACT_TOPIC_SUBJECTS = SUBJECT_CATALOG.reduce<Record<string, string>>((result, subject) => {
  for (const topic of [...subject.topics, ...subject.advancedTopics]) {
    const normalized = topic.toLowerCase().trim();
    result[normalized] = subject.label;
    if (normalized.endsWith('s') && normalized.length > 4) {
      result[normalized.slice(0, -1)] = subject.label;
    }
  }
  return result;
}, {});

function splitKeywords(value: string) {
  return value
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .map((part) => part.trim())
    .filter((part) => part.length > 1);
}

export function extractEntities(message: string): string[] {
  return message
    .split(/\s+/)
    .map((word) => word.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, ''))
    .filter((word) => word.length > 4 && /^[A-Z]/.test(word))
    .map((word) => word.toLowerCase());
}

export function extractMainTopic(message: string): string {
  const cleaned = message
    .replace(/\b(what|who|why|how|when|where|can|could|would|should|tell|explain|describe|define|compare|difference|between|please|about|briefly|quickly|quick|answer|in detail|everything)\b/gi, ' ')
    .replace(/[^\w\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) {
    return '';
  }

  const tokens = cleaned.split(/\s+/).filter((token) => token.length > 1);
  const filtered = tokens.filter((token) => !STOP_WORDS.has(token.toLowerCase()));
  const best = (filtered.length > 0 ? filtered : tokens).slice(0, 5).join(' ').trim();

  return best;
}

export function detectSubject(topic: string, fallbackSubject = 'General Science') {
  const normalized = topic.toLowerCase().trim();
  const exactMatch = EXACT_TOPIC_SUBJECTS[normalized];
  if (exactMatch) {
    return exactMatch;
  }

  const keywords = splitKeywords(topic);
  let best = { label: fallbackSubject, score: 0 };

  for (const subject of SUBJECT_KEYWORDS) {
    let score = 0;

    if (normalized === subject.label.toLowerCase() || normalized === subject.id.toLowerCase()) {
      score += 12;
    }

    const aliases = SUBJECT_ALIASES[subject.label] ?? [];
    for (const alias of aliases) {
      if (normalized === alias) {
        score += 10;
      } else if (normalized.includes(alias)) {
        score += 4;
      }
    }

    for (const keyword of keywords) {
      if (subject.keywords.has(keyword)) {
        score += normalized === keyword ? 4 : 1;
      }
    }

    if (score > best.score) {
      best = { label: subject.label, score };
    }
  }

  return best.score >= 2 ? best.label : fallbackSubject;
}

function isStandaloneStudyTopic(message: string) {
  const normalized = message.toLowerCase().trim();
  if (!normalized) return false;

  for (const subject of SUBJECT_KEYWORDS) {
    if (normalized === subject.label.toLowerCase() || normalized === subject.id.toLowerCase()) {
      return true;
    }

    if (subject.keywords.has(normalized)) {
      return true;
    }
  }

  return Object.values(SUBJECT_ALIASES).some((aliases) => aliases.includes(normalized));
}

function extractHistoryTopic(history: { role: string; text: string }[]) {
  const priorUserTopics = [...history]
    .reverse()
    .filter((entry) => entry.role === 'user')
    .map((entry) => extractMainTopic(entry.text))
    .map((topic) => topic.trim())
    .filter((topic) => topic.length > 0)
    .filter((topic) => !/^(that|this|it|more|again|same|help me)$/i.test(topic));

  return priorUserTopics[0] ?? null;
}

export function classifyIntent(lower: string): string {
  if (/^(hi|hello|hey|thanks|thank you|bye|goodbye|yo|sup|good morning|good afternoon|good evening)\b/.test(lower)) return 'conversation';
  if (/^(good|good you|good u|i'm good|im good|doing good|doing okay|doing ok|nice|cool|okay|ok|lol|haha|hmm|oh)\b[!.?]*$/.test(lower)) return 'conversation';
  if (/\b(how are you|are you okay|are you ok|you okay|you ok|you good|what's up|whats up|tell me a joke|make me laugh)\b/.test(lower)) return 'conversation';
  if (/\b(write an essay|write a essay|essay about|essay on|write a paragraph|paragraph about|paragraph on|write a poem|poem about|write a haiku|haiku about|write a sonnet|sonnet about|write an acrostic|acrostic poem|free verse|free verse poem|write a summary|summarize|persuasive essay|argue about|descriptive paragraph|compare and contrast essay|comparative essay)\b/.test(lower)) return 'generation';
  if (/\b(quiz me|test me|practice questions)\b/.test(lower)) return 'quiz';
  if (/\b(help me|teach me|walk me through|break it down|make it simple|i am confused|i'm confused|dont understand|don't understand)\b/.test(lower)) return 'helpMe';
  if (/\b(compare|difference between|versus|vs)\b/.test(lower)) return 'comparison';
  if (/\b(formula|equation|calculate|solve)\b/.test(lower)) return 'formula';
  if (/\b(example|for example|such as)\b/.test(lower)) return 'example';
  if (/\b(why|importance|why does it matter|significance)\b/.test(lower)) return 'why';
  if (/\b(how to|steps|process|method)\b/.test(lower)) return 'howTo';
  if (/\b(real world|real life|used in|application)\b/.test(lower)) return 'realWorld';
  if (/\b(summarize|summary|briefly|in short)\b/.test(lower)) return 'summary';
  if (/\b(more detail|elaborate|expand|go deeper|tell me more)\b/.test(lower)) return 'moreDetail';
  if (/\b(what is|what are|define|meaning of)\b/.test(lower)) return 'definition';
  return 'explanation';
}

export function parseUserIntent(
  message: string,
  conversationHistory: { role: string; text: string }[]
): ParsedIntent {
  const lower = message.toLowerCase().trim();

  let sentiment: ParsedIntent['sentiment'] = 'neutral';
  if (['great', 'thanks', 'awesome', 'perfect', 'got it', 'i understand'].some((word) => lower.includes(word))) {
    sentiment = 'positive';
  }
  if (['confused', 'dont get', "don't get", 'dont understand', "don't understand", 'makes no sense', 'lost', 'help'].some((word) => lower.includes(word))) {
    sentiment = 'confused';
  }
  if (['stupid', 'useless', 'wrong', 'terrible', 'hate', 'awful'].some((word) => lower.includes(word))) {
    sentiment = 'frustrated';
  }
  if (['failed', 'cant do', "can't do", 'impossible', 'too hard', 'give up'].some((word) => lower.includes(word))) {
    sentiment = 'negative';
  }

  const followUpWords = ['that', 'it', 'this', 'those', 'these', 'them', 'more', 'also', 'too', 'again', 'same', 'what about', 'and', 'continue'];
  const wordCount = message.split(/\s+/).filter(Boolean).length;
  const clearStandaloneTopic = isStandaloneStudyTopic(lower);
  const ambiguousShortFollowUp =
    wordCount < 4 &&
    !clearStandaloneTopic &&
    !/^(hi|hey|hello|thanks|thank you|bye|goodbye|okay|ok|cool|nice|really|wow|lol|haha|hmm)\b/.test(lower);
  const isFollowUp = followUpWords.some((word) => lower.startsWith(word) || lower === word) || ambiguousShortFollowUp;

  let referencedTopic: string | null = null;
  if (isFollowUp && conversationHistory.length > 0) {
    referencedTopic = extractHistoryTopic(conversationHistory);
  }

  const complexity: ParsedIntent['complexity'] = wordCount < 5 ? 'simple' : wordCount < 12 ? 'medium' : 'complex';
  const entities = extractEntities(message);
  const topic = referencedTopic || extractMainTopic(message);
  const subject = detectSubject(topic || entities.join(' '));
  const intent = classifyIntent(lower);

  return { intent, topic, subject, entities, sentiment, complexity, isFollowUp, referencedTopic };
}

export function detectReadingLevel(
  message: string,
  conversationHistory: { role: string; text: string }[]
): ReadingLevel {
  const allUserMessages = [
    message,
    ...conversationHistory.filter((entry) => entry.role === 'user').map((entry) => entry.text),
  ].filter(Boolean);

  const avgWordLength =
    allUserMessages.reduce((total, currentMessage) => {
      const words = currentMessage.split(' ').filter(Boolean);
      const avgLength = words.reduce((sum, word) => sum + word.length, 0) / Math.max(words.length, 1);
      return total + avgLength;
    }, 0) / Math.max(allUserMessages.length, 1);

  const avgMessageLength =
    allUserMessages.reduce((total, currentMessage) => total + currentMessage.split(' ').filter(Boolean).length, 0) /
    Math.max(allUserMessages.length, 1);

  const advancedWords = ['define', 'explain', 'analyze', 'compare', 'contrast', 'evaluate', 'demonstrate', 'elaborate', 'significance', 'implications'];
  const beginnerWords = ['what is', 'tell me', 'idk', 'dont get', "don't get", 'confused', 'simple', 'easy', 'basics', 'help me'];
  const lower = message.toLowerCase();

  const hasAdvancedWords = advancedWords.some((word) => lower.includes(word));
  const hasBeginnerWords = beginnerWords.some((word) => lower.includes(word));

  if (hasBeginnerWords || avgWordLength < 4 || avgMessageLength < 5) return 'beginner';
  if (hasAdvancedWords || avgWordLength > 6 || avgMessageLength > 15) return 'advanced';
  return 'intermediate';
}

export function adaptToReadingLevel(response: string, level: ReadingLevel): string {
  if (level === 'beginner') {
    return response
      .replace(/utilizes/gi, 'uses')
      .replace(/demonstrates/gi, 'shows')
      .replace(/facilitates/gi, 'helps')
      .replace(/consequently/gi, 'so')
      .replace(/furthermore/gi, 'also')
      .replace(/nevertheless/gi, 'but')
      .replace(/significant/gi, 'important')
      .replace(/fundamental/gi, 'basic')
      .replace(/comprises/gi, 'includes')
      .replace(/subsequent/gi, 'next')
      .replace(/approximately/gi, 'about')
      .replace(/sufficient/gi, 'enough')
      .replace(/primarily/gi, 'mainly')
      .replace(/indicate/gi, 'show')
      .replace(/obtain/gi, 'get');
  }

  if (level === 'advanced') {
    return response
      .replace(/\buses\b/gi, 'employs')
      .replace(/\bshows\b/gi, 'demonstrates')
      .replace(/\bhelps\b/gi, 'facilitates')
      .replace(/\bso\b\s/gi, 'consequently ')
      .replace(/\balso\b\s/gi, 'furthermore ')
      .replace(/\bbut\b\s/gi, 'nevertheless ')
      .replace(/important/gi, 'significant')
      .replace(/basic/gi, 'fundamental')
      .replace(/includes/gi, 'encompasses')
      .replace(/\babout\b\s/gi, 'approximately ')
      .replace(/mainly/gi, 'primarily');
  }

  return response;
}
