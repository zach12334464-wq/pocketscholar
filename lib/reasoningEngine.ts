import AsyncStorage from '@react-native-async-storage/async-storage';
import type { StoredChatMessage } from './chatHistory';
import { getConversationPackResponse } from './conversationPack';
import type { LogicQuestionType } from './logicEngine';
import { augmentReasoningResponse, getLogicGreeting } from './logicEngine';
import { enhanceResponseWithMemory, getMemoryGreeting, type Achievement } from './memoryEngine';
import { collectResponseSentences, rewriteAsNaturalResponse, searchOfflineKnowledge, type OfflineKnowledgeMatch } from './offlineContent';
import { requestOnlineAi } from './ai';
import { SUBJECT_CATALOG } from './subjectPacks';

export type QuestionType =
  | 'definition'
  | 'explanation'
  | 'example'
  | 'comparison'
  | 'formula'
  | 'list'
  | 'summary'
  | 'keyFacts'
  | 'quiz'
  | 'simplify'
  | 'why'
  | 'howTo'
  | 'history'
  | 'importance'
  | 'relationship'
  | 'helpMe'
  | 'revision'
  | 'opinion'
  | 'moreDetail'
  | 'realWorld'
  | 'followUp'
  | 'conversation'
  | 'unknown';

export type ConfidenceLevel = 'HIGH' | 'MEDIUM' | 'LOW';

type MemoryQuestion = {
  question: string;
  topic: string;
  subject: string;
  type: QuestionType;
  confidence: ConfidenceLevel;
  createdAt: string;
};

type LowConfidenceTopic = {
  count: number;
  subject: string;
  lastAskedAt: string;
};

type ReasoningMemory = {
  topicCounts: Record<string, number>;
  questionTypeCounts: Partial<Record<QuestionType, number>>;
  lowConfidenceTopics: Record<string, LowConfidenceTopic>;
  recentQuestions: MemoryQuestion[];
};

type TopicExtraction = {
  topic: string;
  subject: string;
  comparisonTopics: string[];
};

type ReasoningContext = {
  messages: StoredChatMessage[];
  allowOnlineFallback: boolean;
};

type ReasoningResult = {
  text: string;
  type: QuestionType;
  topic: string;
  subject: string;
  confidence: ConfidenceLevel;
  usedOnlineFallback: boolean;
  unlockedAchievements: Achievement[];
  sourceSentences: string[];
};

const REASONING_MEMORY_KEY = 'reasoning_memory';
const KNOWLEDGE_SOURCE_LABEL = 'PocketScholar Knowledge Base';
const DEFAULT_TOPIC = 'this topic';
const DEFAULT_SUBJECT = 'General Science';

const SUBJECT_KEYWORDS = SUBJECT_CATALOG.map((subject) => ({
  label: subject.label,
  keywords: new Set(
    [subject.label, subject.id, ...subject.topics, ...subject.advancedTopics]
      .join(' ')
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((value) => value.length > 2)
  ),
  relatedTopics: [...subject.topics, ...subject.advancedTopics],
}));

const FOLLOW_UP_PATTERNS = [
  /\b(that|it|this|those|these)\b/i,
  /\b(more|continue|go on|next part|tell me more|and then)\b/i,
  /\b(explain that|expand on that|break that down)\b/i,
];

const CONVERSATION_PATTERNS = [
  /^(hi|hello|hey|yo|good morning|good afternoon|good evening)\b/i,
  /\b(bye|goodbye|thanks|thank you|how are you|what's up|whats up)\b/i,
  /\b(joke|motivate me|encourage me|are you there|who are you)\b/i,
];

const QUESTION_PATTERNS: Array<{ pattern: string[]; type: QuestionType }> = [
  { pattern: ['what is', 'what are', 'define', 'meaning of', 'what does', 'what do you mean by'], type: 'definition' },
  { pattern: ['how does', 'how do', 'explain', 'how is', 'how are', 'tell me about', 'describe'], type: 'explanation' },
  { pattern: ['give me an example', 'show me an example', 'example of', 'examples of', 'for instance', 'such as'], type: 'example' },
  { pattern: ['difference between', 'compare', 'versus', 'vs', 'similarities between', 'what is the difference', 'how is x different from'], type: 'comparison' },
  { pattern: ['formula for', 'equation for', 'how do you calculate', 'how do i calculate', 'what is the formula', 'calculate', 'solve for'], type: 'formula' },
  { pattern: ['list', 'what are the types', 'types of', 'kinds of', 'name the', 'what are the main', 'give me a list'], type: 'list' },
  { pattern: ['summarize', 'summary of', 'overview of', 'brief explanation', 'in short', 'tldr', 'give me a quick'], type: 'summary' },
  { pattern: ['key facts', 'important facts', 'main points', 'key points', 'what should i know', 'important things about'], type: 'keyFacts' },
  { pattern: ['quiz me', 'test me', 'ask me questions', 'give me a quiz', 'test my knowledge', 'practice questions'], type: 'quiz' },
  { pattern: ['explain simply', 'explain like im', 'simple explanation', 'in simple terms', 'easy explanation', 'for beginners', 'layman terms', 'dumb it down'], type: 'simplify' },
  { pattern: ['why is', 'why are', 'why does', 'why do', 'what causes', 'reason for', 'why did'], type: 'why' },
  { pattern: ['how to', 'how can i', 'steps to', 'process of', 'procedure for', 'method for', 'way to'], type: 'howTo' },
  { pattern: ['when did', 'when was', 'history of', 'origin of', 'who discovered', 'who invented', 'who was'], type: 'history' },
  { pattern: ['why is it important', 'importance of', 'why does it matter', 'significance of', 'why should i know', 'what is the point of'], type: 'importance' },
  { pattern: ['how is x related to', 'relationship between', 'connection between', 'how does x affect', 'what is the link between'], type: 'relationship' },
  { pattern: ['help me solve', 'i need help with', 'i dont understand', 'i am confused about', 'can you help me with', 'struggling with'], type: 'helpMe' },
  { pattern: ['remind me', 'what did we cover', 'what have i learned', 'review', 'recap', 'go over'], type: 'revision' },
  { pattern: ['do you think', 'what do you think', 'in your opinion', 'would you say'], type: 'opinion' },
  { pattern: ['tell me more', 'more detail', 'elaborate', 'expand on', 'go deeper', 'more information'], type: 'moreDetail' },
  { pattern: ['real world', 'real life', 'practical use', 'where is this used', 'application of', 'used in real life'], type: 'realWorld' },
];

function normalizeText(value: string) {
  return value.trim().toLowerCase();
}

function splitKeywords(value: string) {
  return normalizeText(value)
    .split(/[^a-z0-9]+/)
    .map((part) => part.trim())
    .filter((part) => part.length > 2);
}

function sentenceSplit(text: string) {
  return text
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?])\s+/)
    .map((sentence) => sentence.trim())
    .filter(Boolean);
}

function firstSentence(text: string) {
  return sentenceSplit(text)[0] ?? text.replace(/\s+/g, ' ').trim();
}

function takeSentences(text: string, count: number) {
  return sentenceSplit(text).slice(0, count).join(' ');
}

function titleCase(value: string) {
  return value
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

function cleanTopic(topic: string) {
  return topic.replace(/^[\s:,-]+|[\s?.!,:;-]+$/g, '').trim();
}

function extractAfterPattern(question: string, patterns: RegExp[]) {
  for (const pattern of patterns) {
    const match = question.match(pattern);
    if (match?.[1]) {
      return cleanTopic(match[1]);
    }
  }

  return '';
}

function getLastUserQuestion(messages: StoredChatMessage[]) {
  return [...messages].reverse().find((message) => message.role === 'user')?.text ?? '';
}

function getLastAssistantReply(messages: StoredChatMessage[]) {
  return [...messages].reverse().find((message) => message.role === 'ai')?.text ?? '';
}

export function inferQuestionType(question: string, messages: StoredChatMessage[]): QuestionType {
  const normalized = normalizeText(question);

  if (!normalized) return 'unknown';
  if (CONVERSATION_PATTERNS.some((pattern) => pattern.test(normalized))) return 'conversation';
  if (FOLLOW_UP_PATTERNS.some((pattern) => pattern.test(normalized)) && normalized.split(/\s+/).length <= 10) return 'followUp';

  for (const definition of QUESTION_PATTERNS) {
    if (definition.pattern.some((entry) => normalized.includes(entry))) {
      return definition.type;
    }
  }

  if (messages.length > 0 && normalized.split(/\s+/).length <= 6) {
    return 'followUp';
  }

  return 'unknown';
}

function extractComparisonTopics(question: string) {
  const patterns = [
    /compare\s+(.+?)\s+and\s+(.+)/i,
    /difference between\s+(.+?)\s+and\s+(.+)/i,
    /distinguish between\s+(.+?)\s+and\s+(.+)/i,
  ];

  for (const pattern of patterns) {
    const match = question.match(pattern);
    if (match?.[1] && match?.[2]) {
      return [cleanTopic(match[1]), cleanTopic(match[2])].filter(Boolean);
    }
  }

  return [];
}

function extractRelationshipTopics(question: string) {
  const patterns = [
    /relationship between\s+(.+?)\s+and\s+(.+)/i,
    /connection between\s+(.+?)\s+and\s+(.+)/i,
    /link between\s+(.+?)\s+and\s+(.+)/i,
    /how does\s+(.+?)\s+affect\s+(.+)/i,
  ];

  for (const pattern of patterns) {
    const match = question.match(pattern);
    if (match?.[1] && match?.[2]) {
      return [cleanTopic(match[1]), cleanTopic(match[2])].filter(Boolean);
    }
  }

  return [];
}

function detectSubject(question: string, topic: string, fallbackSubject?: string) {
  const keywords = splitKeywords(`${question} ${topic}`);
  let best = { label: fallbackSubject ?? DEFAULT_SUBJECT, score: 0 };

  for (const subject of SUBJECT_KEYWORDS) {
    let score = 0;
    for (const keyword of keywords) {
      if (subject.keywords.has(keyword)) {
        score += 1;
      }
    }

    if (score > best.score) {
      best = { label: subject.label, score };
    }
  }

  return best.label;
}

function extractTopic(question: string, type: QuestionType, messages: StoredChatMessage[]): TopicExtraction {
  const comparisonTopics = type === 'comparison' ? extractComparisonTopics(question) : type === 'relationship' ? extractRelationshipTopics(question) : [];

  let topic = '';

  if (comparisonTopics.length === 2) {
    topic = comparisonTopics.join(' and ');
  } else if (type === 'formula') {
    topic = extractAfterPattern(question, [/(?:formula|equation)\s+for\s+(.+)/i, /(.+?)\s+(?:formula|equation)$/i]);
  } else if (type === 'definition') {
    topic = extractAfterPattern(question, [/(?:what is|who is|define|meaning of)\s+(.+)/i]);
  } else if (type === 'explanation') {
    topic = extractAfterPattern(question, [/(?:explain|how does|how do|why does|why do)\s+(.+)/i]);
  } else if (type === 'example') {
    topic = extractAfterPattern(question, [/(?:example of|examples of|give me an example of|show me an example of)\s+(.+)/i]);
  } else if (type === 'list') {
    topic = extractAfterPattern(question, [/(?:types of|kinds of|list(?: the)?|what are the)\s+(.+)/i]);
  } else if (type === 'summary') {
    topic = extractAfterPattern(question, [/(?:summarize|summary of|overview of)\s+(.+)/i]);
  } else if (type === 'keyFacts') {
    topic = extractAfterPattern(question, [/(?:key facts about|important points of|facts about)\s+(.+)/i]);
  } else if (type === 'quiz') {
    topic = extractAfterPattern(question, [/(?:quiz me on|test me on|ask me questions about)\s+(.+)/i]);
  } else if (type === 'simplify') {
    topic = extractAfterPattern(question, [/(?:explain simply|simplify|make .* simple)\s+(.+)/i]);
  } else if (type === 'why') {
    topic = extractAfterPattern(question, [/(?:why is|why are|why does|why do|what causes|reason for|why did)\s+(.+)/i]);
  } else if (type === 'howTo') {
    topic = extractAfterPattern(question, [/(?:how to|how can i|steps to|process of|procedure for|method for|way to)\s+(.+)/i]);
  } else if (type === 'history') {
    topic = extractAfterPattern(question, [/(?:when did|when was|history of|origin of|who discovered|who invented|who was)\s+(.+)/i]);
  } else if (type === 'importance') {
    topic = extractAfterPattern(question, [/(?:why is it important|importance of|why does it matter|significance of|why should i know|what is the point of)\s+(.+)/i]);
  } else if (type === 'relationship') {
    topic = comparisonTopics.join(' and ');
  } else if (type === 'helpMe') {
    topic = extractAfterPattern(question, [/(?:help me solve|i need help with|i dont understand|i am confused about|can you help me with|struggling with)\s+(.+)/i]);
  } else if (type === 'opinion') {
    topic = extractAfterPattern(question, [/(?:do you think|what do you think|in your opinion|would you say)\s+(.+)/i]);
  } else if (type === 'moreDetail') {
    topic = cleanTopic(getLastUserQuestion(messages)) || extractAfterPattern(question, [/(?:tell me more|more detail|elaborate|expand on|go deeper|more information)\s+(.+)/i]);
  } else if (type === 'realWorld') {
    topic = extractAfterPattern(question, [/(?:real world|real life|practical use|where is this used|application of|used in real life)\s+(.+)/i]);
  } else if (type === 'revision') {
    topic = cleanTopic(getLastUserQuestion(messages));
  }

  if (!topic && type === 'followUp') {
    topic = cleanTopic(getLastUserQuestion(messages));
  }

  if (!topic) {
    topic = cleanTopic(question);
    topic = topic
      .replace(/\b(what is|who is|define|explain|compare|difference between|formula for|equation for|list|summary of|summarize|quiz me on|test me on|explain simply|simplify)\b/gi, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  if (!topic) {
    topic = DEFAULT_TOPIC;
  }

  const subject = detectSubject(question, topic);
  return { topic, subject, comparisonTopics };
}

function assessConfidence(matches: OfflineKnowledgeMatch[]) {
  if (matches.length === 0) return 'LOW' as const;
  if (matches[0]?.score >= 10 && (matches[0].sections?.length || matches[0].keyFacts?.length || matches.length > 1)) {
    return 'HIGH' as const;
  }
  return 'MEDIUM' as const;
}

function pickRelatedTopic(subject: string, topic: string) {
  const subjectEntry = SUBJECT_KEYWORDS.find((entry) => entry.label === subject);
  if (!subjectEntry) return '';

  const normalizedTopic = normalizeText(topic);
  return (
    subjectEntry.relatedTopics.find((candidate) => normalizeText(candidate) !== normalizedTopic && !normalizeText(candidate).includes(normalizedTopic)) ?? ''
  );
}

function buildFooter(relatedTopic?: string) {
  return buildResponseTail(relatedTopic);
}

function cleanSourceLabel(text: string) {
  return text
    .replace(/^\s*(overview|lesson|detailed reference)\s*:?\s*/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function sanitizeSectionHeading(heading: string) {
  const cleaned = cleanSourceLabel(heading);
  return /^(overview|lesson|detailed reference)$/i.test(cleaned) ? '' : cleaned;
}

function buildResponseTail(relatedTopic?: string) {
  return relatedTopic ? `Want me to also explain ${relatedTopic}?` : 'Want me to go deeper on any part of this?';
}

function limitParagraphs(text: string, maxParagraphs = 4) {
  const blocks = text
    .split(/\n\s*\n/)
    .map((block) => block.trim())
    .filter(Boolean);

  if (blocks.length <= maxParagraphs) {
    return blocks.join('\n\n');
  }

  const limited = blocks.slice(0, maxParagraphs);
  limited[limited.length - 1] = 'Want me to go deeper on any part of this?';
  return limited.join('\n\n');
}

function sanitizeFinalResponse(text: string) {
  const cleaned = text
    .split('\n')
    .map((line) => line.trimEnd())
    .filter((line) => {
      const trimmed = line.trim();
      if (!trimmed) return true;
      if (/^##+\s*/i.test(trimmed) || /^##\s*Step\b/i.test(trimmed)) return false;
      if (/(Understanding the Query|Responding Appropriately|Making Connections|Providing Relevant Information)/i.test(trimmed)) return false;
      if (/^(overview|lesson|detailed reference)\s*:?\s*$/i.test(trimmed)) return false;
      if (trimmed.includes(KNOWLEDGE_SOURCE_LABEL) || /you might also want to explore/i.test(trimmed)) return false;
      if (/^[^\w\s]{8,}$/u.test(trimmed)) return false;
      if (/^(here is|let me|i will|i'll)\b.*\b(explain|do|walk|break down|show|help)\b/i.test(trimmed)) return false;
      return true;
    })
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return limitParagraphs(cleaned);
}

function gatherSupportingText(match?: OfflineKnowledgeMatch) {
  if (!match) return '';
  const sectionText = (match.sections ?? [])
    .slice(0, 3)
    .map((section) => cleanSourceLabel(section.content))
    .join(' ');
  return [match.summary, sectionText, match.passage].map((item) => cleanSourceLabel(item ?? '')).filter(Boolean).join(' ');
}

function createFallbackMatch(topic: string, subject: string): OfflineKnowledgeMatch {
  return {
    packId: 'fallback',
    packLabel: subject,
    topicTitle: titleCase(topic),
    passage: `${titleCase(topic)} is part of ${subject}.`,
    score: 1,
    summary: `${titleCase(topic)} is part of ${subject}.`,
    sections: [],
    keyFacts: [],
    sources: [KNOWLEDGE_SOURCE_LABEL],
  };
}

function buildDefinition(topic: string, match: OfflineKnowledgeMatch, relatedTopic: string) {
  const definition = firstSentence(match.summary || match.passage || `${titleCase(topic)} is an important topic.`);
  const leadLine = normalizeText(definition).startsWith(normalizeText(titleCase(topic)))
    ? definition.replace(/\.$/, '.')
    : `${titleCase(topic)} is ${definition.replace(/\.$/, '')}.`;
  const support = sentenceSplit(gatherSupportingText(match))
    .filter((sentence) => normalizeText(sentence) !== normalizeText(definition))
    .slice(0, 3)
    .join(' ');
  const facts = (match.keyFacts ?? []).slice(0, 3);

  return [
    leadLine,
    support,
    'Key Facts:',
    ...(facts.length > 0 ? facts.map((fact) => `- ${cleanSourceLabel(fact)}`) : ['- This topic appears in your downloaded study content.']),
    '',
    buildResponseTail(relatedTopic),
  ]
    .filter(Boolean)
    .join('\n\n');
}

function buildExplanation(topic: string, match: OfflineKnowledgeMatch, relatedTopic: string) {
  const intro = firstSentence(cleanSourceLabel(match.summary || match.passage));
  const keyPoints = (match.sections ?? [])
    .slice(0, 3)
    .map((section) => {
      const heading = sanitizeSectionHeading(section.heading);
      const content = takeSentences(cleanSourceLabel(section.content), 2);
      return heading ? `${heading}: ${content}` : content;
    })
    .filter(Boolean);
  const conclusion = firstSentence(cleanSourceLabel(match.passage || match.summary || `${titleCase(topic)} is an important part of ${match.packLabel}.`));

  return [
    intro,
    ...keyPoints,
    conclusion,
    '',
    buildResponseTail(relatedTopic),
  ]
    .filter(Boolean)
    .join('\n\n');
}

function buildExamples(topic: string, matches: OfflineKnowledgeMatch[], relatedTopic: string) {
  const exampleSentences = matches
    .flatMap((match) => sentenceSplit(gatherSupportingText(match)))
    .filter((sentence) => /\b(for example|for instance|such as|instance)\b/i.test(sentence))
    .slice(0, 5);

  const fallbackExamples = matches
    .slice(0, 3)
    .map((match, index) => `- Example ${index + 1}: ${firstSentence(match.passage || match.summary || match.topicTitle)}`)
    .slice(0, 3);

  return [
    `Examples of ${topic}:`,
    ...(exampleSentences.length > 0 ? exampleSentences.map((sentence) => `- ${sentence}`) : fallbackExamples),
    '',
    buildResponseTail(relatedTopic),
  ].join('\n');
}

function buildComparison(topicA: string, topicB: string, left: OfflineKnowledgeMatch | undefined, right: OfflineKnowledgeMatch | undefined, relatedTopic: string) {
  const leftPoints = [left?.summary, ...(left?.keyFacts ?? [])].filter(Boolean).slice(0, 2);
  const rightPoints = [right?.summary, ...(right?.keyFacts ?? [])].filter(Boolean).slice(0, 2);
  const sharedWords = splitKeywords(`${left?.summary ?? ''} ${(left?.keyFacts ?? []).join(' ')}`
    )
    .filter((word) => splitKeywords(`${right?.summary ?? ''} ${(right?.keyFacts ?? []).join(' ')}`).includes(word))
    .slice(0, 3);
  const mainDifference = firstSentence(left?.summary || left?.passage || `${titleCase(topicA)} has a different role from ${titleCase(topicB)}.`);

  return [
    `Comparing ${topicA} and ${topicB}:`,
    `[${titleCase(topicA)}]:\n${(leftPoints.length > 0 ? leftPoints : ['No detailed local points found.']).map((point) => `- ${point}`).join('\n')}`,
    `[${titleCase(topicB)}]:\n${(rightPoints.length > 0 ? rightPoints : ['No detailed local points found.']).map((point) => `- ${point}`).join('\n')}`,
    `Similarities:\n- ${sharedWords.length > 0 ? `Both are linked through ${sharedWords.join(', ')}.` : 'Both belong to the same broader study area.'}`,
    `Key Difference:\n${mainDifference}`,
    '',
    buildResponseTail(relatedTopic),
  ].join('\n\n');
}

function extractFormulaText(match?: OfflineKnowledgeMatch) {
  if (!match) return '';
  const text = gatherSupportingText(match);
  const explicitFormula = text.match(/[A-Za-z][A-Za-z0-9_ ]*\s*=\s*[^.\n]+/);
  if (explicitFormula) {
    return explicitFormula[0].trim();
  }

  const keywordFormula = sentenceSplit(text).find((sentence) => /\b(formula|equation|equals)\b/i.test(sentence));
  return keywordFormula ?? '';
}

function buildFormula(topic: string, match: OfflineKnowledgeMatch, relatedTopic: string) {
  const formula = extractFormulaText(match) || `No exact expression was found for ${topic} in your downloaded packs.`;
  const variables = Array.from(new Set((formula.match(/[A-Za-z]+/g) ?? []).filter((item) => item.length <= 3))).slice(0, 4);
  const variableLines = variables.length > 0 ? variables.map((item) => `- ${item} = variable used in the formula`) : ['- Use the downloaded subject pack for a fuller variable breakdown.'];
  const example =
    sentenceSplit(gatherSupportingText(match)).find((sentence) => /\b(example|if|when)\b/i.test(sentence)) ??
    firstSentence(match.passage || match.summary || `Use your ${match.packLabel} pack for a worked example.`);

  return [
    `Formula for ${topic}:`,
    formula,
    'What each part means:',
    ...variableLines,
    '',
    'Example:',
    example,
    '',
    buildResponseTail(relatedTopic),
  ].join('\n');
}

function buildList(topic: string, match: OfflineKnowledgeMatch, relatedTopic: string) {
  const bullets = [
    ...(match.keyFacts ?? []).map((fact) => cleanSourceLabel(fact)),
    ...(match.sections ?? []).map((section) => sanitizeSectionHeading(section.heading)),
  ].filter(Boolean).slice(0, 6);

  return [
    `${titleCase(topic)} includes:`,
    ...(bullets.length > 0 ? bullets.map((item) => `- ${item}`) : ['- No detailed list was found in your downloaded packs.']),
    '',
    buildResponseTail(relatedTopic),
  ].join('\n');
}

function buildSummary(topic: string, match: OfflineKnowledgeMatch, relatedTopic: string) {
  return [cleanSourceLabel(match.summary || takeSentences(gatherSupportingText(match), 3)), '', buildResponseTail(relatedTopic)].join('\n\n');
}

function buildKeyFacts(topic: string, match: OfflineKnowledgeMatch, relatedTopic: string) {
  const facts = (match.keyFacts ?? sentenceSplit(gatherSupportingText(match))).map((fact) => cleanSourceLabel(fact)).slice(0, 5);
  return [
    ...(facts.length > 0 ? facts.map((fact) => `- ${fact}`) : ['- No key facts were found in your downloaded packs.']),
    '',
    buildResponseTail(relatedTopic),
  ].join('\n');
}

function buildQuiz(topic: string, match: OfflineKnowledgeMatch, relatedTopic: string) {
  const facts = (match.keyFacts ?? sentenceSplit(gatherSupportingText(match))).slice(0, 5);
  const questions = facts.slice(0, 5).map((fact, index) => `Q${index + 1}: What should you remember about ${topic}?\n<tap to reveal> ${fact}`);

  return [`Quiz on ${topic}:`, ...questions, '', buildResponseTail(relatedTopic)].join('\n\n');
}

function simplifySentence(sentence: string) {
  return sentence
    .replace(/\bphotosynthesis\b/gi, 'plant food making')
    .replace(/\brespiration\b/gi, 'energy release')
    .replace(/\bequation\b/gi, 'math rule')
    .replace(/\bapproximately\b/gi, 'about')
    .replace(/\btherefore\b/gi, 'so')
    .replace(/\bhowever\b/gi, 'but')
    .replace(/\s+/g, ' ')
    .trim();
}

function shortenSentence(sentence: string) {
  const words = simplifySentence(sentence).split(/\s+/);
  return words.slice(0, 15).join(' ').replace(/[,:;]$/, '') + (words.length > 15 ? '.' : '');
}

function buildSimplified(topic: string, match: OfflineKnowledgeMatch, relatedTopic: string) {
  const lines = sentenceSplit(gatherSupportingText(match))
    .slice(0, 5)
    .map(shortenSentence)
    .filter(Boolean);

  return [...lines, '', buildResponseTail(relatedTopic)].join('\n\n');
}

function buildFollowUp(topic: string, match: OfflineKnowledgeMatch | undefined, messages: StoredChatMessage[], relatedTopic: string) {
  const lastAnswer = getLastAssistantReply(messages);
  const followUpIntro = lastAnswer ? `Continuing from the last answer about ${topic}:` : `Here is more about ${topic}:`;
  const extra = match ? takeSentences(gatherSupportingText(match), 3) : lastAnswer || `I do not have extra detail for ${topic} yet.`;

  return [followUpIntro, extra, '', buildResponseTail(relatedTopic)].join('\n\n');
}

function buildWhy(topic: string, match: OfflineKnowledgeMatch, relatedTopic: string) {
  const sentences = sentenceSplit(gatherSupportingText(match));
  const reason =
    sentences.find((sentence) => /\b(because|causes|caused by|due to|leads to|results in)\b/i.test(sentence)) ??
    firstSentence(match.summary || match.passage || `${titleCase(topic)} happens because of related causes.`);

  const effect = sentences.find((sentence) => sentence !== reason) ?? firstSentence(match.passage || match.summary || '');
  return [`The reason ${topic} happens is ${reason.replace(/\.$/, '')}.`, effect, '', buildResponseTail(relatedTopic)].filter(Boolean).join('\n\n');
}

function buildHowTo(topic: string, match: OfflineKnowledgeMatch, relatedTopic: string) {
  const steps = sentenceSplit(gatherSupportingText(match)).slice(0, 4);
  const numbered = (steps.length > 0 ? steps : [`Start with the main idea of ${topic}.`, `Follow the process carefully.`, `Check the result at the end.`]).map(
    (step, index) => `Step ${index + 1}: ${step}`
  );

  return [...numbered, '', `That is the basic process for ${topic}.`, '', buildResponseTail(relatedTopic)].join('\n\n');
}

function buildHistory(topic: string, match: OfflineKnowledgeMatch, relatedTopic: string) {
  const timeline = sentenceSplit(gatherSupportingText(match))
    .filter((sentence) => /\b\d{3,4}\b|\b(discovered|invented|origin|began|started|developed|founded)\b/i.test(sentence))
    .slice(0, 4);

  return [`Here is the history of ${topic}:`, ...(timeline.length > 0 ? timeline : [takeSentences(gatherSupportingText(match), 3)]), '', buildResponseTail(relatedTopic)].join('\n\n');
}

function buildImportance(topic: string, match: OfflineKnowledgeMatch, relatedTopic: string) {
  const reasons = sentenceSplit(gatherSupportingText(match))
    .filter((sentence) => /\b(important|matters|useful|helps|significant|benefit|impact)\b/i.test(sentence))
    .slice(0, 4);

  return [`Here is why ${topic} matters:`, ...(reasons.length > 0 ? reasons.map((reason) => `- ${reason}`) : [`- ${takeSentences(gatherSupportingText(match), 2)}`]), '', buildResponseTail(relatedTopic)].join('\n');
}

function buildRelationship(topicA: string, topicB: string, left: OfflineKnowledgeMatch | undefined, right: OfflineKnowledgeMatch | undefined, relatedTopic: string) {
  const leftText = gatherSupportingText(left);
  const rightText = gatherSupportingText(right);
  const connection = firstSentence(`${leftText} ${rightText}`) || `${titleCase(topicA)} and ${titleCase(topicB)} are connected in your study material.`;

  return [
    `Here is how ${topicA} and ${topicB} are connected:`,
    connection,
    left ? `About ${topicA}: ${firstSentence(leftText)}` : '',
    right ? `About ${topicB}: ${firstSentence(rightText)}` : '',
    '',
    buildResponseTail(relatedTopic),
  ]
    .filter(Boolean)
    .join('\n\n');
}

function buildHelpMe(topic: string, match: OfflineKnowledgeMatch, relatedTopic: string) {
  const simple = buildSimplified(topic, match, relatedTopic).split('\n\n')[0] ?? firstSentence(gatherSupportingText(match));
  const example = sentenceSplit(gatherSupportingText(match)).find((sentence) => /\b(example|for example|such as)\b/i.test(sentence)) ?? firstSentence(match.passage || match.summary || '');

  return ['No worries, let me break this down for you.', simple, example, '', buildResponseTail(relatedTopic)].filter(Boolean).join('\n\n');
}

async function buildRevision(relatedTopic: string) {
  const memory = await readMemory();
  const recap = memory.recentQuestions
    .slice(0, 3)
    .map((entry) => `- ${titleCase(entry.topic)}: ${entry.type} question in ${entry.subject}.`)
    .filter(Boolean);

  return ['Here is what we have covered so far:', ...(recap.length > 0 ? recap : ['- We have not covered much yet in this session.']), '', buildResponseTail(relatedTopic)].join('\n');
}

function buildOpinion(topic: string, match: OfflineKnowledgeMatch, relatedTopic: string) {
  return [
    `I do not have personal opinions but here is what the research says about ${topic}:`,
    takeSentences(gatherSupportingText(match), 3),
    '',
    buildResponseTail(relatedTopic),
  ].join('\n\n');
}

function buildMoreDetail(topic: string, match: OfflineKnowledgeMatch | undefined, messages: StoredChatMessage[], relatedTopic: string) {
  const priorAnswer = getLastAssistantReply(messages) ?? '';
  const extraSentences = sentenceSplit(gatherSupportingText(match))
    .filter((sentence) => !priorAnswer.includes(sentence))
    .slice(0, 4);

  return [`Here is more detail on ${topic}:`, ...(extraSentences.length > 0 ? extraSentences : [takeSentences(gatherSupportingText(match), 3)]), '', buildResponseTail(relatedTopic)].join('\n\n');
}

function buildRealWorld(topic: string, match: OfflineKnowledgeMatch, relatedTopic: string) {
  const uses = sentenceSplit(gatherSupportingText(match))
    .filter((sentence) => /\b(used in|application|example in|real world|industry|everyday)\b/i.test(sentence))
    .slice(0, 4);

  return [`Here is how ${topic} is used in real life:`, ...(uses.length > 0 ? uses : [takeSentences(gatherSupportingText(match), 3)]), '', buildResponseTail(relatedTopic)].join('\n\n');
}

function buildMediumNotice(subject: string) {
  return `My knowledge on this topic is limited. Download the ${subject} pack from Library for more complete information.`;
}

function buildLowConfidenceMessage(topic: string, subject: string, repeatedGap: boolean) {
  const base = `I could not find enough information about ${topic} in your downloaded packs. Go to Library and download the ${subject} pack to get answers about this.`;
  if (!repeatedGap) {
    return base;
  }

  return `${base}\n\nYou have asked about ${topic} several times but I keep finding limited information. Downloading the ${subject} pack will help.`;
}

function mapQuestionTypeForEnhancers(type: QuestionType): LogicQuestionType {
  switch (type) {
    case 'why':
    case 'howTo':
    case 'history':
    case 'importance':
    case 'relationship':
    case 'helpMe':
    case 'opinion':
    case 'realWorld':
      return 'explanation';
    case 'revision':
    case 'moreDetail':
      return 'followUp';
    default:
      return type;
  }
}

async function readMemory(): Promise<ReasoningMemory> {
  const raw = await AsyncStorage.getItem(REASONING_MEMORY_KEY);
  if (!raw) {
    return { topicCounts: {}, questionTypeCounts: {}, lowConfidenceTopics: {}, recentQuestions: [] };
  }

  try {
    const parsed = JSON.parse(raw) as Partial<ReasoningMemory>;
    return {
      topicCounts: parsed.topicCounts ?? {},
      questionTypeCounts: parsed.questionTypeCounts ?? {},
      lowConfidenceTopics: parsed.lowConfidenceTopics ?? {},
      recentQuestions: Array.isArray(parsed.recentQuestions) ? parsed.recentQuestions : [],
    };
  } catch {
    return { topicCounts: {}, questionTypeCounts: {}, lowConfidenceTopics: {}, recentQuestions: [] };
  }
}

async function writeMemory(memory: ReasoningMemory) {
  await AsyncStorage.setItem(REASONING_MEMORY_KEY, JSON.stringify(memory));
}

async function updateReasoningMemory(entry: MemoryQuestion) {
  const memory = await readMemory();
  const normalizedTopic = normalizeText(entry.topic);

  memory.topicCounts[normalizedTopic] = (memory.topicCounts[normalizedTopic] ?? 0) + 1;
  memory.questionTypeCounts[entry.type] = (memory.questionTypeCounts[entry.type] ?? 0) + 1;

  if (entry.confidence === 'LOW') {
    const existing = memory.lowConfidenceTopics[normalizedTopic];
    memory.lowConfidenceTopics[normalizedTopic] = {
      count: (existing?.count ?? 0) + 1,
      subject: entry.subject,
      lastAskedAt: entry.createdAt,
    };
  }

  memory.recentQuestions = [entry, ...memory.recentQuestions].slice(0, 10);
  await writeMemory(memory);
  return memory;
}

async function formatOnlineFallback(question: string, type: QuestionType, topic: string, subject: string, relatedTopic: string) {
  const typeGuidance: Partial<Record<QuestionType, string>> = {
    howTo: 'Format as Step 1, Step 2, and so on, then end with a short closing sentence.',
    importance: 'Lead with why it matters and use bullet points for the main reasons.',
    relationship: 'Explain the connection between both topics clearly.',
    opinion: 'Do not present personal opinions. Say you do not have personal opinions, then summarize the evidence.',
    revision: 'Give a short recap with bullet points.',
    realWorld: 'Focus on real-life uses and practical applications.',
    helpMe: 'Use extra gentle wording and keep the explanation very simple.',
    history: 'Present the answer in chronological order when possible.',
  };
  const prompt = [
    'You are PocketScholar, a friendly study assistant for high school students. Always respond directly and naturally. Never show your thinking steps or reasoning process. Never explain what you are about to do - just do it. Keep responses clear, friendly and easy to understand for a high school student. If the question is casual conversation respond briefly and warmly. If the question is about a study topic give a clear helpful explanation.',
    `Question type: ${type}`,
    `Detected topic: ${topic}`,
    `Detected subject: ${subject}`,
    `Recommended related topic: ${relatedTopic || 'another topic from the same subject'}`,
    typeGuidance[type] ?? 'Match the response format naturally to the question type.',
  ]
    .filter(Boolean)
    .join('\n');

  return requestOnlineAi(
    [
      { role: 'system', content: prompt },
      { role: 'user', content: question },
    ],
    900
  );
}

async function shapeOfflineAnswer(
  type: QuestionType,
  extraction: TopicExtraction,
  matches: OfflineKnowledgeMatch[],
  messages: StoredChatMessage[]
) {
  const relatedTopic = pickRelatedTopic(extraction.subject, extraction.topic);
  const primaryMatch = matches[0] ?? createFallbackMatch(extraction.topic, extraction.subject);

  switch (type) {
    case 'definition':
      return buildDefinition(extraction.topic, primaryMatch, relatedTopic);
    case 'explanation':
    case 'unknown':
      return buildExplanation(extraction.topic, primaryMatch, relatedTopic);
    case 'example':
      return buildExamples(extraction.topic, matches, relatedTopic);
    case 'comparison':
      return buildComparison(extraction.comparisonTopics[0] ?? extraction.topic, extraction.comparisonTopics[1] ?? 'the second topic', matches[0], matches[1], relatedTopic);
    case 'formula':
      return buildFormula(extraction.topic, primaryMatch, relatedTopic);
    case 'list':
      return buildList(extraction.topic, primaryMatch, relatedTopic);
    case 'summary':
      return buildSummary(extraction.topic, primaryMatch, relatedTopic);
    case 'keyFacts':
      return buildKeyFacts(extraction.topic, primaryMatch, relatedTopic);
    case 'quiz':
      return buildQuiz(extraction.topic, primaryMatch, relatedTopic);
    case 'simplify':
      return buildSimplified(extraction.topic, primaryMatch, relatedTopic);
    case 'why':
      return buildWhy(extraction.topic, primaryMatch, relatedTopic);
    case 'howTo':
      return buildHowTo(extraction.topic, primaryMatch, relatedTopic);
    case 'history':
      return buildHistory(extraction.topic, primaryMatch, relatedTopic);
    case 'importance':
      return buildImportance(extraction.topic, primaryMatch, relatedTopic);
    case 'relationship':
      return buildRelationship(extraction.comparisonTopics[0] ?? extraction.topic, extraction.comparisonTopics[1] ?? 'the second topic', matches[0], matches[1], relatedTopic);
    case 'helpMe':
      return buildHelpMe(extraction.topic, primaryMatch, relatedTopic);
    case 'revision':
      return buildRevision(relatedTopic);
    case 'opinion':
      return buildOpinion(extraction.topic, primaryMatch, relatedTopic);
    case 'moreDetail':
      return buildMoreDetail(extraction.topic, primaryMatch, messages, relatedTopic);
    case 'realWorld':
      return buildRealWorld(extraction.topic, primaryMatch, relatedTopic);
    case 'followUp':
      return buildFollowUp(extraction.topic, primaryMatch, messages, relatedTopic);
    default:
      return buildExplanation(extraction.topic, primaryMatch, relatedTopic);
  }
}

function buildRewrittenOfflineBody(type: QuestionType, topic: string, matches: OfflineKnowledgeMatch[]) {
  const sourceSentences = collectResponseSentences(matches);
  const rewritten = rewriteAsNaturalResponse(sourceSentences, type, topic);

  return {
    sourceSentences,
    rewritten,
  };
}

export async function getReasoningGreeting() {
  const memoryGreeting = await getMemoryGreeting();
  if (memoryGreeting) {
    return memoryGreeting;
  }

  const predictedGreeting = await getLogicGreeting();
  if (predictedGreeting) {
    return predictedGreeting;
  }

  const memory = await readMemory();
  const lastStudy = memory.recentQuestions[0];

  if (lastStudy?.topic) {
    return `Welcome back! Last time you were studying ${lastStudy.topic}. Want to continue?`;
  }

  const topSubject = Object.entries(
    memory.recentQuestions.reduce<Record<string, number>>((result, item) => {
      result[item.subject] = (result[item.subject] ?? 0) + 1;
      return result;
    }, {})
  ).sort((a, b) => b[1] - a[1])[0]?.[0];

  if (topSubject) {
    return `Welcome back! You have been spending a lot of time in ${topSubject}. Ask anything when you are ready.`;
  }

  return 'Ask a study question and I will help using your downloaded PocketScholar content first.';
}

export async function processReasoningQuestion(question: string, context: ReasoningContext): Promise<ReasoningResult> {
  const recentMessages = context.messages.filter((message) => message.role !== 'system').slice(-10);
  const type = inferQuestionType(question, recentMessages);
  const enhancerType = mapQuestionTypeForEnhancers(type);
  const extraction = extractTopic(question, type, recentMessages);
  const createdAt = new Date().toISOString();

  if (type === 'conversation') {
    const conversation = getConversationPackResponse(question, recentMessages);
    const baseText = conversation.answer || 'Hello. What would you like to study today?';
    await updateReasoningMemory({
      question,
      topic: extraction.topic,
      subject: extraction.subject,
      type,
      confidence: 'HIGH',
      createdAt,
    });
    return {
      text: sanitizeFinalResponse(baseText),
      type,
      topic: extraction.topic,
      subject: extraction.subject,
      confidence: 'HIGH',
      usedOnlineFallback: false,
      unlockedAchievements: [],
      sourceSentences: sentenceSplit(baseText),
    };
  }

  const queries =
    (type === 'comparison' || type === 'relationship') && extraction.comparisonTopics.length === 2
      ? extraction.comparisonTopics
      : [type === 'followUp' ? `${getLastUserQuestion(recentMessages)} ${question}`.trim() : extraction.topic];

  const offlineResults = await Promise.all(queries.map((query) => searchOfflineKnowledge(query, recentMessages)));
  const directContextResponse = offlineResults.find((result) => result.directAnswer)?.directAnswer;
  const historyPrefix = offlineResults.find((result) => result.historyPrefix)?.historyPrefix ?? '';

  if (directContextResponse) {
    await updateReasoningMemory({
      question,
      topic: extraction.topic,
      subject: extraction.subject,
      type,
      confidence: 'HIGH',
      createdAt,
    });

    return {
      text: sanitizeFinalResponse(directContextResponse),
      type,
      topic: extraction.topic,
      subject: extraction.subject,
      confidence: 'HIGH',
      usedOnlineFallback: false,
      unlockedAchievements: [],
      sourceSentences: sentenceSplit(directContextResponse),
    };
  }

  const matches = offlineResults.flatMap((result) => result.matches).sort((a, b) => b.score - a.score).slice(0, 5);
  const { sourceSentences, rewritten } = buildRewrittenOfflineBody(type, extraction.topic, matches);
  const confidence = assessConfidence(matches);
  const relatedTopic = pickRelatedTopic(extraction.subject, extraction.topic);

  if (confidence === 'LOW' && context.allowOnlineFallback) {
    try {
      const onlineBaseText = await formatOnlineFallback(question, type, extraction.topic, extraction.subject, relatedTopic);
      if (!onlineBaseText.ok) {
        throw new Error(onlineBaseText.reason);
      }
      await updateReasoningMemory({
        question,
        topic: extraction.topic,
        subject: extraction.subject,
        type,
        confidence: 'HIGH',
        createdAt,
      });
      const onlineText = await augmentReasoningResponse({
        question,
        responseText: onlineBaseText.text,
        topic: extraction.topic,
        subject: extraction.subject,
        type: enhancerType,
        confidence: 'HIGH',
        messages: recentMessages,
      });
      const memoryEnhanced = await enhanceResponseWithMemory({
        question,
        responseText: onlineText,
        topic: extraction.topic,
        subject: extraction.subject,
        questionType: enhancerType,
        confidence: 'HIGH',
        messages: recentMessages,
      });
      return {
        text: sanitizeFinalResponse(memoryEnhanced.text),
        type,
        topic: extraction.topic,
        subject: extraction.subject,
        confidence: 'HIGH',
        usedOnlineFallback: true,
        unlockedAchievements: memoryEnhanced.unlockedAchievements,
        sourceSentences: sentenceSplit(memoryEnhanced.text),
      };
    } catch {
      // Fall through to the local low-confidence response.
    }
  }

  let text = '';
  if (confidence === 'LOW') {
    const memory = await updateReasoningMemory({
      question,
      topic: extraction.topic,
      subject: extraction.subject,
      type,
      confidence,
      createdAt,
    });
    const repeatedGap = (memory.lowConfidenceTopics[normalizeText(extraction.topic)]?.count ?? 0) >= 3;
    if (rewritten) {
      text = `I did not find a direct answer about ${extraction.topic} but here is something related that might help:\n\n${rewritten}\n\nFor the full answer go to Library and download the ${extraction.subject} pack.`;
    } else {
      text = `I do not have enough information about ${extraction.topic} in your current packs. Based on the topic this sounds like it relates to ${extraction.subject}. Download the ${extraction.subject} pack from Library and I will be able to answer this properly next time you ask.`;
      if (repeatedGap) {
        text = `${text}\n\nYou have asked about ${extraction.topic} more than once, so the best next step is downloading that pack and asking again.`;
      }
    }
  } else {
    text = rewritten || (await shapeOfflineAnswer(type, extraction, matches, recentMessages));
    if (confidence === 'MEDIUM') {
      text = `I have some information on ${extraction.topic} but I want to be upfront that my knowledge here might not be complete. Here is what I found:\n\n${text}\n\nFor a more detailed answer download the ${extraction.subject} pack from Library.`;
    }

    await updateReasoningMemory({
      question,
      topic: extraction.topic,
      subject: extraction.subject,
      type,
      confidence,
      createdAt,
    });
  }

  if (historyPrefix) {
    text = `${historyPrefix}${text}`;
  }

  text = await augmentReasoningResponse({
    question,
    responseText: text,
    topic: extraction.topic,
    subject: extraction.subject,
    type: enhancerType,
    confidence,
    messages: recentMessages,
  });

  const memoryEnhanced = await enhanceResponseWithMemory({
    question,
    responseText: text,
    topic: extraction.topic,
    subject: extraction.subject,
    questionType: enhancerType,
    confidence,
    messages: recentMessages,
  });

  return {
    text: sanitizeFinalResponse(memoryEnhanced.text),
    type,
    topic: extraction.topic,
    subject: extraction.subject,
    confidence,
    usedOnlineFallback: false,
    unlockedAchievements: memoryEnhanced.unlockedAchievements,
    sourceSentences,
  };
}
