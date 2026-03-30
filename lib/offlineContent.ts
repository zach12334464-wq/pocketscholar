import AsyncStorage from '@react-native-async-storage/async-storage';
import { deliberateOfflineAnswer, planAdvancedOfflineAnswer, selfReviewOfflineAnswer } from './advancedResponseEngine';
import { getOfflineSubjectProfile, updateOfflineSubjectProfile } from './offlineAdaptiveProfile';
import { getThreadMemorySnapshot, increaseTopicConfidence, recordKnowledgeGap, saveConversationMemory, searchConversationMemory } from './askMemory';
import type { StoredChatMessage } from './chatHistory';
import { critiqueOfflineAnswer } from './criticEngine';
import { preprocessContent, type ProcessedContent, type ProcessedSentence } from './contentPipeline';
import { conceptGraph } from './conceptGraph';
import { generateComparison, generateExplanation } from './explanationGenerator';
import { runInferenceEngine } from './inferenceEngine';
import { applyLocalLearningTone } from './localLearningEngine';
import { runMicroTutorEngine } from './microTutorEngine';
import { ngramModel } from './ngramModel';
import { rewriteNaturally } from './naturalRewriteEngine';
import { adaptToReadingLevel, detectReadingLevel, type ParsedIntent } from './nlu';
import { buildFoundationAnswer, getFoundationContext, searchFoundationKnowledge } from './offlineFoundationData';
import { buildConfidenceGuard, buildSemanticTerms, buildTutorResponse, extractMisconceptionNote, isTutorMode, rerankTutorCandidates, shouldGateLowConfidence } from './offlineTutorEngine';
import { addPersonality, getFollowUpQuestion } from './personalityLayer';
import { refineOfflineResponse } from './responseQualityEngine';
import { expandSemanticQuery, scoreSemanticSimilarity, scoreTopicSemanticMatch } from './semanticMatcher';
import { SUBJECT_CATALOG } from './subjectPacks';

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
  processedContent?: ProcessedContent;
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

export interface OfflineKnowledgeMatch {
  packId: string;
  packLabel: string;
  topicTitle: string;
  passage: string;
  score: number;
  summary?: string;
  sections?: SubjectPackSection[];
  keyFacts?: string[];
  sources?: string[];
}

export interface OfflineKnowledgeResult {
  matches: OfflineKnowledgeMatch[];
  answer: string | null;
  limited: boolean;
  directAnswer?: string | null;
  resolvedQuery?: string;
  historyTopic?: string;
  historyPrefix?: string;
  sourceSentences?: string[];
}

export interface RelevantContent {
  sentence: string;
  score: number;
  source: string;
  section: string;
  topicTitle: string;
  subject: string;
}

export interface TopicContext {
  currentTopic: string;
  currentSubject: string;
  aspectsCovered: string[];
  depthLevel: number;
  lastResponseSummary: string;
}

export interface OfflineStudyResponse {
  answer: string;
  topic: string;
  subject: string;
  route: 'study' | 'out_of_scope';
  decisionSource: 'packs' | 'foundation' | 'inferred' | 'guarded' | 'missing';
  matches: OfflineKnowledgeMatch[];
  sourceSentences: string[];
  confidenceScore: number;
  confidenceMessage: string;
  clarificationQuestion: string | null;
  proactiveNotes: string[];
  topicContext: TopicContext;
  isInferred?: boolean;
}

export const SUBJECT_PACKS_KEY = 'offline_packs';
export const ENCYCLOPEDIA_KEY = 'encyclopedia_saved_articles';
export const USER_LIBRARY_KEY = 'user_library_sources_v1';
export const LEGACY_LIBRARY_KEY = 'saved_articles';

const STOP_WORDS = new Set([
  'about',
  'again',
  'also',
  'am',
  'an',
  'and',
  'are',
  'because',
  'build',
  'can',
  'does',
  'for',
  'from',
  'give',
  'how',
  'into',
  'just',
  'more',
  'part',
  'tell',
  'than',
  'that',
  'the',
  'their',
  'them',
  'then',
  'there',
  'these',
  'they',
  'this',
  'those',
  'what',
  'when',
  'where',
  'which',
  'why',
  'with',
  'work',
  'works',
]);

const QUERY_EXPANSIONS: Record<string, string[]> = {
  photosynthesis: ['chlorophyll', 'glucose', 'sunlight', 'carbon dioxide', 'oxygen', 'plants'],
  algebra: ['equation', 'variable', 'expression', 'solve', 'unknown', 'coefficient'],
  gravity: ['force', 'mass', 'weight', 'newton', 'acceleration', 'earth'],
  democracy: ['government', 'vote', 'election', 'citizens', 'rights', 'freedom'],
  evolution: ['natural selection', 'adaptation', 'species', 'darwin', 'mutation', 'genes'],
  respiration: ['oxygen', 'glucose', 'energy', 'atp', 'breathing', 'lungs'],
  osmosis: ['water', 'membrane', 'concentration', 'diffusion', 'cell', 'solution'],
  electricity: ['current', 'voltage', 'resistance', 'circuit', 'ohm', 'watts'],
  fractions: ['numerator', 'denominator', 'divide', 'ratio', 'decimal', 'percentage'],
  mitosis: ['cell division', 'chromosomes', 'nucleus', 'dna', 'reproduction', 'growth'],
  acids: ['ph', 'hydrogen', 'base', 'neutral', 'corrosive', 'litmus'],
  momentum: ['mass', 'velocity', 'force', 'collision', 'conservation', 'inertia'],
  inflation: ['prices', 'economy', 'money', 'purchasing power', 'gdp', 'recession'],
  shakespeare: ['playwright', 'elizabethan', 'sonnet', 'tragedy', 'comedy', 'theatre'],
  slavery: ['enslaved', 'plantation', 'abolition', 'freedom', 'trade', 'resistance'],
  'climate change': ['global warming', 'greenhouse', 'carbon', 'temperature', 'emissions', 'sea level'],
  programming: ['code', 'algorithm', 'function', 'variable', 'loop', 'syntax'],
  trigonometry: ['sine', 'cosine', 'tangent', 'angle', 'triangle', 'hypotenuse', 'sohcahtoa'],
  calculus: ['derivative', 'integral', 'limit', 'rate of change', 'function', 'differentiation'],
  genetics: ['dna', 'genes', 'chromosome', 'inheritance', 'dominant', 'recessive', 'allele'],
};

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

type SearchAttempt = 'primary' | 'expanded' | 'main_noun' | 'related_topic';

type SearchHistoryEntry = {
  query: string;
  answer: string;
  topic: string;
  subject: string;
};

type SearchableSource = {
  packId: string;
  packLabel: string;
  topicTitle: string;
  summary: string;
  sections: SubjectPackSection[];
  keyFacts: string[];
  sources: string[];
  subject: string;
  fullText: string;
  processedContent?: ProcessedContent;
};

type SentenceCandidate = {
  sentence: string;
  score: number;
  source: SearchableSource;
  sentenceType: 'definition' | 'example' | 'formula' | 'explanation' | 'fact';
};

let recentSearchHistory: SearchHistoryEntry[] = [];
const MAX_CONVERSATION_HISTORY = 10;
const shownSentences = new Set<string>();
const topicSentencePool: Record<string, string[]> = {};

function normalizeText(value: string) {
  return value.trim().toLowerCase();
}

function trimConversationHistory(messages: StoredChatMessage[]) {
  return messages.filter((message) => message.role === 'user' || message.role === 'ai').slice(-MAX_CONVERSATION_HISTORY);
}

function splitKeywords(query: string) {
  return query
    .toLowerCase()
    .split(/[^a-z0-9]+/i)
    .map((keyword) => keyword.trim())
    .filter((keyword) => keyword.length > 2);
}

function extractSentenceKeywords(sentence: string) {
  return splitKeywords(sentence).filter((keyword) => keyword.length > 3);
}

function sentenceSplit(text: string) {
  return text
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?])\s+/)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence.length > 0);
}

function uniqueStrings(values: string[]) {
  return Array.from(new Set(values.map((value) => value.trim()).filter(Boolean)));
}

function appendSection(answer: string, section: string) {
  if (!section.trim()) return answer.trim();
  return [answer.trim(), section.trim()].filter(Boolean).join('\n\n').trim();
}

export function getUnseenSentences(topic: string, allSentences: string[], count: number): string[] {
  if (!topicSentencePool[topic]) {
    topicSentencePool[topic] = [...allSentences].sort(() => Math.random() - 0.5);
  }

  const unseen = topicSentencePool[topic].filter((sentence) => !shownSentences.has(sentence));
  if (unseen.length < count) {
    shownSentences.clear();
    topicSentencePool[topic] = [...allSentences].sort(() => Math.random() - 0.5);
    return topicSentencePool[topic].slice(0, count);
  }

  const selected = unseen.slice(0, count);
  selected.forEach((sentence) => shownSentences.add(sentence));
  return selected;
}

export function resetShownSentences(): void {
  shownSentences.clear();
  Object.keys(topicSentencePool).forEach((key) => delete topicSentencePool[key]);
}

export function rewriteAsNaturalResponse(extractedSentences: string[], questionType: string, topic: string): string {
  if (extractedSentences.length === 0) return '';

  const unique = [...new Set(extractedSentences.map((sentence) => sentence.trim()))];

  const filtered = unique.filter((sentence) => sentence.length > 40 && sentence.length < 400);

  const cleaned = filtered.filter(
    (sentence) =>
      !sentence.startsWith('Overview:') &&
      !sentence.startsWith('Lesson:') &&
      !sentence.startsWith('Detailed Reference:') &&
      !sentence.startsWith('Textbook:') &&
      !sentence.startsWith('Definition:') &&
      !sentence.startsWith('Books:')
  );

  if (cleaned.length === 0) return '';

  const paragraphs: string[] = [];
  const ordered =
    questionType === 'example'
      ? [...cleaned].sort((left, right) => Number(/\b(example|for instance|such as)\b/i.test(right)) - Number(/\b(example|for instance|such as)\b/i.test(left)))
      : topic && cleaned.some((sentence) => sentence.toLowerCase().includes(topic.toLowerCase()))
        ? [...cleaned].sort((left, right) => Number(right.toLowerCase().includes(topic.toLowerCase())) - Number(left.toLowerCase().includes(topic.toLowerCase())))
        : cleaned;

  for (let index = 0; index < ordered.length; index += 3) {
    const chunk = ordered.slice(index, index + 3).join(' ');
    paragraphs.push(chunk);
  }

  return paragraphs.slice(0, 3).join('\n\n');
}

export function collectResponseSentences(matches: OfflineKnowledgeMatch[]): string[] {
  return uniqueStrings(
    matches.flatMap((match) => [
      ...sentenceSplit(match.summary ?? ''),
      ...sentenceSplit(match.passage ?? ''),
      ...(match.sections ?? []).flatMap((section) => sentenceSplit(section.content)),
      ...(match.keyFacts ?? []),
    ])
  );
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function summarizeText(text: string, maxSentences = 2) {
  return sentenceSplit(text).slice(0, maxSentences).join(' ');
}

function normalizeTopicValue(topic: string) {
  return normalizeText(topic).replace(/\s+/g, ' ').trim();
}

function inferContentSection(candidate: SentenceCandidate): string {
  const matchedSection = candidate.source.sections.find((section) => section.content.includes(candidate.sentence));
  if (matchedSection?.heading) {
    return matchedSection.heading;
  }

  switch (candidate.sentenceType) {
    case 'definition':
      return 'Definition';
    case 'example':
      return 'Example';
    case 'formula':
      return 'Formula';
    case 'fact':
      return 'Fact';
    default:
      return 'Overview';
  }
}

function toRelevantContent(candidates: SentenceCandidate[]): RelevantContent[] {
  return candidates.map((candidate) => ({
    sentence: candidate.sentence,
    score: candidate.score,
    source: candidate.source.packLabel,
    section: inferContentSection(candidate),
    topicTitle: candidate.source.topicTitle,
    subject: candidate.source.subject,
  }));
}

function getAspectTargets(depthLevel: number) {
  if (depthLevel <= 1) return ['definition', 'overview'];
  if (depthLevel === 2) return ['mechanism', 'process', 'example'];
  if (depthLevel === 3) return ['example', 'application', 'fact'];
  if (depthLevel === 4) return ['exception', 'advanced', 'application'];
  return ['connection', 'implication', 'realWorld', 'application'];
}

function classifyAspect(content: RelevantContent): string {
  const lowerSection = content.section.toLowerCase();
  const lowerSentence = content.sentence.toLowerCase();

  if (lowerSection.includes('definition') || /\b(is defined as|refers to|is a|are a)\b/.test(lowerSentence)) return 'definition';
  if (lowerSection.includes('process') || lowerSection.includes('mechanism') || /\bworks by|happens when|process|because|causes\b/.test(lowerSentence)) return 'mechanism';
  if (lowerSection.includes('example') || /\bfor example|such as|for instance\b/.test(lowerSentence)) return 'example';
  if (lowerSection.includes('application') || /\bused in|application|used to\b/.test(lowerSentence)) return 'application';
  if (lowerSection.includes('exception') || /\bhowever|except|unless\b/.test(lowerSentence)) return 'exception';
  if (lowerSection.includes('advanced') || /\bcomplex|advanced|deeper\b/.test(lowerSentence)) return 'advanced';
  if (lowerSection.includes('connection') || /\bconnects|related to|linked to\b/.test(lowerSentence)) return 'connection';
  if (/\d+/.test(lowerSentence)) return 'fact';
  return 'overview';
}

function selectSynthesisParts(
  relevantContent: RelevantContent[],
  topicContext: TopicContext
) {
  const definitions = relevantContent.filter(
    (content) =>
      content.section === 'Definition' ||
      content.sentence.includes('is defined') ||
      content.sentence.includes('refers to')
  );
  const explanations = relevantContent.filter((content) => content.section === 'Overview' || content.section === 'Lesson');
  const examples = relevantContent.filter((content) => /\bfor example|such as|for instance\b/i.test(content.sentence));
  const facts = relevantContent.filter((content) => /\d+/.test(content.sentence) || /\bdiscovered|invented\b/i.test(content.sentence));
  const applications = relevantContent.filter((content) => /\bused in|application\b/i.test(content.sentence));
  const exceptions = relevantContent.filter((content) => /\bhowever|except|unless|edge case\b/i.test(content.sentence));
  const connections = relevantContent.filter((content) => /\bconnects|related to|linked to|real world\b/i.test(content.sentence));

  const targets = getAspectTargets(topicContext.depthLevel);
  const seen = new Set(topicContext.aspectsCovered);
  const parts: string[] = [];
  const aspectsUsed: string[] = [];

  const pushSentences = (aspect: string, values: RelevantContent[], count: number) => {
    if (seen.has(aspect) || values.length === 0) {
      return;
    }

    parts.push(...values.slice(0, count).map((value) => value.sentence));
    aspectsUsed.push(aspect);
  };

  if (targets.includes('definition') || topicContext.depthLevel <= 2) {
    pushSentences('definition', definitions, 1);
  }
  if (targets.includes('overview') || targets.includes('mechanism') || topicContext.depthLevel <= 2) {
    pushSentences('overview', explanations, topicContext.depthLevel <= 2 ? 2 : 1);
  }
  if (targets.includes('example') || topicContext.depthLevel >= 2) {
    pushSentences('example', examples, 2);
  }
  if (targets.includes('application') || topicContext.depthLevel >= 3) {
    pushSentences('application', applications, 2);
  }
  if (targets.includes('fact') || topicContext.depthLevel >= 3) {
    pushSentences('fact', facts, 2);
  }
  if (targets.includes('exception') || topicContext.depthLevel >= 4) {
    pushSentences('exception', exceptions, 2);
  }
  if (targets.includes('connection') || topicContext.depthLevel >= 5) {
    pushSentences('connection', connections, 2);
  }

  const unique = [...new Set(parts.map((part) => part.trim()))].filter((part) => part.length > 30);
  return { parts: unique, aspectsUsed };
}

export function synthesizeResponse(
  relevantContent: RelevantContent[],
  intent: ParsedIntent,
  topicContext: TopicContext
): string {
  const { parts } = selectSynthesisParts(relevantContent, topicContext);
  const connectors = ['Additionally,', 'Furthermore,', 'It is also worth noting that', 'Importantly,', 'In fact,'];
  const unique = [...new Set(parts.map((part) => part.trim()))].filter((part) => part.length > 30);

  if (unique.length === 0) {
    return '';
  }

  let result = unique[0] || '';
  for (let index = 1; index < unique.length; index += 1) {
    const connector = connectors[index % connectors.length];
    result += ` ${connector} ${unique[index].charAt(0).toLowerCase() + unique[index].slice(1)}`;
  }

  if (intent.intent === 'summary') {
    return summarizeText(result, 2);
  }

  return result;
}

function calculateKnowledgeScore(relevantContent: RelevantContent[], topic: string): number {
  const sentencePoints = Math.min(relevantContent.length, 10) * 5;
  const definitionPoints = relevantContent.filter((content) => classifyAspect(content) === 'definition').length * 10;
  const varietyPoints = Math.min(new Set(relevantContent.map((content) => `${content.source}:${content.topicTitle}`)).size * 5, 20);
  const exactMatch = relevantContent.some((content) => normalizeTopicValue(content.topicTitle) === normalizeTopicValue(topic));
  const partialMatch = !exactMatch && relevantContent.some((content) => normalizeTopicValue(content.topicTitle).includes(normalizeTopicValue(topic)));
  const matchPoints = exactMatch ? 15 : partialMatch ? 5 : 0;
  return clamp(sentencePoints + definitionPoints + varietyPoints + matchPoints, 0, 100);
}

function getConfidenceMessage(score: number, topic: string, subject: string) {
  if (score >= 80) return '';
  if (score >= 60) return 'I have good coverage on this topic in your packs.';
  if (score >= 40) return 'My information on this is decent but not complete.';
  if (score >= 20) return 'I have limited information on this. Here is what I found but I recommend downloading more packs for a fuller answer.';
  return `I do not have enough reliable information about ${topic} to give you a good answer. Download the ${subject} pack from Library.`;
}

function looksAmbiguous(topic: string, intent: ParsedIntent) {
  const normalized = normalizeTopicValue(topic);
  if (!normalized && !intent.referencedTopic) {
    return true;
  }

  if (intent.isFollowUp && !intent.referencedTopic && /^(it|this|that|how does it work|how does this work)$/.test(normalized)) {
    return true;
  }

  return ['cells', 'war', 'power', 'systems', 'bonds', 'forces', 'revolution'].includes(normalized);
}

function buildClarificationQuestion(topic: string, sources: SearchableSource[], intent: ParsedIntent) {
  if (!looksAmbiguous(topic, intent)) {
    return null;
  }

  if (!normalizeTopicValue(topic)) {
    return 'Could you tell me what topic you are asking about? I want to make sure I give you the right information.';
  }

  const related = sources
    .filter((source) => normalizeTopicValue(source.topicTitle).includes(normalizeTopicValue(topic)) || source.fullText.toLowerCase().includes(normalizeTopicValue(topic)))
    .slice(0, 6);

  const labels = uniqueStrings(related.map((source) => source.subject || source.packLabel)).slice(0, 3);
  if (labels.length >= 2) {
    return `Are you asking about ${topic} in ${labels.slice(0, -1).join(', ')}, or ${labels[labels.length - 1]}?`;
  }

  if (normalizeTopicValue(topic) === 'cells') {
    return 'Are you asking about biology cells like animal and plant cells, or something else?';
  }

  if (normalizeTopicValue(topic) === 'war') {
    return 'Which war are you referring to? World War 1, World War 2, or another conflict?';
  }

  return `Could you narrow down what you mean by ${topic}? I want to make sure I use the right pack content.`;
}

function buildEvidenceClarificationQuestion(
  topic: string,
  requestedSubject: string,
  matches: OfflineKnowledgeMatch[]
) {
  if (matches.length < 2) {
    return null;
  }

  const exactTopicMatch = matches.some(
    (match) => normalizeTopicValue(match.topicTitle) === normalizeTopicValue(topic)
  );
  if (exactTopicMatch) {
    return null;
  }

  const subjectScores = new Map<string, number>();
  for (const match of matches.slice(0, 5)) {
    const subject = match.packLabel || requestedSubject;
    subjectScores.set(subject, (subjectScores.get(subject) ?? 0) + match.score);
  }

  const rankedSubjects = Array.from(subjectScores.entries()).sort((left, right) => right[1] - left[1]);
  if (rankedSubjects.length < 2) {
    return null;
  }

  const [topSubject, secondSubject] = rankedSubjects;
  const scoresAreClose = secondSubject[1] >= topSubject[1] * 0.72;
  const requestedSubjectNormalized = normalizeTopicValue(requestedSubject);
  const topSubjectNormalized = normalizeTopicValue(topSubject[0]);
  const secondSubjectNormalized = normalizeTopicValue(secondSubject[0]);

  const requestedIsRepresented =
    requestedSubjectNormalized === topSubjectNormalized ||
    requestedSubjectNormalized === secondSubjectNormalized;

  if (!scoresAreClose && requestedIsRepresented) {
    return null;
  }

  return `I found close matches for ${topic} in both ${topSubject[0]} and ${secondSubject[0]}. Which subject do you want me to use?`;
}

function applyResponseLength(answer: string, intent: ParsedIntent) {
  const sentences = sentenceSplit(answer);
  const lowerTopic = intent.topic.toLowerCase();
  const fullDetail = /\b(explain in detail|tell me everything)\b/.test(lowerTopic);
  const brief = /\b(quick answer|briefly|in short)\b/.test(lowerTopic);

  if (brief) {
    return sentences.slice(0, 1).join(' ');
  }

  if (intent.complexity === 'simple') {
    return sentences.slice(0, 3).join(' ');
  }

  if (intent.complexity === 'medium') {
    return sentences.slice(0, 6).join(' ');
  }

  if (fullDetail) {
    return sentences.slice(0, 14).join(' ');
  }

  return sentences.slice(0, 10).join(' ');
}

function buildProactiveNotes(
  relevantContent: RelevantContent[],
  topic: string,
  subject: string,
  matches: OfflineKnowledgeMatch[],
  topicContext: TopicContext
) {
  const notes: string[] = [];
  const misconception = relevantContent.find((content) => /\bmisconception|many people think|mistakenly|often thought\b/i.test(content.sentence));
  if (misconception) {
    const parts = sentenceSplit(misconception.sentence);
    notes.push(`Common misconception: ${parts[0]} The reality is ${parts[1] ?? parts[0]}`);
  }

  const keyFact = relevantContent.find((content) => /\d+/.test(content.sentence) || /\bformula|equation\b/i.test(content.sentence));
  if (keyFact) {
    notes.push(`Key fact: ${summarizeText(keyFact.sentence, 1)}`);
  }

  const crossTopic = relevantContent.find((content) => content.subject !== subject);
  if (crossTopic) {
    notes.push(`By the way this connects to ${crossTopic.topicTitle} in ${crossTopic.subject}. ${summarizeText(crossTopic.sentence, 1)}`);
  }

  if (topicContext.depthLevel > 1 && topicContext.aspectsCovered.length > 0) {
    notes.push(`New angle: this time we went deeper into ${topicContext.aspectsCovered.slice(-2).join(' and ')}.`);
  }

  return notes;
}

export function rewriteForCoherence(sentences: string[], topic: string): string {
  if (sentences.length === 0) return '';
  if (sentences.length === 1) return sentences[0];

  const result: string[] = [];
  const topicWords = topic.toLowerCase().split(' ');

  for (let index = 0; index < sentences.length; index += 1) {
    let sentence = sentences[index].trim();
    if (index === 0) {
      result.push(sentence);
      continue;
    }

    const prevSentence = sentences[index - 1].toLowerCase();
    const currentSentence = sentence.toLowerCase();
    const prevFirstWord = prevSentence.split(' ')[0];
    const currentFirstWord = currentSentence.split(' ')[0];

    if (prevFirstWord === currentFirstWord) {
      sentence = replaceFirstWord(sentence);
    }

    for (const word of topicWords) {
      if (word.length > 4 && prevSentence.includes(word) && currentSentence.startsWith(word)) {
        const pronoun = detectPronoun(sentence);
        sentence = pronoun + sentence.slice(word.length);
        sentence = sentence.charAt(0).toUpperCase() + sentence.slice(1);
        break;
      }
    }

    const sharedWords = getSharedContentWords(prevSentence, currentSentence);
    if (sharedWords.length > 3 && sentence.length < 100 && result[result.length - 1].length < 100) {
      const merged = mergeSentences(result[result.length - 1], sentence, sharedWords);
      if (merged) {
        result[result.length - 1] = merged;
        continue;
      }
    }

    if (isExplanation(prevSentence) && isConsequence(currentSentence)) {
      sentence = 'As a result, ' + sentence.charAt(0).toLowerCase() + sentence.slice(1);
    }

    result.push(sentence);
  }

  return result.join(' ');
}

function replaceFirstWord(sentence: string): string {
  const connectors = ['This', 'Such', 'This process', 'This concept', 'It', 'The concept'];
  const connector = connectors[Math.floor(Math.random() * connectors.length)];
  const words = sentence.split(' ');
  return connector + ' ' + words.slice(1).join(' ');
}

function detectPronoun(sentence: string): string {
  const lower = sentence.toLowerCase();
  if (lower.includes('process') || lower.includes('system') || lower.includes('method')) return 'This process ';
  if (lower.includes('theory') || lower.includes('concept') || lower.includes('idea')) return 'This concept ';
  return 'It ';
}

function getSharedContentWords(s1: string, s2: string): string[] {
  const stopWords = new Set(['the', 'a', 'an', 'is', 'are', 'was', 'were', 'and', 'or', 'but', 'in', 'on', 'at', 'to', 'for', 'of', 'with']);
  const words1 = s1.split(' ').map((word) => word.replace(/[^a-z]/g, '')).filter((word) => word.length > 4 && !stopWords.has(word));
  const words2 = s2.split(' ').map((word) => word.replace(/[^a-z]/g, '')).filter((word) => word.length > 4 && !stopWords.has(word));
  return words1.filter((word) => words2.includes(word));
}

function mergeSentences(s1: string, s2: string, _sharedWords: string[]): string | null {
  const connectors = [', which also', ', and furthermore', ', additionally'];
  const connector = connectors[Math.floor(Math.random() * connectors.length)];
  const s1Clean = s1.replace(/[.!?]$/, '');
  const s2Clean = s2.charAt(0).toLowerCase() + s2.slice(1);
  return `${s1Clean}${connector} ${s2Clean}`;
}

function isExplanation(sentence: string): boolean {
  return /because|since|as|due to|owing to|given that/.test(sentence);
}

function isConsequence(sentence: string): boolean {
  return /therefore|thus|hence|consequently|as a result|this means/.test(sentence);
}

function getLastMessageByRole(messages: StoredChatMessage[], role: StoredChatMessage['role']) {
  return [...messages].reverse().find((message) => message.role === role) ?? null;
}

function summarizeHistoryTopic(text: string) {
  const cleaned = text
    .replace(/\b(what|who|why|how|when|where|can|could|would|should|tell|explain|define|describe|repeat|continue|please|about|more|that|this|it|just|did|you|me|we)\b/gi, ' ')
    .replace(/[^\w\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) {
    return '';
  }

  return cleaned
    .split(/\s+/)
    .slice(0, 6)
    .join(' ')
    .trim();
}

function getLastTopic(messages: StoredChatMessage[]) {
  const recentTopics = [...messages]
    .reverse()
    .filter((message) => message.role === 'user')
    .map((message) => summarizeHistoryTopic(message.text))
    .filter((topic) => topic.length > 0)
    .filter((topic) => !/^(that|this|it|more|again|same)$/i.test(topic));

  return recentTopics[0] ?? '';
}

function buildTopicSummary(messages: StoredChatMessage[]) {
  const topics = uniqueStrings(
    messages
      .filter((message) => message.role === 'user')
      .map((message) => summarizeHistoryTopic(message.text))
      .filter(Boolean)
  ).slice(-MAX_CONVERSATION_HISTORY);

  if (topics.length === 0) {
    return "We haven't covered anything yet in this session.";
  }

  return `In our last ${topics.length} topic${topics.length === 1 ? '' : 's'}, we covered: ${topics.join(', ')}.`;
}

function buildHistoryPrefix(topic: string) {
  return topic ? `Building on what we just discussed about ${topic}, ` : 'As I mentioned earlier, ';
}

function enrichFollowUpQueryWithMemory(query: string, conversationHistory: StoredChatMessage[]) {
  const normalizedQuery = normalizeText(query);
  const lastTopic = getLastTopic(conversationHistory);
  if (!lastTopic) {
    return query;
  }

  if (/^(it|this|that|those|these|more|again)\b/.test(normalizedQuery) || /\b(explain that|tell me more|go deeper|how does that work)\b/.test(normalizedQuery)) {
    return `${lastTopic} ${query}`.trim();
  }

  return query;
}

function resolveConversationContext(query: string, conversationHistory: StoredChatMessage[]) {
  const normalizedQuery = normalizeText(query);
  const lastUserMessage = getLastMessageByRole(conversationHistory, 'user');
  const lastAiMessage = getLastMessageByRole(conversationHistory, 'ai');
  const lastTopic = getLastTopic(conversationHistory);

  if (!normalizedQuery) {
    return { directAnswer: null, searchQuery: query, historyTopic: '', historyPrefix: '' };
  }

  if (/\bwhat did i just ask\b/i.test(normalizedQuery) && lastUserMessage) {
    return {
      directAnswer: `You just asked: ${lastUserMessage.text}`,
      searchQuery: query,
      historyTopic: summarizeHistoryTopic(lastUserMessage.text),
      historyPrefix: '',
    };
  }

  if (/\b(what did you just say|repeat that|say that again)\b/i.test(normalizedQuery) && lastAiMessage) {
    return {
      directAnswer: lastAiMessage.text,
      searchQuery: query,
      historyTopic: lastTopic,
      historyPrefix: 'As I mentioned earlier, ',
    };
  }

  if (/\b(you just said|earlier you said)\b/i.test(normalizedQuery) && lastAiMessage) {
    return {
      directAnswer: `As I mentioned earlier, ${lastAiMessage.text}`,
      searchQuery: query,
      historyTopic: lastTopic,
      historyPrefix: 'As I mentioned earlier, ',
    };
  }

  if (/\bi just asked you\b/i.test(normalizedQuery) && lastUserMessage) {
    return {
      directAnswer: `You just asked: ${lastUserMessage.text}`,
      searchQuery: query,
      historyTopic: summarizeHistoryTopic(lastUserMessage.text),
      historyPrefix: '',
    };
  }

  if (/\b(what have we talked about|what did we cover)\b/i.test(normalizedQuery)) {
    return {
      directAnswer: buildTopicSummary(conversationHistory),
      searchQuery: query,
      historyTopic: lastTopic,
      historyPrefix: '',
    };
  }

  if (/\b(tell me more about that|go deeper|what about that|continue)\b/i.test(normalizedQuery) && lastTopic) {
    return {
      directAnswer: null,
      searchQuery: lastTopic,
      historyTopic: lastTopic,
      historyPrefix: buildHistoryPrefix(lastTopic),
    };
  }

  if (/\b(that|this|it|earlier|previous|just discussed)\b/i.test(normalizedQuery) && lastTopic) {
    return {
      directAnswer: null,
      searchQuery: `${lastTopic} ${query}`.trim(),
      historyTopic: lastTopic,
      historyPrefix: buildHistoryPrefix(lastTopic),
    };
  }

  return {
    directAnswer: null,
    searchQuery: query,
    historyTopic: lastTopic,
    historyPrefix: '',
  };
}

function normalizeTextArray(value: unknown) {
  return Array.isArray(value) ? value.map((item) => String(item).trim()).filter(Boolean) : [];
}

function normalizeProcessedSentence(value: unknown): ProcessedSentence | null {
  if (!value || typeof value !== 'object') return null;
  const candidate = value as Partial<ProcessedSentence>;
  const sentence = String(candidate.sentence ?? '').trim();
  if (!sentence) return null;
  const keywords = Array.isArray(candidate.keywords) ? candidate.keywords.map((item) => String(item).trim()).filter(Boolean) : [];
  const complexity = candidate.complexity === 'simple' || candidate.complexity === 'medium' || candidate.complexity === 'complex' ? candidate.complexity : 'medium';
  return {
    sentence,
    category: String(candidate.category ?? 'description'),
    keywords,
    complexity,
    hasNumber: Boolean(candidate.hasNumber),
    hasExample: Boolean(candidate.hasExample),
    isDefinition: Boolean(candidate.isDefinition),
    isProcess: Boolean(candidate.isProcess),
    isApplication: Boolean(candidate.isApplication),
  };
}

function normalizeProcessedContent(value: unknown, topic: string, fullText: string): ProcessedContent {
  if (!value || typeof value !== 'object') {
    return preprocessContent(fullText, topic);
  }

  const candidate = value as Partial<ProcessedContent>;
  const sentences = Array.isArray(candidate.sentences)
    ? (candidate.sentences.map(normalizeProcessedSentence).filter(Boolean) as ProcessedSentence[])
    : [];

  if (sentences.length === 0) {
    return preprocessContent(fullText, topic);
  }

  const buildBy = (predicate: (sentence: ProcessedSentence) => boolean) => sentences.filter(predicate);
  return {
    topic: String(candidate.topic ?? topic),
    sentences,
    index: candidate.index && typeof candidate.index === 'object' ? candidate.index as Record<string, number[]> : {},
    definitions: buildBy((sentence) => sentence.isDefinition),
    processes: buildBy((sentence) => sentence.isProcess),
    examples: buildBy((sentence) => sentence.hasExample),
    applications: buildBy((sentence) => sentence.isApplication),
    facts: buildBy((sentence) => sentence.hasNumber),
    processedAt: String(candidate.processedAt ?? new Date().toISOString()),
  };
}

function normalizeSections(value: unknown): SubjectPackSection[] {
  if (!Array.isArray(value)) return [];

  return value
    .map((section) => {
      if (!section || typeof section !== 'object') return null;
      const heading = 'heading' in section ? String(section.heading ?? '').trim() : '';
      const content = 'content' in section ? String(section.content ?? '').trim() : '';
      if (!heading && !content) return null;
      return { heading: heading || 'Overview', content };
    })
    .filter(Boolean) as SubjectPackSection[];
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
    [summary, ...sections.map((section) => `${section.heading}\n${section.content}`), keyFacts.length ? `Key facts\n${keyFacts.join('\n')}` : '', legacyContent]
      .filter(Boolean)
      .join('\n\n')
      .trim();
  const processedContent = normalizeProcessedContent('processedContent' in topic ? topic.processedContent : null, title, fullText);

  return { title, summary, sections, keyFacts, sources, fullText, processedContent };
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
    downloadedAt: typeof candidate.downloadedAt === 'string' ? candidate.downloadedAt.trim() : '',
    expectedTopicCount: typeof candidate.expectedTopicCount === 'number' ? candidate.expectedTopicCount : topics.length,
    savedTopicCount: typeof candidate.savedTopicCount === 'number' ? candidate.savedTopicCount : topics.length,
    isPartial: typeof candidate.isPartial === 'boolean' ? candidate.isPartial : false,
    missingTopics: Array.isArray((candidate as any).missingTopics)
      ? ((candidate as any).missingTopics as unknown[]).map((item) => String(item).trim()).filter(Boolean)
      : [],
  };
}

function scoreSentence(sentence: string, query: string): number {
  const queryWords = query.toLowerCase().split(' ').filter((word) => word.length > 2);
  const sentenceLower = sentence.toLowerCase();
  let score = 0;

  if (sentenceLower.includes(query.toLowerCase())) score += 10;

  for (const word of queryWords) {
    if (sentenceLower.includes(word)) score += 2;
  }

  if (
    sentenceLower.includes('is defined as') ||
    sentenceLower.includes('refers to') ||
    sentenceLower.includes('is a') ||
    sentenceLower.includes('are a')
  ) {
    score += 3;
  }

  if (
    sentenceLower.includes('for example') ||
    sentenceLower.includes('such as') ||
    sentenceLower.includes('for instance')
  ) {
    score += 2;
  }

  if (/[A-Z]\s*=\s*[A-Z]/.test(sentence) || sentenceLower.includes('formula') || sentenceLower.includes('equation')) {
    score += 4;
  }

  if (sentence.length < 30) score -= 2;
  if (/\d+/.test(sentenceLower)) score += 1;

  return score;
}

function expandQuery(query: string): string[] {
  const queryLower = query.toLowerCase();
  const expansions: string[] = [query];

  for (const [key, terms] of Object.entries(QUERY_EXPANSIONS)) {
    if (queryLower.includes(key)) {
      expansions.push(...terms);
    }
  }

  if (/\bbreathing\b/i.test(queryLower) && !expansions.includes('respiration')) {
    expansions.push('respiration');
  }

  return uniqueStrings(expansions);
}

function detectSubject(query: string, fallbackSubject = 'General Science') {
  const normalized = query.toLowerCase().trim();
  const exactMatch = EXACT_TOPIC_SUBJECTS[normalized];
  if (exactMatch) {
    return exactMatch;
  }

  const keywords = splitKeywords(query);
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

function extractMainNoun(query: string) {
  const keywords = splitKeywords(query).filter((keyword) => !STOP_WORDS.has(keyword));
  return keywords.sort((left, right) => right.length - left.length)[0] ?? query.trim();
}

function classifySentence(sentence: string): SentenceCandidate['sentenceType'] {
  const lower = sentence.toLowerCase();

  if (lower.includes('for example') || lower.includes('such as') || lower.includes('for instance')) return 'example';
  if (/[A-Z]\s*=\s*[A-Z]/.test(sentence) || lower.includes('formula') || lower.includes('equation')) return 'formula';
  if (lower.includes('is defined as') || lower.includes('refers to') || lower.includes('is a') || lower.includes('are a')) return 'definition';
  if (/\d+/.test(lower)) return 'fact';
  return 'explanation';
}

function buildSearchableSources(packs: SubjectPack[], userSources: OfflineArticle[]) {
  const packSources: SearchableSource[] = packs.flatMap((pack) =>
    pack.topics.map((topic) => ({
      packId: pack.id,
      packLabel: pack.label,
      topicTitle: topic.title,
      summary: topic.summary,
      sections: topic.sections,
      keyFacts: topic.keyFacts,
      sources: topic.sources,
      subject: pack.label,
      fullText: [
        topic.title,
        topic.summary,
        ...topic.sections.map((section) => `${section.heading}. ${section.content}`),
        ...topic.keyFacts,
        topic.fullText,
      ]
        .filter(Boolean)
        .join(' ')
        .trim(),
      processedContent: topic.processedContent,
    }))
  );

  const userLibrarySources: SearchableSource[] = userSources.map((source) => ({
    packId: source.id,
    packLabel: source.source,
    topicTitle: source.title,
    summary: source.summary,
    sections: source.description ? [{ heading: 'Overview', content: source.description }] : [],
    keyFacts: source.tags ?? [],
    sources: source.tags ?? [],
    subject: source.subject ?? source.source,
    fullText: [source.title, source.summary, source.description ?? '', source.content ?? '', ...(source.tags ?? [])].filter(Boolean).join(' ').trim(),
  }));

  return [...packSources, ...userLibrarySources];
}

function computeSubjectWeight(source: SearchableSource, detectedSubject: string) {
  const sourceLower = normalizeText(source.subject || source.packLabel);
  const detectedLower = normalizeText(detectedSubject);
  if (sourceLower.includes(detectedLower) || detectedLower.includes(sourceLower)) {
    return 2.5;
  }

  if (detectedLower !== 'general science') {
    return 0.45;
  }

  return 1;
}

function findRelatedHistory(query: string) {
  const queryWords = new Set(splitKeywords(query));

  return recentSearchHistory.find((entry) => {
    const entryWords = splitKeywords(`${entry.query} ${entry.topic}`);
    let overlap = 0;
    for (const word of entryWords) {
      if (queryWords.has(word)) {
        overlap += 1;
      }
    }
    return overlap >= 2;
  }) ?? null;
}

function createSentenceCandidates(source: SearchableSource, searchTerms: string[], detectedSubject: string, contextText: string) {
  const subjectWeight = computeSubjectWeight(source, detectedSubject);
  const contextWords = new Set(splitKeywords(contextText));
  const processedSentences = source.processedContent?.sentences ?? [];
  const searchKeywords = uniqueStrings(searchTerms.flatMap((term) => [...splitKeywords(term), ...expandSemanticQuery(term, source.topicTitle)]));
  const indexedMatches = new Set<number>();

  if (source.processedContent?.index) {
    for (const keyword of searchKeywords) {
      const matches = source.processedContent.index[keyword] ?? [];
      matches.forEach((matchIndex) => indexedMatches.add(matchIndex));
    }
  }

  const sentencePool =
    indexedMatches.size > 0
      ? Array.from(indexedMatches)
          .map((matchIndex) => processedSentences[matchIndex])
          .filter(Boolean)
      : processedSentences.length > 0
        ? processedSentences
        : sentenceSplit(source.fullText)
            .filter((sentence) => sentence.length >= 12)
            .map((sentence) => ({
              sentence,
              category: 'description',
              keywords: extractSentenceKeywords(sentence),
              complexity: 'medium' as const,
              hasNumber: /\d+/.test(sentence),
              hasExample: /for example|such as|for instance/i.test(sentence),
              isDefinition: /is defined|refers to|is a type|is the process|is a|are a/i.test(sentence),
              isProcess: /when|causes|results in|leads to|produces|converts/i.test(sentence),
              isApplication: /used in|application|important|essential|plays a role/i.test(sentence),
            }));

  return sentencePool.map((processed) => {
    const sentence = processed.sentence;
    let score = 0;

    for (const term of searchTerms) {
      score += scoreSentence(sentence, term);
      score += scoreSemanticSimilarity(sentence, term, source.topicTitle) * 12;
    }

    for (const word of splitKeywords(source.topicTitle)) {
      if (sentence.toLowerCase().includes(word)) {
        score += 1;
      }
    }

    for (const contextWord of contextWords) {
      if (sentence.toLowerCase().includes(contextWord)) {
        score += 1;
      }
    }

    score *= subjectWeight;
    score += scoreTopicSemanticMatch(source.topicTitle, source.summary, searchTerms.join(' ')) * 8;

    return {
      sentence,
      score,
      source,
      sentenceType: processed.isDefinition
        ? 'definition'
        : processed.hasExample
          ? 'example'
          : processed.hasNumber
            ? 'fact'
            : classifySentence(sentence),
    };
  });
}

function pickBestSentence(candidates: SentenceCandidate[], predicate: (candidate: SentenceCandidate) => boolean, used: Set<string>) {
  return candidates.find((candidate) => !used.has(candidate.sentence) && predicate(candidate)) ?? null;
}

function buildStructuredAnswer(
  query: string,
  candidates: SentenceCandidate[],
  detectedSubject: string,
  relatedHistory: SearchHistoryEntry | null,
  suggestedPack: string
) {
  if (candidates.length === 0) {
    return `I do not have enough information about ${query} in your current packs. Based on the topic this sounds like it relates to ${detectedSubject}. Download the ${suggestedPack} pack from Library and I will be able to answer this properly next time you ask.`;
  }
  const relevantContent = toRelevantContent(candidates.slice(0, 12));
  const topicContext: TopicContext = {
    currentTopic: query,
    currentSubject: detectedSubject,
    aspectsCovered: [],
    depthLevel: 1,
    lastResponseSummary: '',
  };
  const naturalAnswer =
    synthesizeResponse(
      relevantContent,
      {
        intent: 'explanation',
        topic: query,
        subject: detectedSubject,
        entities: [],
        sentiment: 'neutral',
        complexity: 'medium',
        isFollowUp: false,
        referencedTopic: null,
      },
      topicContext
    ) || rewriteAsNaturalResponse(relevantContent.map((content) => content.sentence), 'explanation', query);
  const coherentAnswer = smoothTextWithNGram(rewriteForCoherence(sentenceSplit(naturalAnswer), query));
  const confidenceLine = getConfidenceMessage(calculateKnowledgeScore(relevantContent, query), query, suggestedPack);
  const followUp = getFollowUpQuestion(query);

  return [
    relatedHistory ? `Building on what we covered about ${relatedHistory.topic}...` : '',
    coherentAnswer || candidates.slice(0, 4).map((candidate) => candidate.sentence).join(' '),
    '',
    confidenceLine,
    followUp,
  ]
    .filter(Boolean)
    .join('\n\n');
}

function buildTopicMatches(candidates: SentenceCandidate[]) {
  const grouped = new Map<string, SentenceCandidate[]>();

  for (const candidate of candidates) {
    const key = `${candidate.source.packId}::${candidate.source.topicTitle}`;
    const current = grouped.get(key) ?? [];
    current.push(candidate);
    grouped.set(key, current);
  }

  return Array.from(grouped.values())
    .map((group) => {
      const [top] = group;
      const passage = group
        .slice(0, 4)
        .map((candidate) => candidate.sentence)
        .join(' ');
      const score = group.slice(0, 4).reduce((total, candidate) => total + candidate.score, 0);

      return {
        packId: top.source.packId,
        packLabel: top.source.packLabel,
        topicTitle: top.source.topicTitle,
        passage,
        score,
        summary: top.source.summary,
        sections: top.source.sections,
        keyFacts: top.source.keyFacts,
        sources: top.source.sources,
      } satisfies OfflineKnowledgeMatch;
    })
    .sort((left, right) => right.score - left.score)
    .slice(0, 8);
}

function mapIntentToQuestionType(intent: ParsedIntent['intent'], query: string) {
  const lower = query.toLowerCase();
  if (/\b(history|historical|when did|when was|before|after|during)\b/.test(lower)) {
    return 'history';
  }
  if (/\b(simple|simplify|easier|easy version)\b/.test(lower)) {
    return 'simplify';
  }
  if (intent === 'why') return 'importance';
  return intent;
}

function extractComparisonTopics(query: string, fallbackTopic: string) {
  const lower = query.toLowerCase();
  const normalized = query.replace(/[?]/g, ' ').replace(/\s+/g, ' ').trim();
  const betweenMatch = normalized.match(/compare\s+(.+?)\s+(?:and|with|vs|versus)\s+(.+)/i);
  if (betweenMatch) {
    return [betweenMatch[1].trim(), betweenMatch[2].trim()].filter(Boolean).slice(0, 2);
  }

  const splitMatch = normalized.split(/\bversus\b|\bvs\.?\b|\bdifference between\b|\bcompare\b/i).map((part) => part.trim()).filter(Boolean);
  if (splitMatch.length >= 2) {
    return splitMatch.slice(-2);
  }

  const andMatch = normalized.match(/(.+?)\s+\band\b\s+(.+)/i);
  if (andMatch && /\b(compare|difference|better|worse)\b/i.test(lower)) {
    return [andMatch[1].trim(), andMatch[2].trim()].filter(Boolean).slice(0, 2);
  }

  return fallbackTopic ? [fallbackTopic] : [];
}

function collectGraphFacts(
  topic: string,
  questionType: string,
  relatedTopicHints: string[] = []
) {
  const directContext = conceptGraph.getEnrichedContext(topic);
  const graphFacts = uniqueStrings([
    ...(directContext.directNode?.properties ?? []),
    ...(directContext.directNode?.facts ?? []),
    ...(questionType === 'example' ? directContext.directNode?.examples ?? [] : []),
    ...directContext.relatedNodes.flatMap((node) => node.properties.slice(0, 2)),
    ...relatedTopicHints.flatMap((hint) => conceptGraph.getPropertyFacts(hint)),
  ]).slice(0, 8);

  return { directContext, graphFacts };
}

function buildRelatedTopicsLine(topic: string, fallbackMatches: OfflineKnowledgeMatch[]) {
  const suggestions = uniqueStrings([
    ...conceptGraph.suggestRelatedTopics(topic),
    ...fallbackMatches
      .map((match) => match.topicTitle)
      .filter((title) => normalizeTopicValue(title) !== normalizeTopicValue(topic)),
  ]).slice(0, 3);

  if (suggestions.length === 0) {
    return '';
  }

  return `Related topics: ${suggestions.join(', ')}.`;
}

function buildFollowUpLine(topic: string, relatedTopicsLine: string) {
  const builtIn = getFollowUpQuestion(topic);
  if (builtIn) {
    return builtIn;
  }

  const relatedTopics = relatedTopicsLine
    .replace(/^Related topics:\s*/i, '')
    .replace(/\.$/, '')
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);

  if (relatedTopics.length > 0) {
    return `Want to explore ${relatedTopics[0]} next?`;
  }

  return 'Want me to go deeper on this topic?';
}

function smoothTextWithNGram(text: string): string {
  return text
    .split(/(?<=[.!?])\s+/)
    .map((sentence) => ngramModel.smoothSentence(sentence))
    .join(' ')
    .trim();
}

function findClosestRelatedTopic(query: string, sources: SearchableSource[]) {
  let best: { source: SearchableSource; score: number } | null = null;

  for (const source of sources) {
    const score = scoreTopicSemanticMatch(source.topicTitle, source.summary, query) * 100;

    if (!best || score > best.score) {
      best = { source, score };
    }
  }

  return best && best.score > 8 ? best.source : null;
}

function buildMissingPackAnswer(topic: string, subject: string, packs: SubjectPack[]) {
  const normalizedTopic = normalizeTopicValue(topic);
  const hasAnyPacks = packs.length > 0;
  const broadSubjects: Record<string, string> = {
    math: 'Mathematics',
    maths: 'Mathematics',
    mathematics: 'Mathematics',
    biology: 'Biology',
    chemistry: 'Chemistry',
    physics: 'Physics',
    history: 'History',
    geography: 'Geography',
    english: 'English Language',
  };
  const subjectExamples = SUBJECT_CATALOG.reduce<Record<string, string>>((result, entry) => {
    result[entry.label] = entry.topics.slice(0, 3).join(', ');
    return result;
  }, {});

  if (broadSubjects[normalizedTopic]) {
    const recommendedSubject = broadSubjects[normalizedTopic];
    const examples = subjectExamples[recommendedSubject] || 'a topic from that subject';
    return hasAnyPacks
      ? `I do not have enough offline ${recommendedSubject} content yet. Download the ${recommendedSubject} pack from Explore, then ask me a topic like ${examples}.`
      : `You have no packs downloaded yet. Start by downloading the ${recommendedSubject} pack from Explore, then ask me a topic like ${examples}.`;
  }

  return hasAnyPacks
    ? `I do not have offline content for ${topic} yet. Download the ${subject} pack from Explore so I can answer this properly.`
    : `I do not have offline content for ${topic} yet because you have no packs downloaded. Download the ${subject} pack from Explore so I can answer this properly.`;
}

type AlignmentCheckResult = {
  aligned: boolean;
  correctedSubject: string;
  correctedTopic: string;
  message: string;
};

function validateResponseAlignment(
  requestedTopic: string,
  requestedSubject: string,
  matches: OfflineKnowledgeMatch[],
  packs: SubjectPack[]
): AlignmentCheckResult {
  if (matches.length === 0) {
    return {
      aligned: false,
      correctedSubject: requestedSubject,
      correctedTopic: requestedTopic,
      message: buildMissingPackAnswer(requestedTopic, requestedSubject, packs),
    };
  }

  const exactTopicMatch = matches.find(
    (match) => normalizeTopicValue(match.topicTitle) === normalizeTopicValue(requestedTopic)
  );
  if (exactTopicMatch) {
    return {
      aligned: true,
      correctedSubject: exactTopicMatch.packLabel || requestedSubject,
      correctedTopic: exactTopicMatch.topicTitle || requestedTopic,
      message: '',
    };
  }

  const topMatch = matches[0];
  const suggestedSubject = topMatch?.packLabel || requestedSubject;
  const suggestedTopic = topMatch?.topicTitle || requestedTopic;
  const requestedSubjectNormalized = normalizeTopicValue(requestedSubject);
  const suggestedSubjectNormalized = normalizeTopicValue(suggestedSubject);

  const sameSubject =
    requestedSubjectNormalized === suggestedSubjectNormalized ||
    requestedSubjectNormalized.includes(suggestedSubjectNormalized) ||
    suggestedSubjectNormalized.includes(requestedSubjectNormalized);

  const topicSimilarity = scoreTopicSemanticMatch(suggestedTopic, topMatch?.summary ?? '', requestedTopic);

  if (sameSubject && topicSimilarity >= 0.32) {
    return {
      aligned: true,
      correctedSubject: suggestedSubject,
      correctedTopic: suggestedTopic,
      message: '',
    };
  }

  const hasRequestedSubjectPack = packs.some((pack) => normalizeTopicValue(pack.label) === requestedSubjectNormalized);
  const safeMessage = hasRequestedSubjectPack
    ? `I found offline content, but it does not line up cleanly enough with ${requestedTopic} in ${requestedSubject}. I do not want to mix subjects or guess. Try asking with a more exact topic name, or download more ${requestedSubject} topics.`
    : buildMissingPackAnswer(requestedTopic, requestedSubject, packs);

  return {
    aligned: false,
    correctedSubject: requestedSubject,
    correctedTopic: requestedTopic,
    message: safeMessage,
  };
}

function executeSentenceSearch(
  sources: SearchableSource[],
  query: string,
  searchTerms: string[],
  detectedSubject: string,
  relatedHistory: SearchHistoryEntry | null,
  intent?: ParsedIntent,
  currentTopic?: string
) {
  const contextText = relatedHistory ? `${relatedHistory.query} ${relatedHistory.answer}` : '';

  const candidates = sources
    .flatMap((source) => createSentenceCandidates(source, searchTerms, detectedSubject, contextText))
    .filter((candidate) => candidate.score > 0);

  const reranked =
    intent && currentTopic
      ? rerankTutorCandidates(
          candidates.map((candidate) => ({
            sentence: candidate.sentence,
            score: candidate.score,
            sourceTopic: candidate.source.topicTitle,
            sentenceType: candidate.sentenceType,
          })),
          query,
          intent,
          currentTopic
        )
      : candidates.map((candidate) => ({
          sentence: candidate.sentence,
          score: candidate.score,
          sourceTopic: candidate.source.topicTitle,
          sentenceType: candidate.sentenceType,
        }));

  const scoreBySentence = new Map(reranked.map((item) => [item.sentence, item.score]));
  return candidates
    .map((candidate) => ({ ...candidate, score: scoreBySentence.get(candidate.sentence) ?? candidate.score }))
    .sort((left, right) => right.score - left.score)
    .slice(0, 8);
}

function rememberSearch(query: string, answer: string, topic: string, subject: string) {
  recentSearchHistory = [{ query, answer, topic, subject }, ...recentSearchHistory].slice(0, 3);
}

async function migrateLegacyLibrary() {
  const [legacyRaw, encyclopediaRaw] = await Promise.all([
    AsyncStorage.getItem(LEGACY_LIBRARY_KEY),
    AsyncStorage.getItem(ENCYCLOPEDIA_KEY),
  ]);

  if (!legacyRaw || encyclopediaRaw) return;

  try {
    const legacyArticles = JSON.parse(legacyRaw) as Array<{ title?: string; content?: string }>;
    const migrated = legacyArticles
      .filter((article) => article.title && article.content)
      .map((article, index) => ({
        id: `legacy-library-${index}`,
        title: article.title ?? 'Saved article',
        summary: String(article.content).slice(0, 900),
        content: article.content ?? '',
        source: 'Legacy library',
        sourceId: 'legacy-library',
        sourceType: 'encyclopedia' as const,
        savedAt: new Date().toISOString(),
      }));

    await AsyncStorage.setItem(ENCYCLOPEDIA_KEY, JSON.stringify(migrated));
  } catch {
    return;
  }
}

export async function getStoredSubjectPacks(): Promise<SubjectPack[]> {
  const raw = await AsyncStorage.getItem(SUBJECT_PACKS_KEY);
  if (!raw) return [];

  try {
    const parsed = JSON.parse(raw) as unknown[];
    return Array.isArray(parsed) ? ((parsed.map(normalizeSubjectPack).filter(Boolean) as SubjectPack[])) : [];
  } catch {
    return [];
  }
}

export async function saveSubjectPack(pack: SubjectPack) {
  const packs = await getStoredSubjectPacks();
  const processedPack: SubjectPack = {
    ...pack,
    topics: pack.topics.map((topic) => {
      const fullText = topic.fullText || [topic.summary, ...topic.sections.map((section) => `${section.heading}\n${section.content}`), topic.keyFacts.join('\n')].filter(Boolean).join('\n\n');
      return {
        ...topic,
        fullText,
        processedContent: preprocessContent(fullText, topic.title),
      };
    }),
    expectedTopicCount: pack.expectedTopicCount ?? pack.topics.length,
    savedTopicCount: pack.savedTopicCount ?? pack.topics.length,
    isPartial: pack.isPartial ?? false,
    missingTopics: pack.missingTopics ?? [],
  };
  const updated = [processedPack, ...packs.filter((item) => item.id !== pack.id)];
  await AsyncStorage.setItem(SUBJECT_PACKS_KEY, JSON.stringify(updated));
  conceptGraph.buildFromPacks(updated);
  ngramModel.buildFromContent(updated);
  return updated;
}

export async function removeSubjectPack(id: string) {
  const packs = await getStoredSubjectPacks();
  const updated = packs.filter((item) => item.id !== id);
  await AsyncStorage.setItem(SUBJECT_PACKS_KEY, JSON.stringify(updated));
  conceptGraph.buildFromPacks(updated);
  ngramModel.buildFromContent(updated);
  return updated;
}

export async function getSavedEncyclopediaArticles(): Promise<OfflineArticle[]> {
  await migrateLegacyLibrary();
  const raw = await AsyncStorage.getItem(ENCYCLOPEDIA_KEY);
  return raw ? JSON.parse(raw) : [];
}

export async function saveEncyclopediaArticle(article: OfflineArticle) {
  const articles = await getSavedEncyclopediaArticles();
  const updated = [article, ...articles.filter((item) => item.title !== article.title)].slice(0, 50);
  await AsyncStorage.setItem(ENCYCLOPEDIA_KEY, JSON.stringify(updated));
  return updated;
}

export async function removeEncyclopediaArticle(id: string) {
  const articles = await getSavedEncyclopediaArticles();
  const updated = articles.filter((item) => item.id !== id);
  await AsyncStorage.setItem(ENCYCLOPEDIA_KEY, JSON.stringify(updated));
  return updated;
}

export async function getUserLibrarySources(): Promise<OfflineArticle[]> {
  const raw = await AsyncStorage.getItem(USER_LIBRARY_KEY);
  if (!raw) return [];

  try {
    return JSON.parse(raw) as OfflineArticle[];
  } catch {
    return [];
  }
}

export async function saveUserLibrarySource(article: OfflineArticle) {
  const sources = await getUserLibrarySources();
  const updated = [article, ...sources.filter((item) => item.title !== article.title)].slice(0, 100);
  await AsyncStorage.setItem(USER_LIBRARY_KEY, JSON.stringify(updated));
  return updated;
}

export async function removeUserLibrarySource(id: string) {
  const sources = await getUserLibrarySources();
  const updated = sources.filter((item) => item.id !== id);
  await AsyncStorage.setItem(USER_LIBRARY_KEY, JSON.stringify(updated));
  return updated;
}

export async function getLibraryArticles(): Promise<OfflineArticle[]> {
  const [packs, encyclopedia, userSources] = await Promise.all([
    getStoredSubjectPacks(),
    getSavedEncyclopediaArticles(),
    getUserLibrarySources(),
  ]);

  const packArticles = packs.flatMap((pack) =>
    pack.topics.map((topic, index) => ({
      id: `${pack.id}-${index}`,
      title: topic.title,
      summary: topic.summary.slice(0, 900),
      content: topic.fullText,
      source: 'PocketScholar pack',
      sourceId: 'pocketscholar',
      sourceType: 'subject' as const,
      subject: pack.label,
      tags: topic.sources,
      savedAt: pack.downloadedAt,
    }))
  );

  return [...userSources, ...encyclopedia, ...packArticles];
}

export async function searchOfflineKnowledge(query: string, conversationHistory: StoredChatMessage[] = []): Promise<OfflineKnowledgeResult> {
  const normalizedQuery = query.trim();
  if (!normalizedQuery) {
    return { matches: [], answer: null, limited: true };
  }

  const recentConversationHistory = trimConversationHistory(conversationHistory);
  const memoryAwareQuery = enrichFollowUpQueryWithMemory(normalizedQuery, recentConversationHistory);
  const resolvedContext = resolveConversationContext(memoryAwareQuery, recentConversationHistory);

  if (resolvedContext.directAnswer) {
    return {
      matches: [],
      answer: resolvedContext.directAnswer,
      directAnswer: resolvedContext.directAnswer,
      resolvedQuery: resolvedContext.searchQuery,
      historyTopic: resolvedContext.historyTopic,
      historyPrefix: resolvedContext.historyPrefix,
      sourceSentences: sentenceSplit(resolvedContext.directAnswer),
      limited: false,
    };
  }

  const effectiveQuery = resolvedContext.searchQuery.trim() || normalizedQuery;

  const [packs, userSources] = await Promise.all([getStoredSubjectPacks(), getUserLibrarySources()]);
  const sources = buildSearchableSources(packs, userSources);
  const detectedSubject = detectSubject(effectiveQuery);
  if (packs.length === 0) {
    return {
      matches: [],
      answer: buildMissingPackAnswer(extractMainNoun(effectiveQuery) || effectiveQuery, detectedSubject, packs),
      directAnswer: null,
      resolvedQuery: effectiveQuery,
      historyTopic: resolvedContext.historyTopic,
      historyPrefix: resolvedContext.historyPrefix,
      sourceSentences: [],
      limited: true,
    };
  }
  const relatedHistory = findRelatedHistory(effectiveQuery);
  const expandedTerms = uniqueStrings([...expandQuery(effectiveQuery), ...buildSemanticTerms(effectiveQuery, effectiveQuery, [])]);
  const attempts: Array<{ type: SearchAttempt; terms: string[] }> = [
    { type: 'primary', terms: [effectiveQuery] },
    { type: 'expanded', terms: expandedTerms },
  ];

  const mainNoun = extractMainNoun(effectiveQuery);
  if (mainNoun && normalizeText(mainNoun) !== normalizeText(effectiveQuery)) {
    attempts.push({ type: 'main_noun', terms: [mainNoun] });
  }

  let topCandidates: SentenceCandidate[] = [];

  for (const attempt of attempts) {
    const candidates = executeSentenceSearch(sources, normalizedQuery, attempt.terms, detectedSubject, relatedHistory);
    if (candidates.length > 0) {
      topCandidates = candidates;
    }
    if (candidates[0]?.score >= 3) {
      topCandidates = candidates;
      break;
    }
  }

  if (topCandidates[0]?.score < 3) {
    const relatedTopic = findClosestRelatedTopic(effectiveQuery, sources);
    if (relatedTopic) {
      topCandidates = executeSentenceSearch(sources, relatedTopic.topicTitle, [relatedTopic.topicTitle], detectedSubject, relatedHistory);
    }
  }

  if (topCandidates.length === 0) {
    return {
      matches: [],
      answer: buildMissingPackAnswer(extractMainNoun(effectiveQuery) || effectiveQuery, detectedSubject, packs),
      directAnswer: null,
      resolvedQuery: effectiveQuery,
      historyTopic: resolvedContext.historyTopic,
      historyPrefix: resolvedContext.historyPrefix,
      sourceSentences: [],
      limited: true,
    };
  }

  const matches = buildTopicMatches(topCandidates);
  const suggestedPack = matches[0]?.packLabel || detectedSubject;
  const baseAnswer = buildStructuredAnswer(effectiveQuery, topCandidates, detectedSubject, relatedHistory, suggestedPack);
  const answer = resolvedContext.historyPrefix ? `${resolvedContext.historyPrefix}${baseAnswer}` : baseAnswer;
  const sourceSentences = collectResponseSentences(matches);

  rememberSearch(effectiveQuery, answer, matches[0]?.topicTitle || extractMainNoun(effectiveQuery), suggestedPack);

  return {
    matches,
    answer,
    directAnswer: null,
    resolvedQuery: effectiveQuery,
    historyTopic: resolvedContext.historyTopic,
    historyPrefix: resolvedContext.historyPrefix,
    sourceSentences,
    limited: topCandidates.length === 0 || (topCandidates[0]?.score ?? 0) < 8,
  };
}

export async function generateOfflineStudyResponse(
  query: string,
  intent: ParsedIntent,
  conversationHistory: StoredChatMessage[] = [],
  existingContext: TopicContext | null = null,
  depthBias = 0,
  graphTopicHint?: string,
  threadId?: string
): Promise<OfflineStudyResponse> {
  const normalizedQuery = query.trim();
  const [packs, userSources] = await Promise.all([getStoredSubjectPacks(), getUserLibrarySources()]);
  const sources = buildSearchableSources(packs, userSources);
  const threadSnapshot = threadId ? await getThreadMemorySnapshot(threadId) : null;
  const memoryAwareQuery = enrichFollowUpQueryWithMemory(normalizedQuery, conversationHistory);
  const baseTopic =
    intent.referencedTopic ||
    intent.topic ||
    threadSnapshot?.currentTopic ||
    extractMainNoun(memoryAwareQuery) ||
    memoryAwareQuery;
  const subject = intent.subject || detectSubject(baseTopic);
  const tutorMode = isTutorMode(normalizedQuery, intent);
  const readingLevel = detectReadingLevel(
    normalizedQuery,
    conversationHistory.map((message) => ({ role: message.role, text: message.text }))
  );
  const subjectProfile = await getOfflineSubjectProfile(subject);
  const memoryMatch = await searchConversationMemory(normalizedQuery, {
    threadId,
    recentTopics: threadSnapshot?.topicTrail ?? [],
  });
  const clarificationQuestion = buildClarificationQuestion(baseTopic, sources, intent);
  const graphLookupTopic = graphTopicHint || baseTopic;
  const initialGraphContext = conceptGraph.getEnrichedContext(graphLookupTopic);

  const initialContext: TopicContext = {
    currentTopic: baseTopic,
    currentSubject: subject,
    aspectsCovered: [],
    depthLevel: 1,
    lastResponseSummary: '',
  };
  const foundationMatch = searchFoundationKnowledge(normalizedQuery, subject, intent);

  if (intent.intent === 'conversation') {
    const outOfScopeAnswer = 'This message fits casual chat better than study search, so I am handing it back to the conversation reply path.';
    initialContext.lastResponseSummary = summarizeText(outOfScopeAnswer, 1);
    return {
      answer: outOfScopeAnswer,
      topic: baseTopic || 'conversation',
      subject,
      route: 'out_of_scope',
      decisionSource: 'missing',
      matches: [],
      sourceSentences: [],
      confidenceScore: 0,
      confidenceMessage: '',
      clarificationQuestion: null,
      proactiveNotes: [],
      topicContext: initialContext,
    };
  }

  if (packs.length === 0) {
    if (foundationMatch) {
      const foundationAnswer = adaptToReadingLevel(buildFoundationAnswer(foundationMatch, intent), readingLevel);
      initialContext.currentTopic = foundationMatch.entry.topic;
      initialContext.currentSubject = foundationMatch.entry.subject;
      initialContext.lastResponseSummary = summarizeText(foundationAnswer, 1);
      return {
        answer: foundationAnswer,
        topic: foundationMatch.entry.topic,
        subject: foundationMatch.entry.subject,
        route: 'study',
        decisionSource: 'foundation',
        matches: [],
        sourceSentences: [foundationMatch.entry.summary, ...foundationMatch.entry.facts],
        confidenceScore: 48,
        confidenceMessage: 'I answered from PocketScholar built-in offline foundation knowledge.',
        clarificationQuestion: null,
        proactiveNotes: [],
        topicContext: initialContext,
      };
    }
    const missingAnswer = buildMissingPackAnswer(baseTopic, subject, packs);
    initialContext.lastResponseSummary = summarizeText(missingAnswer, 1);
    return {
      answer: missingAnswer,
      topic: baseTopic,
      subject,
      route: 'study',
      decisionSource: 'missing',
      matches: [],
      sourceSentences: [],
      confidenceScore: 0,
      confidenceMessage: '',
      clarificationQuestion: null,
      proactiveNotes: [],
      topicContext: initialContext,
    };
  }

  if (clarificationQuestion) {
    return {
      answer: clarificationQuestion,
      topic: baseTopic,
      subject,
      route: 'study',
      decisionSource: 'missing',
      matches: [],
      sourceSentences: [],
      confidenceScore: 0,
      confidenceMessage: '',
      clarificationQuestion,
      proactiveNotes: [],
      topicContext: initialContext,
    };
  }

  const relatedHistory = findRelatedHistory(baseTopic);
  const searchTerms = uniqueStrings([
    baseTopic,
    normalizedQuery,
    ...(threadSnapshot?.rollingSummary ? [threadSnapshot.rollingSummary] : []),
    ...expandQuery(baseTopic),
    ...expandQuery(normalizedQuery),
    ...buildSemanticTerms(normalizedQuery, baseTopic, intent.entities),
    ...intent.entities,
    ...(initialGraphContext.directNode?.relatedConcepts ?? []),
    ...initialGraphContext.relatedNodes.map((node) => node.concept),
    ...(memoryMatch?.memory.relatedTopics ?? []),
  ]);
  let candidates = executeSentenceSearch(sources, baseTopic, searchTerms, subject, relatedHistory, intent, baseTopic).slice(0, 18);

  if (candidates.length === 0) {
    const relatedTopic = findClosestRelatedTopic(baseTopic, sources);
    if (relatedTopic) {
      candidates = executeSentenceSearch(sources, relatedTopic.topicTitle, [relatedTopic.topicTitle], subject, relatedHistory, intent, baseTopic).slice(0, 18);
    }
  }

  if (candidates.length === 0) {
    if (foundationMatch) {
      const foundationAnswer = adaptToReadingLevel(buildFoundationAnswer(foundationMatch, intent), readingLevel);
      initialContext.lastResponseSummary = summarizeText(foundationAnswer, 1);
      return {
        answer: foundationAnswer,
        topic: foundationMatch.entry.topic,
        subject: foundationMatch.entry.subject,
        route: 'study',
        decisionSource: 'foundation',
        matches: [],
        sourceSentences: [foundationMatch.entry.summary, ...foundationMatch.entry.facts],
        confidenceScore: 45,
        confidenceMessage: 'I answered from PocketScholar built-in offline foundation knowledge.',
        clarificationQuestion: null,
        proactiveNotes: [],
        topicContext: {
          ...initialContext,
          currentTopic: foundationMatch.entry.topic,
          currentSubject: foundationMatch.entry.subject,
        },
      };
    }
    const missingAnswer = buildMissingPackAnswer(baseTopic, subject, packs);
    initialContext.lastResponseSummary = summarizeText(missingAnswer, 1);
    return {
      answer: missingAnswer,
      topic: baseTopic,
      subject,
      route: 'study',
      decisionSource: 'missing',
      matches: [],
      sourceSentences: [],
      confidenceScore: 0,
      confidenceMessage: '',
      clarificationQuestion: null,
      proactiveNotes: [],
      topicContext: initialContext,
    };
  }

  const matches = buildTopicMatches(candidates);
  const relevantContent = toRelevantContent(candidates.slice(0, 12));
  const sameTopic = existingContext ? normalizeTopicValue(existingContext.currentTopic) === normalizeTopicValue(baseTopic) : false;
  const depthLevel = clamp((sameTopic ? existingContext?.depthLevel ?? 1 : 0) + 1 + depthBias, 1, 5);
  const topicContext: TopicContext = {
    currentTopic: baseTopic,
    currentSubject: subject,
    aspectsCovered: sameTopic ? [...(existingContext?.aspectsCovered ?? [])] : [],
    depthLevel,
    lastResponseSummary: '',
  };
  const evidenceClarification = buildEvidenceClarificationQuestion(baseTopic, subject, matches);
  if (evidenceClarification) {
    topicContext.lastResponseSummary = summarizeText(evidenceClarification, 1);
    return {
      answer: evidenceClarification,
      topic: baseTopic,
      subject,
      route: 'study',
      decisionSource: 'packs',
      matches,
      sourceSentences: relevantContent.map((content) => content.sentence),
      confidenceScore: 0,
      confidenceMessage: '',
      clarificationQuestion: evidenceClarification,
      proactiveNotes: [],
      topicContext,
    };
  }
  const alignment = validateResponseAlignment(baseTopic, subject, matches, packs);
  const safeTopic = alignment.correctedTopic;
  const safeSubject = alignment.correctedSubject;
  topicContext.currentSubject = safeSubject;

  if (!alignment.aligned) {
    topicContext.lastResponseSummary = summarizeText(alignment.message, 1);
    await recordKnowledgeGap(normalizedQuery);
    return {
      answer: alignment.message,
      topic: baseTopic,
      subject,
      route: 'study',
      decisionSource: 'guarded',
      matches,
      sourceSentences: relevantContent.map((content) => content.sentence),
      confidenceScore: 15,
      confidenceMessage: '',
      clarificationQuestion: null,
      proactiveNotes: [],
      topicContext,
    };
  }

  const unseenSentences = getUnseenSentences(baseTopic, relevantContent.map((content) => content.sentence), 5);
  const resolvedGraphTopic = safeTopic || matches[0]?.topicTitle || graphLookupTopic;
  const questionType = mapIntentToQuestionType(intent.intent, normalizedQuery);
  const comparisonTopics = intent.intent === 'comparison' ? extractComparisonTopics(normalizedQuery, resolvedGraphTopic) : [];
  const { directContext, graphFacts } = collectGraphFacts(resolvedGraphTopic, questionType, comparisonTopics);
  const foundationTopicMatch = searchFoundationKnowledge(resolvedGraphTopic || baseTopic, safeSubject, intent);
  const foundationContext = getFoundationContext(resolvedGraphTopic || baseTopic, safeSubject, 8);

  const confidenceScore = calculateKnowledgeScore(relevantContent, resolvedGraphTopic);
  const confidenceMessage = getConfidenceMessage(confidenceScore, resolvedGraphTopic, safeSubject);
  const hasExactTopicMatch = matches.some((match) => normalizeTopicValue(match.topicTitle) === normalizeTopicValue(baseTopic));

  if (confidenceScore < 20) {
    if (foundationTopicMatch) {
      const foundationAnswer = adaptToReadingLevel(buildFoundationAnswer(foundationTopicMatch, intent), readingLevel);
      topicContext.lastResponseSummary = summarizeText(foundationAnswer, 1);
      return {
        answer: foundationAnswer,
        topic: foundationTopicMatch.entry.topic,
        subject: foundationTopicMatch.entry.subject,
        route: 'study',
        decisionSource: 'foundation',
        matches: [],
        sourceSentences: uniqueStrings([
          foundationTopicMatch.entry.summary,
          ...foundationTopicMatch.entry.facts,
          ...foundationContext.facts,
          ...relevantContent.map((content) => content.sentence),
        ]),
        confidenceScore: Math.max(confidenceScore, 42),
        confidenceMessage: 'Pack evidence was thin, so I answered from PocketScholar built-in offline foundation knowledge.',
        clarificationQuestion: null,
        proactiveNotes: [],
        topicContext: {
          ...topicContext,
          currentTopic: foundationTopicMatch.entry.topic,
          currentSubject: foundationTopicMatch.entry.subject,
        },
      };
    }
    let limitedAnswer = confidenceMessage || `I do not have enough reliable information about ${baseTopic} to give you a good answer. Download the ${subject} pack from Library.`;
    limitedAnswer = adaptToReadingLevel(limitedAnswer, readingLevel);
    await recordKnowledgeGap(normalizedQuery);
    topicContext.lastResponseSummary = summarizeText(limitedAnswer, 1);
    return {
      answer: limitedAnswer,
      topic: baseTopic,
      subject,
      route: 'study',
      decisionSource: 'guarded',
      matches,
      sourceSentences: relevantContent.map((content) => content.sentence),
      confidenceScore,
      confidenceMessage,
      clarificationQuestion: null,
      proactiveNotes: [],
      topicContext,
    };
  }

  const { aspectsUsed } = selectSynthesisParts(relevantContent, topicContext);
  const directFacts = getUnseenSentences(
    baseTopic,
    relevantContent.filter((content) => content.score >= 8).map((content) => content.sentence),
    3
  );
  const retrievedFacts = uniqueStrings([
    ...directFacts,
    ...unseenSentences,
    ...relevantContent.map((content) => content.sentence),
    ...graphFacts,
    ...foundationContext.facts,
    ...(questionType === 'example' ? conceptGraph.getExamples(resolvedGraphTopic) : []),
    ...(threadSnapshot?.rollingSummary ? sentenceSplit(threadSnapshot.rollingSummary).slice(0, 2) : []),
    ...(memoryMatch ? sentenceSplit(memoryMatch.memory.answer).slice(0, 2) : []),
  ]).slice(0, 10);

  let answer = '';
  let isInferred = false;

  if (intent.intent === 'comparison' && comparisonTopics.length >= 2) {
    const [topicA, topicB] = comparisonTopics;
    const factsA = uniqueStrings([
      ...conceptGraph.getPropertyFacts(topicA),
      ...matches.filter((match) => normalizeTopicValue(match.topicTitle).includes(normalizeTopicValue(topicA))).flatMap((match) => collectResponseSentences([match])),
    ]).slice(0, 5);
    const factsB = uniqueStrings([
      ...conceptGraph.getPropertyFacts(topicB),
      ...matches.filter((match) => normalizeTopicValue(match.topicTitle).includes(normalizeTopicValue(topicB))).flatMap((match) => collectResponseSentences([match])),
    ]).slice(0, 5);
    answer = generateComparison(topicA, topicB, factsA, factsB);
  }

  if (!answer && directFacts.length < 3) {
    const inference = runInferenceEngine(
      normalizedQuery,
      resolvedGraphTopic,
      retrievedFacts,
      conversationHistory.map((message) => ({ role: message.role, text: message.text }))
    );
    if (inference) {
      answer = inference.answer;
      isInferred = true;
    }
  }

  if (!answer) {
    answer = tutorMode
      ? buildTutorResponse(resolvedGraphTopic, retrievedFacts, readingLevel)
      : generateExplanation(resolvedGraphTopic, retrievedFacts, questionType, depthLevel);
  }

  if (!answer) {
    answer = synthesizeResponse(relevantContent, intent, topicContext);
  }

  if (!answer) {
    answer = rewriteAsNaturalResponse(unseenSentences, intent.intent, baseTopic);
  }

  if (shouldGateLowConfidence(confidenceScore, directFacts.length, hasExactTopicMatch)) {
    answer = buildConfidenceGuard(baseTopic, subject);
    await recordKnowledgeGap(normalizedQuery);
  }

  if (isInferred) {
    answer = appendSection(answer, 'This answer is reasoned from related information in your packs.');
  }

  const coherenceInput = sentenceSplit(answer);
  answer = rewriteForCoherence(coherenceInput, resolvedGraphTopic);
  answer = smoothTextWithNGram(answer);
  answer = adaptToReadingLevel(answer, readingLevel);
  answer = applyResponseLength(answer, intent);

  if (directContext.connectionPaths.length > 0 && depthLevel >= 3) {
    answer = appendSection(answer, `Connections: ${directContext.connectionPaths.join(', ')}.`);
  }

  const misconceptionNote = extractMisconceptionNote(relevantContent.map((content) => content.sentence));
  if (misconceptionNote) {
    answer = appendSection(answer, misconceptionNote);
  }

  const microTutor = runMicroTutorEngine({
    query: normalizedQuery,
    topic: resolvedGraphTopic,
    subject: safeSubject,
    intent,
    readingLevel,
    packs,
    matches,
    relevantContent,
    answer,
    confidenceScore,
  });
  answer = microTutor.answer;

  const relatedTopicsLine = buildRelatedTopicsLine(resolvedGraphTopic, matches);
  if (relatedTopicsLine) {
    answer = appendSection(answer, relatedTopicsLine);
  }
  if (foundationContext.relatedTopics.length > 0 && !relatedTopicsLine) {
    answer = appendSection(
      answer,
      `This also connects to ${foundationContext.relatedTopics.slice(0, 2).join(' and ')} in PocketScholar's offline knowledge.`
    );
  }

  answer = planAdvancedOfflineAnswer({
    query: normalizedQuery,
    topic: resolvedGraphTopic,
    subject: safeSubject,
    intent,
    readingLevel,
    baseAnswer: answer,
    confidenceScore,
    sourceSentences: relevantContent.map((content) => content.sentence),
    rollingSummary: threadSnapshot?.rollingSummary,
  });
  answer = deliberateOfflineAnswer(answer, resolvedGraphTopic, relevantContent.map((content) => content.sentence), confidenceScore);

  const followUpLine = buildFollowUpLine(resolvedGraphTopic, relatedTopicsLine);
  answer = addPersonality(answer, intent.intent, resolvedGraphTopic, {
    sentiment: intent.sentiment,
    complexity: intent.complexity,
  });
  if (followUpLine) {
    answer = appendSection(answer, followUpLine);
  }
  answer = refineOfflineResponse({
    answer,
    topic: resolvedGraphTopic,
    subject: safeSubject,
    query: normalizedQuery,
    confidenceScore,
  });
  answer = applyLocalLearningTone({
    topic: resolvedGraphTopic,
    subject: safeSubject,
    packs,
    relevantContent,
    memoryAnswer: memoryMatch?.memory.answer,
    answer,
  });
  const criticResult = critiqueOfflineAnswer({
    question: normalizedQuery,
    topic: resolvedGraphTopic,
    subject: safeSubject,
    answer,
    sourceSentences: relevantContent.map((content) => content.sentence),
    confidenceScore,
  });
  answer = criticResult.answer;
  answer = rewriteNaturally({
    answer,
    topic: resolvedGraphTopic,
    style:
      threadSnapshot?.threadState?.preferredStyle ??
      subjectProfile.preferredStyle ??
      (readingLevel === 'beginner' ? 'simple' : 'direct'),
  });
  answer = selfReviewOfflineAnswer(answer, resolvedGraphTopic);
  topicContext.aspectsCovered = uniqueStrings([...topicContext.aspectsCovered, ...aspectsUsed]);
  topicContext.lastResponseSummary = summarizeText(answer, 2);
  await saveConversationMemory(
    normalizedQuery,
    answer,
    uniqueStrings([resolvedGraphTopic, ...microTutor.relatedTopics, ...matches.map((match) => match.topicTitle)]).slice(0, 5),
    { threadId }
  );
  await increaseTopicConfidence([resolvedGraphTopic, ...microTutor.relatedTopics, ...matches.map((match) => match.topicTitle)]);
  await updateOfflineSubjectProfile({
    subject: safeSubject,
    intent,
    confidenceScore,
  });

  return {
    answer,
    topic: baseTopic,
    subject: safeSubject,
    route: 'study',
    decisionSource: isInferred ? 'inferred' : 'packs',
    matches,
    sourceSentences: relevantContent.map((content) => content.sentence),
    confidenceScore,
    confidenceMessage,
    clarificationQuestion: null,
    proactiveNotes: uniqueStrings([
      ...buildProactiveNotes(relevantContent, baseTopic, subject, matches, topicContext),
      ...(foundationContext.relatedTopics.length > 0
        ? [`Offline bridge: this topic links to ${foundationContext.relatedTopics.slice(0, 2).join(' and ')}.`]
        : []),
    ]),
    topicContext,
    isInferred,
  };
}
