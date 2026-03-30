import type { AskThreadMemorySnapshot } from './askMemory';
import type { StoredChatMessage } from './chatHistory';
import { detectSubject, parseUserIntent, type ParsedIntent } from './nlu';
import { searchFoundationKnowledge } from './offlineFoundationData';
import { buildNaturalSocialReply, refineSocialReply } from './socialConversationEngine';
import { resolveShortMessage } from './shortMessageResolver';
import { SUBJECT_CATALOG } from './subjectPacks';

export type ResponseRoute = 'conversation' | 'study' | 'generation' | 'quiz';

export interface MessageAnalysis {
  route: ResponseRoute;
  parsedIntent: ParsedIntent;
  effectiveTopic: string;
  effectiveSubject: string;
  socialConfidence: number;
  studyConfidence: number;
  detectedMode: 'social' | 'study' | 'mixed';
  shouldUseThreadContext: boolean;
}

const SOCIAL_PATTERNS = [
  /\b(hi|hey|hello|yo)\b/i,
  /\b(how are you|are you okay|are you ok|you okay|you ok|you good|what's up|whats up)\b/i,
  /\b(thanks|thank you|thx|appreciate it)\b/i,
  /\b(bye|goodbye|later|good night|see you)\b/i,
  /\b(tell me a joke|make me laugh|say something funny)\b/i,
  /\b(i'm bored|im bored|i am bored|motivate me|encourage me)\b/i,
  /\b(are you there|you there|can you hear me)\b/i,
  /\b(okay|ok|cool|nice|really|wow|lol|haha|hmm|oh)\b/i,
];

const STUDY_PATTERNS = [
  /\b(explain|define|what is|what are|how does|why does|compare|contrast|difference|formula|equation|calculate|solve|summary|summarize)\b/i,
  /\b(help me with|teach me|walk me through|break it down|step by step|study|subject|topic|homework)\b/i,
];

const GENERATION_PATTERNS =
  /\b(write an essay|write a essay|essay about|essay on|write a paragraph|paragraph about|paragraph on|write a poem|poem about|write a speech|speech about|speech on|essay plan|write an essay plan|plan for an essay|essay outline|write a haiku|haiku about|write a sonnet|sonnet about|write an acrostic|acrostic poem|free verse|free verse poem|write a summary|summarize|persuasive essay|argue about|descriptive paragraph|compare and contrast essay|comparative essay)\b/i;

const QUIZ_PATTERNS = /\b(quiz me|test me|practice questions|ask me questions)\b/i;

const STUDY_TERMS = new Set(
  SUBJECT_CATALOG.flatMap((subject) => [subject.label, subject.id, ...subject.topics, ...subject.advancedTopics])
    .join(' ')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length > 2)
);

function splitWords(value: string) {
  return value
    .toLowerCase()
    .replace(/\bmaths\b/g, 'mathematics')
    .split(/[^a-z0-9]+/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

function isStudyWord(word: string) {
  return STUDY_TERMS.has(word) || detectSubject(word, '') !== '';
}

function countStudyWords(value: string) {
  return splitWords(value).filter((word) => word.length > 2 && isStudyWord(word)).length;
}

function getRecentMessages(messages: StoredChatMessage[], count = 4) {
  return messages.filter((message) => message.role !== 'system').slice(-count);
}

function recentAssistantAskedForStudy(messages: StoredChatMessage[]) {
  const lastAssistant = [...messages].reverse().find((message) => message.role === 'ai');
  if (!lastAssistant) return false;

  return /\b(what are you studying|what subject|what topic|what do you need help with|want to continue|keep going with)\b/i.test(
    lastAssistant.text
  );
}

function recentConversationWasSocial(messages: StoredChatMessage[]) {
  const recent = getRecentMessages(messages, 4);
  if (recent.length === 0) return false;

  return recent.every((message) => {
    const text = message.text.trim();
    return !STUDY_PATTERNS.some((pattern) => pattern.test(text)) && countStudyWords(text) === 0;
  });
}

function inferTopicFromHistory(messages: StoredChatMessage[], snapshot?: AskThreadMemorySnapshot | null) {
  const recentUser = [...messages]
    .reverse()
    .filter((message) => message.role === 'user')
    .map((message) => message.text.trim())
    .find((text) => countStudyWords(text) > 0 || STUDY_PATTERNS.some((pattern) => pattern.test(text)));

  return recentUser || snapshot?.currentTopic || '';
}

function determineEffectiveTopic(
  message: string,
  parsedIntent: ParsedIntent,
  messages: StoredChatMessage[],
  snapshot?: AskThreadMemorySnapshot | null
) {
  if (parsedIntent.referencedTopic) return parsedIntent.referencedTopic;
  if (parsedIntent.topic) return parsedIntent.topic;

  const words = splitWords(message).filter((word) => word.length > 2 && !['okay', 'really', 'cool', 'nice', 'please'].includes(word));
  const studyWords = words.filter((word) => isStudyWord(word));
  if (studyWords.length > 0) {
    return studyWords.slice(0, 4).join(' ');
  }

  return inferTopicFromHistory(messages, snapshot) || message.trim();
}

export function analyzeMessageTurn(
  message: string,
  messages: StoredChatMessage[],
  snapshot?: AskThreadMemorySnapshot | null
): MessageAnalysis {
  const resolution = resolveShortMessage(message, messages, snapshot);
  const trimmed = resolution.rewrittenMessage.trim();
  const lower = trimmed.toLowerCase();
  const parsedIntent = parseUserIntent(
    trimmed,
    messages.map((entry) => ({ role: entry.role, text: entry.text }))
  );
  const foundationMatch = searchFoundationKnowledge(trimmed, parsedIntent.subject, parsedIntent);

  if (GENERATION_PATTERNS.test(lower) || parsedIntent.intent === 'generation') {
    const effectiveTopic = determineEffectiveTopic(trimmed, parsedIntent, messages, snapshot);
    return {
      route: 'generation',
      parsedIntent,
      effectiveTopic,
      effectiveSubject: detectSubject(effectiveTopic),
      socialConfidence: 0,
      studyConfidence: 10,
      detectedMode: 'study',
      shouldUseThreadContext: false,
    };
  }

  if (QUIZ_PATTERNS.test(lower) || parsedIntent.intent === 'quiz') {
    const effectiveTopic = determineEffectiveTopic(trimmed, parsedIntent, messages, snapshot);
    return {
      route: 'quiz',
      parsedIntent,
      effectiveTopic,
      effectiveSubject: detectSubject(effectiveTopic),
      socialConfidence: 0,
      studyConfidence: 9,
      detectedMode: 'study',
      shouldUseThreadContext: false,
    };
  }

  let socialConfidence = 0;
  let studyConfidence = 0;

  if (SOCIAL_PATTERNS.some((pattern) => pattern.test(trimmed))) socialConfidence += 6;
  if (STUDY_PATTERNS.some((pattern) => pattern.test(trimmed))) studyConfidence += 6;

  const studyWordCount = countStudyWords(trimmed);
  if (studyWordCount > 0) {
    studyConfidence += Math.min(6, studyWordCount * 2);
  }
  if (foundationMatch) {
    studyConfidence += Math.min(6, foundationMatch.score);
  }

  const wordCount = splitWords(trimmed).length;
  if (wordCount <= 4 && recentConversationWasSocial(messages)) {
    socialConfidence += 3;
  }

  if (wordCount <= 4 && recentAssistantAskedForStudy(messages) && studyWordCount > 0) {
    studyConfidence += 5;
  }

  if (parsedIntent.intent === 'conversation') socialConfidence += 3;
  if (parsedIntent.intent !== 'conversation' && parsedIntent.intent !== 'generation' && parsedIntent.intent !== 'quiz') {
    studyConfidence += 3;
  }
  if (parsedIntent.intent === 'definition' && foundationMatch) {
    studyConfidence += 2;
  }

  if (parsedIntent.sentiment === 'confused' || parsedIntent.sentiment === 'frustrated') {
    if (studyWordCount > 0 || parsedIntent.referencedTopic) {
      studyConfidence += 2;
    } else {
      socialConfidence += 2;
    }
  }

  const shouldUseThreadContext =
    parsedIntent.isFollowUp || (!!snapshot?.currentTopic && /\b(it|that|this|again|more|same|continue)\b/i.test(lower));

  const effectiveTopic = resolution.inferredTopic || determineEffectiveTopic(trimmed, parsedIntent, messages, snapshot);
  const effectiveSubject = detectSubject(effectiveTopic);
  const route: ResponseRoute =
    resolution.kind === 'social'
      ? 'conversation'
      : resolution.kind === 'study'
        ? 'study'
        : socialConfidence > studyConfidence + 1
          ? 'conversation'
          : 'study';

  return {
    route,
    parsedIntent,
    effectiveTopic,
    effectiveSubject,
    socialConfidence,
    studyConfidence,
    detectedMode:
      Math.abs(socialConfidence - studyConfidence) <= 1 ? 'mixed' : socialConfidence > studyConfidence ? 'social' : 'study',
    shouldUseThreadContext,
  };
}

export function buildOfflineConversationReply(
  message: string,
  analysis: MessageAnalysis,
  messages: StoredChatMessage[],
  snapshot?: AskThreadMemorySnapshot | null
) {
  const naturalReply = refineSocialReply(buildNaturalSocialReply(message, messages, snapshot), message, messages);
  const lower = message.toLowerCase().trim();
  const activeTopic = snapshot?.currentTopic || inferTopicFromHistory(messages, snapshot);
  const summary = snapshot?.rollingSummary?.trim();

  if (/\b(are you okay|are you ok|you okay|you ok|you good|how are you)\b/i.test(lower)) {
    if (activeTopic) {
      return refineSocialReply(
        `I'm okay. We were working on ${activeTopic}, but we can slow down, chat, or keep studying from there.`,
        message,
        messages
      );
    }
    return refineSocialReply("I'm okay. I'm here with you, and we can chat or study whenever you want.", message, messages);
  }

  if (/\b(thanks|thank you|thx|appreciate it)\b/i.test(lower)) {
    return refineSocialReply(
      activeTopic
        ? `Anytime. If you want, we can keep going with ${activeTopic}, or you can switch to something new.`
        : 'Anytime. Stay with me and we can keep going whenever you want.',
      message,
      messages
    );
  }

  if (/\b(what can you do|how can you help)\b/i.test(lower)) {
    return activeTopic
      ? `I can explain topics, generate writing, quiz you, and keep track of this chat. Right now I can also keep helping with ${activeTopic}.`
      : 'I can explain topics, generate writing, quiz you, and keep track of the chat so follow-up questions make sense.';
  }

  if (/\b(i'm bored|im bored|motivate me|encourage me)\b/i.test(lower)) {
    return activeTopic
      ? `Let us make it lighter. We can turn ${activeTopic} into one tiny question, a quiz, or a simpler explanation.`
      : 'Let us make this easier. Give me one topic and I can explain it simply, quiz you, or generate notes.';
  }

  if (/^(okay|ok|cool|nice|really|wow|lol|haha|hmm|oh)\b[!.?]*$/i.test(lower)) {
    return naturalReply;
  }

  if (analysis.detectedMode === 'mixed' && activeTopic) {
    return refineSocialReply(`I can chat, but I am also keeping track of ${activeTopic} in case you want to continue.`, message, messages);
  }

  if (summary) {
    return `I'm still with you. So far we've been talking about ${snapshot?.currentTopic || 'your work'}, and I can keep that going or just chat for a moment.`;
  }

  return naturalReply;
}
