import AsyncStorage from '@react-native-async-storage/async-storage';
import type { StoredChatMessage } from './chatHistory';
import { getConversationMemoryBridge, getMasteryInsight } from './memoryEngine';
import { getStoredSubjectPacks } from './offlineContent';
import { SUBJECT_CATALOG } from './subjectPacks';

export type LogicQuestionType =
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
  | 'followUp'
  | 'conversation'
  | 'unknown';

export type LogicConfidence = 'HIGH' | 'MEDIUM' | 'LOW';

type SessionQuestion = {
  question: string;
  topic: string;
  subject: string;
  confidence: LogicConfidence;
  createdAt: string;
};

type StudySession = {
  id: string;
  startedAt: string;
  lastActivityAt: string;
  topics: string[];
  subjects: string[];
  questionsAsked: number;
  successfulAnswers: number;
  failedAnswers: number;
  questionLog: SessionQuestion[];
  gaps: string[];
};

type SessionSnapshot = {
  id: string;
  startedAt: string;
  endedAt: string;
  topics: string[];
  subjects: string[];
  questionsAsked: number;
  successfulAnswers: number;
  failedAnswers: number;
  gaps: string[];
};

type QuestionRecord = {
  question: string;
  topic: string;
  subject: string;
  createdAt: string;
};

type LastQuizState = {
  topic: string;
  answers: string[];
  createdAt: string;
};

type LogicMemory = {
  currentSession: StudySession | null;
  sessionHistory: SessionSnapshot[];
  topicInteractions: Record<string, number>;
  questionHistory: QuestionRecord[];
  lastQuiz: LastQuizState | null;
};

type LogicAugmentInput = {
  question: string;
  responseText: string;
  topic: string;
  subject: string;
  type: LogicQuestionType;
  confidence: LogicConfidence;
  messages: StoredChatMessage[];
};

const LOGIC_MEMORY_KEY = 'logic_memory';
const SESSION_TIMEOUT_MS = 90 * 60 * 1000;
const LONG_STUDY_THRESHOLD_MS = 30 * 60 * 1000;

export const TOPIC_RELATIONSHIPS: Record<string, string[]> = {
  'photosynthesis': ['respiration', 'cell structure', 'ecosystems', 'chlorophyll'],
  'respiration': ['photosynthesis', 'enzymes', 'cells', 'energy'],
  'cell structure': ['photosynthesis', 'dna', 'cell division', 'osmosis'],
  'dna': ['genetics', 'cell division', 'evolution', 'chromosomes'],
  'genetics': ['dna', 'inheritance', 'cell division', 'evolution'],
  'cell division': ['dna', 'mitosis', 'meiosis', 'chromosomes'],
  'ecosystems': ['food chains', 'photosynthesis', 'climate change', 'biodiversity'],
  'evolution': ['natural selection', 'dna', 'genetics', 'adaptation'],
  'acids and bases': ['ph scale', 'neutralization', 'salts', 'indicators'],
  'chemical bonds': ['atoms', 'molecules', 'chemical reactions', 'periodic table'],
  'chemical reactions': ['acids and bases', 'energy', 'atoms', 'metabolism'],
  'periodic table': ['elements', 'atoms', 'chemical bonds', 'atomic structure'],
  'atoms': ['elements', 'periodic table', 'chemical bonds', 'molecules'],
  'moles': ['stoichiometry', 'chemical reactions', 'atoms', 'equations'],
  'forces': ['newton laws', 'motion', 'gravity', 'momentum', 'energy'],
  'gravity': ['forces', 'motion', 'newton laws', 'mass', 'weight'],
  'motion': ['forces', 'speed and velocity', 'acceleration', 'gravity'],
  'electricity': ['circuits', 'magnetism', 'current', 'voltage', 'resistance'],
  'circuits': ['electricity', 'current', 'voltage', 'resistance'],
  'waves': ['sound', 'light', 'frequency', 'energy'],
  'energy': ['work and power', 'forces', 'chemical reactions', 'heat transfer'],
  'algebra': ['linear equations', 'quadratic equations', 'functions', 'graphs'],
  'linear equations': ['algebra', 'graphs', 'functions', 'coordinates'],
  'quadratic equations': ['algebra', 'graphs', 'functions', 'factorization'],
  'fractions': ['decimals', 'percentages', 'ratios', 'division'],
  'decimals': ['fractions', 'percentages', 'place value', 'division'],
  'percentages': ['fractions', 'decimals', 'ratios', 'profit and loss'],
  'statistics': ['probability', 'graphs', 'data', 'mean'],
  'probability': ['statistics', 'fractions', 'ratios', 'data'],
  'world war 2': ['world war 1', 'cold war', 'holocaust', 'nazis', 'hitler'],
  'world war 1': ['world war 2', 'treaty of versailles', 'alliances', 'trench warfare'],
  'cold war': ['world war 2', 'communism', 'capitalism', 'arms race'],
  'french revolution': ['american revolution', 'napoleon', 'monarchy', 'democracy'],
  'american revolution': ['french revolution', 'independence', 'colonialism', 'democracy'],
  'slavery': ['colonialism', 'caribbean history', 'civil rights', 'abolition'],
  'colonialism': ['slavery', 'independence movements', 'british empire', 'caribbean history'],
  'industrial revolution': ['urbanization', 'trade', 'colonialism', 'technology'],
  'climate change': ['greenhouse effect', 'global warming', 'pollution', 'sustainability'],
  'plate tectonics': ['earthquakes', 'volcanoes', 'mountains', 'geography'],
  'population': ['migration', 'urbanization', 'resources', 'development'],
  'migration': ['population', 'urbanization', 'trade', 'culture'],
  'supply and demand': ['markets', 'price', 'inflation', 'economics'],
  'inflation': ['supply and demand', 'price', 'gdp', 'monetary policy'],
  'gdp': ['economic growth', 'inflation', 'trade', 'development economics'],
  'trade': ['imports and exports', 'globalization', 'gdp', 'markets'],
  'shakespeare': ['romeo and juliet', 'macbeth', 'hamlet', 'poetry'],
  'poetry': ['figurative language', 'theme', 'shakespeare', 'analysis'],
  'grammar': ['sentences', 'paragraphs', 'essay writing', 'vocabulary'],
  'essay writing': ['paragraphs', 'grammar', 'critical reading', 'argument structure'],
  'programming': ['algorithms', 'data structures', 'variables', 'loops', 'functions'],
  'algorithms': ['programming', 'data structures', 'sorting algorithms', 'logic'],
  'data structures': ['algorithms', 'arrays', 'trees', 'programming'],
  'databases': ['sql', 'data structures', 'web development', 'networking'],
  'cybersecurity': ['networking', 'encryption', 'databases', 'operating systems'],
  'democracy': ['government', 'citizenship', 'french revolution', 'human rights'],
  'human rights': ['democracy', 'law', 'justice', 'citizenship'],
  'government': ['democracy', 'constitution', 'parliament', 'citizenship'],
  'law': ['justice', 'human rights', 'government', 'constitution'],
  'nutrition': ['digestion', 'food groups', 'health', 'exercise'],
  'mental health': ['stress', 'sleep health', 'healthy lifestyle', 'emotion'],
  'ecosystem': ['food webs', 'biodiversity', 'conservation', 'climate change'],
  'music theory': ['rhythm', 'melody', 'harmony', 'notes and scales'],
  'art history': ['renaissance art', 'modern art', 'famous artists', 'composition'],
};

const CROSS_SUBJECT_CONNECTIONS: Record<string, { topic: string; subject: string }[]> = {
  statistics: [{ topic: 'data', subject: 'Computer Science' }],
  'chemical reactions': [{ topic: 'metabolism', subject: 'Biology' }],
  'french revolution': [{ topic: 'democracy', subject: 'Social Studies' }],
  'climate change': [{ topic: 'ecosystems', subject: 'Biology' }],
  electricity: [{ topic: 'circuits', subject: 'Computer Science' }],
  algebra: [{ topic: 'algorithms', subject: 'Computer Science' }],
  probability: [{ topic: 'risk', subject: 'Economics' }],
  trade: [{ topic: 'globalization', subject: 'Social Studies' }],
  nutrition: [{ topic: 'respiration', subject: 'Biology' }],
  grammar: [{ topic: 'programming syntax', subject: 'Computer Science' }],
};

function normalizeText(value: string) {
  return value.trim().toLowerCase();
}

function createId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function createEmptyMemory(): LogicMemory {
  return {
    currentSession: null,
    sessionHistory: [],
    topicInteractions: {},
    questionHistory: [],
    lastQuiz: null,
  };
}

async function readLogicMemory(): Promise<LogicMemory> {
  const raw = await AsyncStorage.getItem(LOGIC_MEMORY_KEY);
  if (!raw) {
    return createEmptyMemory();
  }

  try {
    const parsed = JSON.parse(raw) as Partial<LogicMemory>;
    return {
      currentSession: parsed.currentSession ?? null,
      sessionHistory: Array.isArray(parsed.sessionHistory) ? parsed.sessionHistory : [],
      topicInteractions: parsed.topicInteractions ?? {},
      questionHistory: Array.isArray(parsed.questionHistory) ? parsed.questionHistory : [],
      lastQuiz: parsed.lastQuiz ?? null,
    };
  } catch {
    return createEmptyMemory();
  }
}

async function writeLogicMemory(memory: LogicMemory) {
  await AsyncStorage.setItem(LOGIC_MEMORY_KEY, JSON.stringify(memory));
}

function createSession(nowIso: string): StudySession {
  return {
    id: createId(),
    startedAt: nowIso,
    lastActivityAt: nowIso,
    topics: [],
    subjects: [],
    questionsAsked: 0,
    successfulAnswers: 0,
    failedAnswers: 0,
    questionLog: [],
    gaps: [],
  };
}

function getTimeBucket(date: Date) {
  const hour = date.getHours();
  if (hour < 12) return 'morning';
  if (hour < 17) return 'afternoon';
  return 'evening';
}

function findSubjectCatalog(subject: string) {
  const normalized = normalizeText(subject);
  return SUBJECT_CATALOG.find((item) => normalizeText(item.label) === normalized || normalizeText(item.id) === normalized) ?? null;
}

function normalizePackLabel(subject: string) {
  const catalog = findSubjectCatalog(subject);
  return catalog?.label ?? subject;
}

function ensureActiveSession(memory: LogicMemory, nowIso: string) {
  const nowMs = new Date(nowIso).getTime();
  const current = memory.currentSession;

  if (!current) {
    memory.currentSession = createSession(nowIso);
    return memory.currentSession;
  }

  const inactiveFor = nowMs - new Date(current.lastActivityAt).getTime();
  if (inactiveFor > SESSION_TIMEOUT_MS) {
    finalizeCurrentSession(memory, nowIso);
    memory.currentSession = createSession(nowIso);
  }

  return memory.currentSession!;
}

function finalizeCurrentSession(memory: LogicMemory, endedAt: string) {
  if (!memory.currentSession) {
    return null;
  }

  const snapshot: SessionSnapshot = {
    id: memory.currentSession.id,
    startedAt: memory.currentSession.startedAt,
    endedAt,
    topics: memory.currentSession.topics,
    subjects: memory.currentSession.subjects,
    questionsAsked: memory.currentSession.questionsAsked,
    successfulAnswers: memory.currentSession.successfulAnswers,
    failedAnswers: memory.currentSession.failedAnswers,
    gaps: memory.currentSession.gaps,
  };

  memory.sessionHistory = [snapshot, ...memory.sessionHistory].slice(0, 40);
  memory.currentSession = null;
  return snapshot;
}

function formatList(values: string[]) {
  if (values.length <= 1) return values[0] ?? '';
  if (values.length === 2) return `${values[0]} and ${values[1]}`;
  return `${values.slice(0, -1).join(', ')}, and ${values[values.length - 1]}`;
}

function getTopicRelations(topic: string) {
  const normalized = normalizeText(topic);
  return TOPIC_RELATIONSHIPS[normalized] ?? [];
}

function getCrossSubjectConnection(topic: string) {
  const normalized = normalizeText(topic);
  return CROSS_SUBJECT_CONNECTIONS[normalized]?.[0] ?? null;
}

function extractQuizAnswers(responseText: string) {
  return responseText
    .split('\n')
    .filter((line) => line.includes('<tap to reveal>'))
    .map((line) => line.split('<tap to reveal>')[1]?.trim() ?? '')
    .filter(Boolean)
    .slice(0, 5);
}

function buildSessionSummary(snapshot: SessionSnapshot) {
  const subjects = snapshot.subjects.length > 0 ? formatList(snapshot.subjects) : 'your saved subjects';
  const gapSuggestion = snapshot.gaps[0]
    ? `Next time, it would help to review ${snapshot.gaps[0]}.`
    : 'Next time, you can keep building on the same study path.';

  return `Today you studied ${snapshot.topics.length} topics across ${subjects}. You asked ${snapshot.questionsAsked} questions. ${snapshot.successfulAnswers} were answered from your downloaded packs.\n\n${gapSuggestion}`;
}

function getLikelyGreeting(memory: LogicMemory) {
  const recentBuckets = memory.sessionHistory
    .slice(0, 7)
    .map((session) => `${new Date(session.startedAt).toDateString()}|${getTimeBucket(new Date(session.startedAt))}`);

  const bucketCounts = recentBuckets.reduce<Record<string, number>>((result, item) => {
    const bucket = item.split('|')[1] ?? 'afternoon';
    result[bucket] = (result[bucket] ?? 0) + 1;
    return result;
  }, {});

  const preferredBucket = Object.entries(bucketCounts).sort((a, b) => b[1] - a[1])[0];
  if (preferredBucket && preferredBucket[1] >= 2) {
    return `Good ${preferredBucket[0]}, ready for your study session?`;
  }

  return null;
}

async function getDownloadedPackInfo(subject: string) {
  const packs = await getStoredSubjectPacks();
  const normalizedSubject = normalizeText(subject);
  const isDownloaded = packs.some(
    (pack) =>
      normalizeText(pack.label).includes(normalizedSubject) ||
      normalizeText(pack.id) === normalizedSubject ||
      normalizeText(pack.label).replace(/\s+advanced$/, '') === normalizedSubject
  );

  const availableTopics = new Set(
    packs.flatMap((pack) => pack.topics.map((topic) => normalizeText(topic.title)))
  );

  return { isDownloaded, availableTopics };
}

function buildPredictionLines(session: StudySession, topic: string, subject: string, missingRelatedTopic?: string) {
  const lines: string[] = [];
  const subjectTopicCount = new Set(
    session.questionLog.filter((item) => normalizeText(item.subject) === normalizeText(subject)).map((item) => normalizeText(item.topic))
  ).size;

  if (subjectTopicCount >= 3) {
    lines.push(`It looks like you are studying ${subject} today. Want me to give you a full study overview?`);
  }

  if (missingRelatedTopic) {
    lines.push(`To fully understand ${topic} you will also need ${missingRelatedTopic}. Download the ${subject} pack to get it.`);
  }

  const elapsedMs = new Date(session.lastActivityAt).getTime() - new Date(session.startedAt).getTime();
  if (elapsedMs >= LONG_STUDY_THRESHOLD_MS) {
    lines.push('You have been studying for a while. Want a quick quiz to test what you have learned today?');
  }

  return lines;
}

function buildConfidenceLine(topic: string, topicCount: number) {
  if (topicCount === 2) {
    return 'Since you have asked about this before here is a deeper look.';
  }

  if (topicCount >= 3) {
    return `You keep coming back to ${topic}. Want me to quiz you to make sure you really understand it?`;
  }

  return '';
}

function detectCorrectQuizAnswer(memory: LogicMemory, question: string) {
  if (!memory.lastQuiz) {
    return null;
  }

  const normalizedQuestion = normalizeText(question);
  const isCorrect = memory.lastQuiz.answers.some((answer) => {
    const normalizedAnswer = normalizeText(answer);
    return normalizedQuestion === normalizedAnswer || normalizedAnswer.includes(normalizedQuestion) || normalizedQuestion.includes(normalizedAnswer);
  });

  if (!isCorrect) {
    return null;
  }

  const related = getTopicRelations(memory.lastQuiz.topic)[0];
  return `Great job! You clearly understand ${memory.lastQuiz.topic}. Ready to move on to ${related ?? 'the next topic'}?`;
}

export async function getLogicGreeting() {
  const memory = await readLogicMemory();
  return getLikelyGreeting(memory);
}

export async function augmentReasoningResponse(input: LogicAugmentInput) {
  const isFarewellConversation = input.type === 'conversation' && /\b(bye|goodbye|see you|later)\b/i.test(input.question);
  if (input.type === 'conversation' && !isFarewellConversation) {
    return input.responseText;
  }

  const nowIso = new Date().toISOString();
  const memory = await readLogicMemory();
  const session = ensureActiveSession(memory, nowIso);
  const normalizedQuestion = normalizeText(input.question);
  const normalizedTopic = normalizeText(input.topic);
  const normalizedSubject = normalizeText(input.subject);
  const relatedTopics = getTopicRelations(input.topic);
  const primaryRelatedTopic = relatedTopics[0] ?? '';
  const { isDownloaded, availableTopics } = await getDownloadedPackInfo(input.subject);
  const [conversationBridge, masteryInsight] = await Promise.all([
    getConversationMemoryBridge(input.topic, input.subject),
    getMasteryInsight(input.topic),
  ]);

  const questionRepeatCount = memory.questionHistory.filter((item) => normalizeText(item.question) === normalizedQuestion).length;
  const previousTopicCount = memory.topicInteractions[normalizedTopic] ?? 0;
  const topicCount = previousTopicCount + 1;
  const success = input.confidence !== 'LOW';
  const missingRelatedTopic =
    primaryRelatedTopic && !availableTopics.has(normalizeText(primaryRelatedTopic)) ? primaryRelatedTopic : '';

  session.lastActivityAt = nowIso;
  session.questionsAsked += 1;
  session.questionLog = [
    ...session.questionLog,
    {
      question: input.question,
      topic: input.topic,
      subject: input.subject,
      confidence: input.confidence,
      createdAt: nowIso,
    },
  ].slice(-80);
  session.topics = Array.from(new Set([...session.topics, input.topic]));
  session.subjects = Array.from(new Set([...session.subjects, input.subject]));
  session.successfulAnswers += success ? 1 : 0;
  session.failedAnswers += success ? 0 : 1;
  if (!success) {
    session.gaps = Array.from(new Set([...session.gaps, input.topic])).slice(-20);
  }

  memory.topicInteractions[normalizedTopic] = topicCount;
  memory.questionHistory = [
    { question: input.question, topic: input.topic, subject: input.subject, createdAt: nowIso },
    ...memory.questionHistory,
  ].slice(0, 160);

  let responseText = input.responseText;
  if (input.confidence === 'LOW') {
    if (!isDownloaded) {
      responseText = `I do not have enough information about ${input.topic} yet. Go to Library and download the ${normalizePackLabel(input.subject)} pack and I will be able to answer this properly.`;
    } else {
      responseText = `I have the ${normalizePackLabel(input.subject)} pack but could not find specific information about ${input.topic}. Try asking in a different way or search for a related term like ${primaryRelatedTopic || 'a related topic'}.`;
    }
  }

  const additions: string[] = [];
  if (questionRepeatCount >= 1) {
    additions.push('You asked about this before. Here is what I found last time plus some extra detail.');
  }

  const confidenceLine = buildConfidenceLine(input.topic, topicCount);
  if (confidenceLine) {
    additions.push(confidenceLine);
  }

  if (conversationBridge) {
    additions.push(conversationBridge);
  }

  if (masteryInsight.message) {
    additions.push(masteryInsight.message);
  }

  if (relatedTopics.length > 0 && success) {
    additions.push(`You might also need ${formatList(relatedTopics.slice(0, 3))}.`);
  }

  const crossConnection = getCrossSubjectConnection(input.topic);
  if (crossConnection && success) {
    additions.push(`This topic also connects to ${crossConnection.topic} in ${crossConnection.subject}. Want to explore that too?`);
  }

  additions.push(...buildPredictionLines(session, input.topic, input.subject, success ? missingRelatedTopic : ''));

  const quizPraise = detectCorrectQuizAnswer(memory, input.question);
  if (quizPraise) {
    additions.push(quizPraise);
    memory.lastQuiz = null;
  }

  if (input.type === 'quiz') {
    memory.lastQuiz = {
      topic: input.topic,
      answers: extractQuizAnswers(responseText),
      createdAt: nowIso,
    };
  }

  const farewell = /\b(bye|goodbye|see you|later)\b/i.test(input.question);
  if (farewell) {
    const snapshot = finalizeCurrentSession(memory, nowIso);
    if (snapshot) {
      additions.push(buildSessionSummary(snapshot));
    }
  } else {
    memory.currentSession = session;
  }

  await writeLogicMemory(memory);

  if (additions.length === 0) {
    return responseText;
  }

  return `${responseText}\n\n${additions.join('\n\n')}`;
}
