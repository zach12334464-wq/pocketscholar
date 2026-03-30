import { useFocusEffect } from '@react-navigation/native';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { router, useLocalSearchParams } from 'expo-router';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  appendStoredMessage,
  createChatThread,
  createStoredMessage,
  deleteStoredMessage,
  ensureFreshChatThread,
  getChatThread,
  getChatThreads,
  type StoredChatMessage,
  type StoredChatThread,
} from '../lib/chatHistory';
import { getConversationPackResponse } from '../lib/conversationPack';
import { conceptGraph } from '../lib/conceptGraph';
import { analyzeMessageTurn, buildOfflineConversationReply } from '../lib/cognitiveEngine';
import { normalizeUserInput } from '../lib/inputAssist';
import { augmentReasoningResponse, type LogicQuestionType } from '../lib/logicEngine';
import { ngramModel } from '../lib/ngramModel';
import { getStoredSubjectPacks, generateOfflineStudyResponse, resetShownSentences, searchOfflineKnowledge, SUBJECT_PACKS_KEY, type TopicContext } from '../lib/offlineContent';
import { getAppConnectivityMode, type AppConnectivityMode } from '../lib/appMode';
import { getOnlineAiStatus, requestOnlineAi, type OnlineAiFailure } from '../lib/ai';
import { clearThreadMemorySnapshot, getThreadMemorySnapshot, saveThreadMemorySnapshot } from '../lib/askMemory';
import { getEffectiveOnlineAiProvider, getOnlineAiPlan, shouldUseOnlineChatLimiter } from '../lib/onlineAiConfig';
import { polishResponseText } from '../lib/personalityLayer';
import { refineWithLocalMiniEngine } from '../lib/localMiniEngine';
import { detectSubjectFromTopic, generateText, type GenerationRequest } from '../lib/textGenerationEngine';
import { buildThreadState, summarizeThreadState } from '../lib/threadStateEngine';
import { useAppDialog } from '../lib/useAppDialog';
import { canUseChatOnline, consumeChatCredit } from '../lib/usage';

const KEYBOARD_OFFSET = Platform.select({ ios: 116, android: 0, default: 0 });
const MAX_CONVERSATION_HISTORY = 10;

function trimConversationHistory(messages: StoredChatMessage[]) {
  return messages.filter((message) => message.role !== 'system').slice(-MAX_CONVERSATION_HISTORY);
}

function formatTime(value: string) {
  return new Date(value).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function formatTopicCount(count: number) {
  return `${count} topic${count === 1 ? '' : 's'}`;
}

function uniqueStrings(values: string[]) {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}

function buildAskSourceLabels(matches: Awaited<ReturnType<typeof generateOfflineStudyResponse>>['matches']) {
  return uniqueStrings(matches.slice(0, 4).map((match) => `${match.packId}|||${match.packLabel}|||${match.topicTitle}`));
}

function parseAskSourceLabel(source: string) {
  const [packId, packLabel, topicTitle] = source.split('|||');
  if (packId && packLabel && topicTitle) {
    return {
      packId,
      packLabel,
      topicTitle,
      display: `${packLabel} • ${topicTitle}`,
    };
  }

  return {
    packId: '',
    packLabel: '',
    topicTitle: '',
    display: source,
  };
}

function findPreviousUserMessage(messages: StoredChatMessage[], messageId: string) {
  const targetIndex = messages.findIndex((message) => message.id === messageId);
  if (targetIndex <= 0) {
    return null;
  }

  for (let index = targetIndex - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (message.role === 'user') {
      return {
        message,
        priorMessages: messages.slice(0, targetIndex),
      };
    }
  }

  return null;
}

function normalizeTopicKey(topic: string) {
  return topic.trim().toLowerCase();
}

function wait(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function calculateReplyDelay(text: string) {
  const wordCount = text.split(/\s+/).filter(Boolean).length;
  const lineBreaks = text.split('\n').length - 1;
  const punctuationPauses = (text.match(/[,:;]/g) || []).length * 18;
  return Math.min(4200, Math.max(1100, 700 + wordCount * 28 + lineBreaks * 120 + punctuationPauses));
}

async function appendAiMessageWithDelay(
  appendMessage: (
    role: StoredChatMessage['role'],
    text: string,
    options?: { sources?: string[] }
  ) => Promise<void>,
  text: string,
  options: { sources?: string[] } = {}
) {
  await wait(calculateReplyDelay(text));
  await appendMessage('ai', text, options);
}

async function saveLightThreadSnapshot(params: {
  threadId: string;
  question: string;
  answer: string;
  previousSnapshot: Awaited<ReturnType<typeof getThreadMemorySnapshot>>;
  topic?: string;
  subject?: string;
  route: 'conversation' | 'study' | 'generation' | 'quiz';
  intent: ReturnType<typeof analyzeMessageTurn>['parsedIntent'];
}) {
  await saveThreadMemorySnapshot({
    threadId: params.threadId,
    currentTopic: params.topic || params.previousSnapshot?.currentTopic || '',
    currentSubject: params.subject || params.previousSnapshot?.currentSubject || '',
    topicTrail: params.previousSnapshot?.topicTrail ?? [],
    lastQuestion: params.question,
    rollingSummary: buildRollingSummary(
      params.previousSnapshot?.rollingSummary ?? '',
      params.question,
      params.topic || params.previousSnapshot?.currentTopic || 'conversation',
      params.answer
    ),
    threadState: buildThreadState({
      question: params.question,
      intent: params.intent,
      previousSummary: params.previousSnapshot?.rollingSummary,
      previousState: params.previousSnapshot?.threadState ?? null,
      responseText: params.answer,
      route: params.route,
    }),
    updatedAt: new Date().toISOString(),
  });
}

function buildOnlineEvidence(topic: string, subject: string, sourceSentences: string[], fallbackText: string) {
  const evidence = sourceSentences.slice(0, 6).join('\n- ');
  if (evidence.trim()) {
    return `Detected topic: ${topic}\nDetected subject: ${subject}\nLocal evidence:\n- ${evidence}`;
  }

  return `Detected topic: ${topic}\nDetected subject: ${subject}\nLocal offline answer:\n${fallbackText}`;
}

type AskResponseRoute = 'conversation' | 'study' | 'generation' | 'quiz' | 'online-fallback';

function describeOnlineFailure(result: OnlineAiFailure) {
  if (result.reason === 'missing_api_key') {
    return `${result.provider === 'gemini' ? 'Gemini' : 'Groq'} is selected, but no API key is configured on this device yet.`;
  }
  if (result.reason === 'invalid_api_key') {
    return `${result.provider === 'gemini' ? 'Gemini' : 'Groq'} rejected the current API key.`;
  }
  if (result.reason === 'offline') {
    return 'The app is set to online mode, but the device is offline right now.';
  }
  if (result.reason === 'request_timeout') {
    return `${result.provider === 'gemini' ? 'Gemini' : 'Groq'} took too long to respond, so I stayed with the local answer.`;
  }
  if (result.reason === 'rate_limited') {
    return `${result.provider === 'gemini' ? 'Gemini' : 'Groq'} is rate limiting requests right now, so I stayed with the local answer.`;
  }
  if (result.reason === 'request_failed_network') {
    return `I could not reach ${result.provider === 'gemini' ? 'Gemini' : 'Groq'} right now, so I stayed with the local answer.`;
  }
  if (result.reason === 'empty_response') {
    return `${result.provider === 'gemini' ? 'Gemini' : 'Groq'} returned an empty answer, so I stayed with the local answer.`;
  }

  return `${result.provider === 'gemini' ? 'Gemini' : 'Groq'} was unavailable right now, so I stayed with the local answer.`;
}

function buildAnswerSourceLine(source: 'online' | 'offline' | 'online-fallback', detail: string) {
  const label =
    source === 'online'
      ? 'Answer source: online AI.'
      : source === 'online-fallback'
        ? 'Answer source: offline fallback after online issue.'
        : 'Answer source: offline engine.';

  return `${label} ${detail}`.trim();
}

function shouldTreatAsConversationRoute(params: {
  question: string;
  route: string;
  conversationMatched: boolean;
  parsedIntent: ReturnType<typeof analyzeMessageTurn>['parsedIntent'];
}) {
  const normalized = params.question.trim().toLowerCase();
  return (
    params.route === 'conversation' ||
    params.conversationMatched ||
    params.parsedIntent.intent === 'conversation' ||
    /^(good|good you|good u|i'm good|im good|doing good|doing okay|doing ok|okay|ok|nice|cool|lol|haha|hmm|oh)\b[!.?]*$/.test(normalized)
  );
}

async function canUseConfiguredOnlineAi() {
  const usesLimiter = await shouldUseOnlineChatLimiter();
  if (!usesLimiter) {
    return true;
  }

  return canUseChatOnline();
}

async function maybeConsumeConfiguredOnlineCredit() {
  const usesLimiter = await shouldUseOnlineChatLimiter();
  if (!usesLimiter) {
    return;
  }

  await consumeChatCredit();
}

function mapIntentToLogicType(intent: string): LogicQuestionType {
  if (intent === 'definition') return 'definition';
  if (intent === 'example') return 'example';
  if (intent === 'comparison') return 'comparison';
  if (intent === 'formula') return 'formula';
  if (intent === 'summary') return 'summary';
  if (intent === 'why') return 'explanation';
  if (intent === 'howTo') return 'explanation';
  if (intent === 'helpMe') return 'explanation';
  if (intent === 'conversation') return 'conversation';
  if (intent === 'moreDetail') return 'explanation';
  if (intent === 'realWorld') return 'explanation';
  return 'explanation';
}

async function initializeConceptGraph() {
  try {
    const raw = await AsyncStorage.getItem(SUBJECT_PACKS_KEY);
    const downloadedPacks = raw ? JSON.parse(raw) : [];
    conceptGraph.buildFromPacks(Array.isArray(downloadedPacks) ? downloadedPacks : []);
  } catch {
    conceptGraph.buildFromPacks([]);
  }
}

async function initializeNGramModel() {
  const loaded = await ngramModel.loadModel();
  if (!loaded) {
    try {
      const raw = await AsyncStorage.getItem(SUBJECT_PACKS_KEY);
      if (raw) {
        ngramModel.buildFromContent(JSON.parse(raw));
      }
    } catch {}
  }
}

function isAffirmative(text: string) {
  return /^(yes|yeah|yep|sure|ok|okay|let's do it|lets do it|start|go ahead)\b/i.test(text.trim());
}

type GenerationType = GenerationRequest['type'];

function detectGenerationType(message: string): GenerationType | null {
  const lower = message.toLowerCase();
  if (/\b(write an essay|write a essay|essay about|essay on)\b/.test(lower)) return 'essay';
  if (/\b(write a paragraph|paragraph about|paragraph on)\b/.test(lower)) return 'paragraph';
  if (/\b(write a poem|poem about)\b/.test(lower)) return 'poem';
  if (/\b(write a speech|speech about|speech on)\b/.test(lower)) return 'speech';
  if (/\b(essay plan|write an essay plan|plan for an essay|essay outline)\b/.test(lower)) return 'essayPlan';
  if (/\b(write a haiku|haiku about)\b/.test(lower)) return 'haiku';
  if (/\b(write a sonnet|sonnet about)\b/.test(lower)) return 'sonnet';
  if (/\b(write an acrostic|acrostic poem)\b/.test(lower)) return 'acrostic';
  if (/\bfree verse|free verse poem\b/.test(lower)) return 'freeverse';
  if (/\b(write a summary|summarize)\b/.test(lower)) return 'summary';
  if (/\bpersuasive essay|argue about\b/.test(lower)) return 'persuasive';
  if (/\bdescriptive paragraph\b/.test(lower) || /\bdescribe\b/.test(lower)) return 'descriptive';
  if (/\bcompare and contrast essay|comparative essay\b/.test(lower)) return 'comparative';
  return null;
}

function detectWordLimit(message: string): number | null {
  const patterns = [
    /\b(\d+)\s*words?\b/i,
    /\bunder\s+(\d+)\b/i,
    /\bat least\s+(\d+)\b/i,
    /\bword limit of\s+(\d+)\b/i,
  ];

  for (const pattern of patterns) {
    const match = message.match(pattern);
    if (match) {
      const value = Number(match[1]);
      if (Number.isFinite(value) && value > 0) {
        return value;
      }
    }
  }

  return null;
}

function extractGenerationTopic(message: string, fallback: string): string {
  return message
    .replace(/\b(write an essay|write a essay|essay about|essay on|write a paragraph|paragraph about|paragraph on|write a poem|poem about|write a speech|speech about|speech on|essay plan|write an essay plan|plan for an essay|essay outline|write a haiku|haiku about|write a sonnet|sonnet about|write an acrostic|acrostic poem|free verse|free verse poem|write a summary|summarize|persuasive essay|argue about|descriptive paragraph|compare and contrast essay|comparative essay|under|at least|word limit of|\d+\s*words?)\b/gi, ' ')
    .replace(/\babout\b/gi, ' ')
    .replace(/\bon\b/gi, ' ')
    .replace(/[^\w\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim() || fallback;
}

function buildGenerationRequest(message: string): GenerationRequest | null {
  const type = detectGenerationType(message);
  if (!type) return null;

  const topic = extractGenerationTopic(message, 'this topic');
  const wordLimit = detectWordLimit(message);
  const defaultWordLimit =
    type === 'essay' || type === 'persuasive' || type === 'comparative' || type === 'analytical'
      ? 400
      : type === 'speech'
        ? 250
      : type === 'paragraph' || type === 'descriptive' || type === 'narrative' || type === 'summary'
        ? 100
        : null;

  return {
    topic,
    subject: detectSubjectFromTopic(topic),
    type,
    wordLimit: wordLimit ?? defaultWordLimit,
    tone:
      type === 'persuasive'
        ? 'persuasive'
        : type === 'speech'
          ? 'formal'
        : type === 'descriptive'
          ? 'descriptive'
          : type === 'comparative' || type === 'analytical'
            ? 'analytical'
            : type === 'summary'
              ? 'simple'
              : 'formal',
    style:
      type === 'poem' || type === 'haiku' || type === 'sonnet' || type === 'acrostic' || type === 'freeverse'
        ? 'literary'
        : type === 'speech'
          ? 'journalistic'
        : type === 'summary'
          ? 'simple'
          : 'academic',
    stanzaCount: type === 'poem' ? 2 : undefined,
  };
}

type QuizQuestion = {
  prompt: string;
  answer: string;
  keywords: string[];
  topic: string;
};

type QuizState = {
  questions: QuizQuestion[];
  currentIndex: number;
  correctCount: number;
};

function extractKeywords(value: string) {
  return value
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .map((part) => part.trim())
    .filter((part) => part.length > 4)
    .slice(0, 5);
}

function buildTopicContextFromSnapshot(topic: string, subject: string): TopicContext {
  return {
    currentTopic: topic,
    currentSubject: subject,
    aspectsCovered: [],
    depthLevel: 1,
    lastResponseSummary: '',
  };
}

function buildRollingSummary(
  previousSummary: string,
  question: string,
  topic: string,
  answer: string
) {
  const shortAnswer = answer
    .replace(/^ONLINE AI\s*/i, '')
    .replace(/^OFFLINE AI\s*/i, '')
    .replace(/\s+/g, ' ')
    .trim()
    .split(/(?<=[.!?])\s+/)
    .slice(0, 2)
    .join(' ');

  const parts = [
    previousSummary.trim(),
    `Question about ${topic}: ${question.trim()}.`,
    shortAnswer,
  ]
    .filter(Boolean)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();

  const sentences = parts.split(/(?<=[.!?])\s+/).filter(Boolean);
  return sentences.slice(-4).join(' ').trim();
}

async function buildQuizQuestions(topics: string[]): Promise<QuizQuestion[]> {
  const selectedTopics = Array.from(new Set(topics.filter(Boolean))).slice(-3);
  const results = await Promise.all(selectedTopics.map((topic) => searchOfflineKnowledge(topic)));

  return results.map((result, index) => {
    const topic = selectedTopics[index];
    const answer = result.sourceSentences?.[0] || result.answer || `The main idea behind ${topic} is knowing what it is and how it works.`;
    return {
      prompt: `${index + 1}. What is one key idea you should remember about ${topic}?`,
      answer,
      keywords: extractKeywords(answer),
      topic,
    };
  });
}

export default function AskScreen() {
  const [threads, setThreads] = useState<StoredChatThread[]>([]);
  const [activeThreadId, setActiveThreadId] = useState('');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [greeting] = useState('Ask a study question and I will help using your downloaded PocketScholar content fully offline.');
  const [conversationHistory, setConversationHistory] = useState<StoredChatMessage[]>([]);
  const [topicContexts, setTopicContexts] = useState<Record<string, TopicContext>>({});
  const [sessionTopics, setSessionTopics] = useState<string[]>([]);
  const [quizState, setQuizState] = useState<QuizState | null>(null);
  const [quizOfferPending, setQuizOfferPending] = useState(false);
  const [offlineDepthBias, setOfflineDepthBias] = useState(0);
  const [userTurnCount, setUserTurnCount] = useState(0);
  const [connectivityMode, setConnectivityMode] = useState<AppConnectivityMode>('online');
  const [copiedMessageId, setCopiedMessageId] = useState('');
  const scrollRef = useRef<ScrollView>(null);
  const isNearBottomRef = useRef(true);
  const scrollOnNextContentRef = useRef(true);
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ threadAction?: string; threadId?: string; nonce?: string }>();
  const { showDialog, dialogNode } = useAppDialog();
  const activeThread = threads.find((thread) => thread.id === activeThreadId) ?? null;
  const messages = useMemo(() => activeThread?.messages ?? [], [activeThread]);
  const canSend = !loading && Boolean(query.trim());

  const handleOpenAskSource = (source: string) => {
    const parsed = parseAskSourceLabel(source);
    if (!parsed.packId || !parsed.topicTitle) {
      return;
    }

    router.push(
      `/library?packId=${encodeURIComponent(parsed.packId)}&topic=${encodeURIComponent(parsed.topicTitle)}&nonce=${Date.now()}` as never
    );
  };

  const handleCopyMessage = async (message: StoredChatMessage) => {
    const text = [
      message.text,
      ...uniqueStrings((message.sources ?? []).map((source) => `Source: ${parseAskSourceLabel(source).display}`)),
    ].join('\n\n');

    try {
      const clipboard = globalThis.navigator?.clipboard;
      if (clipboard?.writeText) {
        await clipboard.writeText(text);
      } else {
        await Share.share({ message: text });
      }
      setCopiedMessageId(message.id);
    } catch {}
  };

  useEffect(() => {
    let active = true;

    initializeConceptGraph();
    initializeNGramModel();
    getAppConnectivityMode().then(setConnectivityMode).catch(() => {});

    ensureFreshChatThread('ask')
      .then(async (chatState) => {
        if (!active) return;
        const snapshot = await getThreadMemorySnapshot(chatState.activeThread.id);
        setThreads(chatState.threads);
        setActiveThreadId(chatState.activeThread.id);
        setConversationHistory(trimConversationHistory(chatState.activeThread.messages));
        setTopicContexts(
          snapshot?.currentTopic
            ? { [normalizeTopicKey(snapshot.currentTopic)]: buildTopicContextFromSnapshot(snapshot.currentTopic, snapshot.currentSubject) }
            : {}
        );
        setSessionTopics(snapshot?.topicTrail ?? []);
        setQuizState(null);
        setQuizOfferPending(false);
        setOfflineDepthBias(0);
        setUserTurnCount(chatState.activeThread.messages.filter((message) => message.role === 'user').length);
      })
      .catch(() => {
        if (!active) return;
        setThreads([]);
      });

    return () => {
      active = false;
    };
  }, []);

  useFocusEffect(
    React.useCallback(() => {
      let active = true;
      getAppConnectivityMode()
        .then((mode) => {
          if (active) {
            setConnectivityMode(mode);
          }
        })
        .catch(() => {});

      return () => {
        active = false;
      };
    }, [])
  );

  useEffect(() => {
    if (!copiedMessageId) return;
    const timeout = setTimeout(() => setCopiedMessageId(''), 1800);
    return () => clearTimeout(timeout);
  }, [copiedMessageId]);

  const scrollToLatest = (animated: boolean) => {
    requestAnimationFrame(() => scrollRef.current?.scrollToEnd({ animated }));
  };

  const handleChatScroll = (event: any) => {
    const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
    const distanceFromBottom = contentSize.height - (contentOffset.y + layoutMeasurement.height);
    isNearBottomRef.current = distanceFromBottom < 72;
  };

  const maybeScrollToLatest = () => {
    if (scrollOnNextContentRef.current || isNearBottomRef.current) {
      scrollToLatest(true);
      scrollOnNextContentRef.current = false;
    }
  };

  const appendMessage = async (
    role: StoredChatMessage['role'],
    text: string,
    options: { sources?: string[] } = {}
  ) => {
    if (!activeThreadId) return;
    const message = createStoredMessage(role, text, options);
    const updated = await appendStoredMessage('ask', activeThreadId, message);
    setThreads(updated);
    if (role !== 'system') {
      setConversationHistory((current) => trimConversationHistory([...current, message]));
    }
  };

  const handleNewChat = async () => {
    const thread = await createChatThread('ask');
    setThreads(await getChatThreads('ask'));
    setActiveThreadId(thread.id);
    resetShownSentences();
    setConversationHistory([]);
    setTopicContexts({});
    setSessionTopics([]);
    setQuizState(null);
    setQuizOfferPending(false);
    setOfflineDepthBias(0);
    setUserTurnCount(0);
    setQuery('');
  };

  const handleDeleteMessage = (messageId: string) => {
    if (!activeThreadId) return;
    showDialog({
      title: 'Delete message?',
      message: 'This will remove the selected message from local storage.',
      actions: [
        { label: 'Cancel' },
        {
          label: 'Delete',
          variant: 'danger',
          onPress: async () => {
            const updated = await deleteStoredMessage('ask', activeThreadId, messageId);
            setThreads(updated);
            const activeUpdatedThread = updated.find((thread) => thread.id === activeThreadId);
            setConversationHistory(trimConversationHistory(activeUpdatedThread?.messages ?? []));
            if ((activeUpdatedThread?.messages ?? []).length === 0) {
              await clearThreadMemorySnapshot(activeThreadId);
              setTopicContexts({});
              setSessionTopics([]);
            }
          },
        },
      ],
    });
  };

  const handleSelectThread = async (threadId: string) => {
    const thread = await getChatThread('ask', threadId);
    if (!thread) return;
    const snapshot = await getThreadMemorySnapshot(threadId);
    setActiveThreadId(thread.id);
    setConversationHistory(trimConversationHistory(thread.messages));
    setTopicContexts(
      snapshot?.currentTopic
        ? { [normalizeTopicKey(snapshot.currentTopic)]: buildTopicContextFromSnapshot(snapshot.currentTopic, snapshot.currentSubject) }
        : {}
    );
    setSessionTopics(snapshot?.topicTrail ?? []);
    setQuizState(null);
    setQuizOfferPending(false);
    setOfflineDepthBias(0);
    setUserTurnCount(thread.messages.filter((message) => message.role === 'user').length);
  };

  useEffect(() => {
    if (!params.nonce) {
      return;
    }

    if (params.threadAction === 'new') {
      handleNewChat();
      return;
    }

      if (params.threadAction === 'clear') {
      ensureFreshChatThread('ask').then(async (chatState) => {
        await clearThreadMemorySnapshot(chatState.activeThread.id);
        setThreads(chatState.threads);
        setActiveThreadId(chatState.activeThread.id);
        resetShownSentences();
        setConversationHistory([]);
        setTopicContexts({});
        setSessionTopics([]);
        setQuizState(null);
        setQuizOfferPending(false);
        setOfflineDepthBias(0);
        setUserTurnCount(0);
        setQuery('');
      });
      return;
    }

    if (params.threadId) {
      handleSelectThread(params.threadId);
    }
  }, [params.nonce, params.threadAction, params.threadId]);

  const maybeAppendReviewOffer = (text: string, nextUserTurnCount: number, topics: string[]) => {
    if (nextUserTurnCount % 5 !== 0 || topics.length === 0) {
      return text;
    }

    const recap = Array.from(new Set(topics)).slice(-3);
    setQuizOfferPending(true);
    return `${text}\n\nYou have covered ${recap.join(', ')} in this session. Want a quick 3 question quiz to make sure it all sticks?`;
  };

  const handleQuizReply = async (question: string) => {
    if (!quizState) {
      return false;
    }

    const current = quizState.questions[quizState.currentIndex];
    const normalized = question.toLowerCase();
    const overlap = current.keywords.filter((keyword) => normalized.includes(keyword)).length;
    const correct = overlap >= Math.min(2, current.keywords.length || 1);
    const nextCorrectCount = quizState.correctCount + (correct ? 1 : 0);
    const feedback = correct ? `Nice work. ${current.answer}` : `Not quite. A stronger answer would be: ${current.answer}`;

    if (quizState.currentIndex >= quizState.questions.length - 1) {
      setQuizState(null);
      setOfflineDepthBias(nextCorrectCount >= 2 ? 1 : -1);
      await appendAiMessageWithDelay(
        appendMessage,
        `${feedback}\n\nQuiz complete. You got ${nextCorrectCount} out of ${quizState.questions.length} right. I will ${nextCorrectCount >= 2 ? 'go a bit deeper on future explanations.' : 'slow down and keep future explanations simpler.'}`
      );
      return true;
    }

    const nextState: QuizState = {
      ...quizState,
      currentIndex: quizState.currentIndex + 1,
      correctCount: nextCorrectCount,
    };
    setQuizState(nextState);
    await appendAiMessageWithDelay(appendMessage, `${feedback}\n\n${nextState.questions[nextState.currentIndex].prompt}`);
    return true;
  };

  const runAskQuestion = async (
    question: string,
    options: {
      appendUserMessage?: boolean;
      priorMessages?: StoredChatMessage[];
      priorConversationHistory?: StoredChatMessage[];
      threadId?: string;
    } = {}
  ) => {
    const trimmedQuestion = question.trim();
    const targetThreadId = options.threadId ?? activeThreadId;
    const appendUserMessage = options.appendUserMessage ?? true;
    const priorMessages = options.priorMessages ?? messages;
    const priorConversationHistory = options.priorConversationHistory ?? trimConversationHistory(conversationHistory);

    if (!trimmedQuestion || loading || !targetThreadId) return;

    if (appendUserMessage) {
      scrollOnNextContentRef.current = true;
      await appendMessage('user', trimmedQuestion);
    }
    setLoading(true);

    try {
      if (await handleQuizReply(trimmedQuestion)) {
        return;
      }

      if (quizOfferPending && isAffirmative(trimmedQuestion)) {
        const questions = await buildQuizQuestions(sessionTopics);
        if (questions.length > 0) {
          setQuizOfferPending(false);
          setQuizState({ questions, currentIndex: 0, correctCount: 0 });
          await appendAiMessageWithDelay(appendMessage, polishResponseText(`Quick review time.\n\n${questions[0].prompt}`));
          return;
        }
      }
      setQuizOfferPending(false);

      const appMode = await getAppConnectivityMode();
      setConnectivityMode(appMode);
      const threadSnapshot = await getThreadMemorySnapshot(targetThreadId);
      const messageAnalysis = analyzeMessageTurn(trimmedQuestion, priorConversationHistory, threadSnapshot);
      const baseThreadState = buildThreadState({
        question: trimmedQuestion,
        intent: messageAnalysis.parsedIntent,
        previousSummary: threadSnapshot?.rollingSummary,
        previousState: threadSnapshot?.threadState ?? null,
        route: messageAnalysis.route,
      });

      const conversation = getConversationPackResponse(trimmedQuestion, priorMessages);
      const generationRequest = buildGenerationRequest(trimmedQuestion);
      const resolvedRoute: AskResponseRoute = shouldTreatAsConversationRoute({
        question: trimmedQuestion,
        route: messageAnalysis.route,
        conversationMatched: conversation.matched,
        parsedIntent: messageAnalysis.parsedIntent,
      })
        ? 'conversation'
        : generationRequest
          ? 'generation'
          : quizState
            ? 'quiz'
            : 'study';

      if (resolvedRoute === 'conversation') {
        let offlineConversationReply =
          conversation.matched
            ? conversation.answer
            : buildOfflineConversationReply(trimmedQuestion, messageAnalysis, priorConversationHistory, threadSnapshot);
        let conversationSource: 'online' | 'offline' | 'online-fallback' = 'offline';
        let conversationSourceDetail = 'Natural conversation mode.';

        if (appMode === 'online') {
          const onlineStatus = await getOnlineAiStatus();
          if (onlineStatus.ready && (await canUseConfiguredOnlineAi())) {
            const onlineConversation = await requestOnlineAi(
              [
                {
                  role: 'system',
                  content:
                    'You are PocketScholar online AI. Reply naturally, briefly, warmly, and helpfully. Keep the conversation coherent with the recent chat context. Avoid canned study-prompt repetition.',
                },
                {
                  role: 'user',
                  content: `Recent topic: ${threadSnapshot?.currentTopic || 'none'}\nRecent summary: ${threadSnapshot?.rollingSummary || 'none'}\nThread state: ${summarizeThreadState(baseThreadState) || 'none'}\n\nUser message: ${trimmedQuestion}`,
                },
              ],
              220
            );
            if (onlineConversation.ok) {
              await maybeConsumeConfiguredOnlineCredit();
              await saveLightThreadSnapshot({
                threadId: targetThreadId,
                question: trimmedQuestion,
                answer: onlineConversation.text,
                previousSnapshot: threadSnapshot,
                route: 'conversation',
                intent: messageAnalysis.parsedIntent,
              });
              await appendAiMessageWithDelay(
                appendMessage,
                polishResponseText(
                  `${onlineConversation.text}\n\n${buildAnswerSourceLine('online', `${onlineConversation.provider === 'gemini' ? 'Gemini' : 'Groq'} ${onlineConversation.model}.`)}`
                )
              );
              return;
            }
            conversationSource = 'online-fallback';
            conversationSourceDetail = describeOnlineFailure(onlineConversation);
          } else if (onlineStatus.reason === 'missing_api_key') {
            conversationSource = 'online-fallback';
            conversationSourceDetail = `${onlineStatus.provider === 'gemini' ? 'Gemini' : 'Groq'} is selected, but no API key is configured yet.`;
          } else if (!(await canUseConfiguredOnlineAi())) {
            const plan = await getOnlineAiPlan();
            const provider = await getEffectiveOnlineAiProvider();
            conversationSource = 'online-fallback';
            conversationSourceDetail =
              plan === 'free'
                ? "Today's free online chat limit is used up, so I stayed with the local conversation reply."
                : `${provider === 'gemini' ? 'Gemini' : 'Groq'} premium mode is selected, but online chat could not be used right now.`;
          } else if (onlineStatus.reason === 'offline') {
            conversationSource = 'online-fallback';
            conversationSourceDetail = 'The device is offline right now, so I stayed with the local conversation reply.';
          }
        }
        const localMiniConversation = await refineWithLocalMiniEngine({
          mode: 'conversation',
          text: offlineConversationReply,
          question: trimmedQuestion,
          topic: threadSnapshot?.currentTopic || messageAnalysis.effectiveTopic || 'conversation',
          preferredStyle: baseThreadState.preferredStyle,
          mood: baseThreadState.currentMood,
        });
        offlineConversationReply = localMiniConversation.text;
        if (conversationSource !== 'online') {
          conversationSourceDetail = `${conversationSourceDetail} ${localMiniConversation.detail}`.trim();
        }
        await saveLightThreadSnapshot({
          threadId: targetThreadId,
          question: trimmedQuestion,
          answer: offlineConversationReply,
          previousSnapshot: threadSnapshot,
          route: 'conversation',
          intent: messageAnalysis.parsedIntent,
        });
        await appendAiMessageWithDelay(
          appendMessage,
          polishResponseText(`${offlineConversationReply}\n\n${buildAnswerSourceLine(conversationSource, conversationSourceDetail)}`)
        );
        return;
      }

      if (generationRequest) {
        const downloadedPacks = await getStoredSubjectPacks();
        const generation = await generateText(generationRequest, downloadedPacks);
        const generationText = `${generation.text}\n\nWord count: ${generation.wordCount} words`;
        await saveLightThreadSnapshot({
          threadId: targetThreadId,
          question: trimmedQuestion,
          answer: generationText,
          previousSnapshot: threadSnapshot,
          topic: generation.topic,
          subject: generationRequest.subject,
          route: 'generation',
          intent: messageAnalysis.parsedIntent,
        });
        await appendAiMessageWithDelay(appendMessage, polishResponseText(generationText));
        return;
      }

      const parsedIntent = messageAnalysis.parsedIntent;
      const topicKey = normalizeTopicKey(messageAnalysis.effectiveTopic || parsedIntent.referencedTopic || parsedIntent.topic || trimmedQuestion);
      const result = await generateOfflineStudyResponse(
        trimmedQuestion,
        parsedIntent,
        priorConversationHistory,
        topicContexts[topicKey] ?? null,
        offlineDepthBias,
        messageAnalysis.effectiveTopic || parsedIntent.referencedTopic || parsedIntent.topic || trimmedQuestion,
        targetThreadId
      );

      if (result.route === 'out_of_scope') {
        const fallbackConversationReply =
          conversation.matched
            ? conversation.answer
            : buildOfflineConversationReply(trimmedQuestion, messageAnalysis, priorConversationHistory, threadSnapshot);
        await saveLightThreadSnapshot({
          threadId: targetThreadId,
          question: trimmedQuestion,
          answer: fallbackConversationReply,
          previousSnapshot: threadSnapshot,
          route: 'conversation',
          intent: messageAnalysis.parsedIntent,
        });
        await appendAiMessageWithDelay(
          appendMessage,
          polishResponseText(`${fallbackConversationReply}\n\n${buildAnswerSourceLine('offline', 'Conversation routing stayed local.')}`)
        );
        return;
      }

      let finalText = result.answer;

      if (!result.clarificationQuestion && result.confidenceMessage) {
        finalText = `${finalText}\n\n${result.confidenceMessage}`;
      }

      if (!result.clarificationQuestion && result.proactiveNotes.length > 0) {
        finalText = `${finalText}\n\n${result.proactiveNotes.join('\n\n')}`;
      }

      finalText = await augmentReasoningResponse({
        question: trimmedQuestion,
        responseText: finalText,
        topic: result.topic,
        subject: result.subject,
        type: mapIntentToLogicType(parsedIntent.intent),
        confidence: result.confidenceScore >= 70 ? 'HIGH' : result.confidenceScore >= 40 ? 'MEDIUM' : 'LOW',
        messages: priorConversationHistory,
      });

      let answerSource: 'online' | 'offline' | 'online-fallback' = 'offline';
      let answerSourceDetail =
        result.decisionSource === 'foundation'
          ? 'Built from PocketScholar offline foundation knowledge with related-topic support.'
          : result.decisionSource === 'inferred'
            ? 'Built from local packs with offline reasoning.'
            : result.decisionSource === 'guarded'
              ? 'Local offline guardrails limited the answer to avoid guessing.'
              : result.decisionSource === 'missing'
                ? 'Offline mode could not verify enough local knowledge.'
                : 'Grounded in your local study packs.';

      if (appMode === 'online') {
        const onlineStatus = await getOnlineAiStatus();
        if (onlineStatus.ready && (await canUseConfiguredOnlineAi())) {
          const onlineResult = await requestOnlineAi(
            [
              {
                role: 'system',
                content:
                  'You are PocketScholar online study AI. Give a direct, helpful answer. Prefer the local evidence provided. If the local evidence is thin, say so clearly instead of pretending to know more.',
              },
              {
                role: 'user',
                content: `Question: ${trimmedQuestion}\n\n${buildOnlineEvidence(result.topic, result.subject, result.sourceSentences, finalText)}`,
              },
            ],
            900
          );

          if (onlineResult.ok) {
            await maybeConsumeConfiguredOnlineCredit();
            finalText = onlineResult.text;
            answerSource = 'online';
            answerSourceDetail = `${onlineResult.provider === 'gemini' ? 'Gemini' : 'Groq'} ${onlineResult.model}.`;
          } else {
            answerSource = 'online-fallback';
            answerSourceDetail = describeOnlineFailure(onlineResult);
          }
        } else if (onlineStatus.reason === 'missing_api_key') {
          answerSource = 'online-fallback';
          answerSourceDetail = `${onlineStatus.provider === 'gemini' ? 'Gemini' : 'Groq'} is selected, but no API key is configured yet.`;
        } else if (!(await canUseConfiguredOnlineAi())) {
          const plan = await getOnlineAiPlan();
          const provider = await getEffectiveOnlineAiProvider();
          answerSource = 'online-fallback';
          answerSourceDetail =
            plan === 'free'
              ? "Today's free online chat limit is used up, so I stayed with the local answer."
              : `${provider === 'gemini' ? 'Gemini' : 'Groq'} premium mode is selected, but online AI could not be used right now.`;
        } else if (onlineStatus.reason === 'offline') {
          answerSource = 'online-fallback';
          answerSourceDetail = 'The device is offline right now, so I stayed with the local answer.';
        }
      }

      if (answerSource !== 'online') {
        const localMiniStudy = await refineWithLocalMiniEngine({
          mode: 'study',
          text: finalText,
          question: trimmedQuestion,
          topic: result.topic,
          preferredStyle: baseThreadState.preferredStyle,
          mood: baseThreadState.currentMood,
        });
        finalText = localMiniStudy.text;
        answerSourceDetail = `${answerSourceDetail} ${localMiniStudy.detail}`.trim();
      }

      finalText = `${finalText}\n\n${buildAnswerSourceLine(answerSource, answerSourceDetail)}`;

      const nextSessionTopics = Array.from(new Set([...sessionTopics, result.topic]));
      const nextUserTurnCount = userTurnCount + 1;
      finalText = maybeAppendReviewOffer(finalText, nextUserTurnCount, nextSessionTopics);
      const askSources = buildAskSourceLabels(result.matches);

      await appendAiMessageWithDelay(appendMessage, polishResponseText(finalText), { sources: askSources });

      setTopicContexts((current) => ({
        ...current,
        [normalizeTopicKey(result.topic)]: result.topicContext,
      }));
      setSessionTopics(nextSessionTopics);
      setUserTurnCount(nextUserTurnCount);
      await saveThreadMemorySnapshot({
        threadId: targetThreadId,
        currentTopic: result.topic,
        currentSubject: result.subject,
        topicTrail: nextSessionTopics.slice(-8),
        lastQuestion: trimmedQuestion,
        rollingSummary: buildRollingSummary(
          (await getThreadMemorySnapshot(targetThreadId))?.rollingSummary ?? '',
          trimmedQuestion,
          result.topic,
          finalText
        ),
        threadState: buildThreadState({
          question: trimmedQuestion,
          intent: parsedIntent,
          previousSummary: threadSnapshot?.rollingSummary,
          previousState: threadSnapshot?.threadState ?? null,
          responseText: finalText,
          route: messageAnalysis.route,
        }),
        updatedAt: new Date().toISOString(),
      });
    } catch {
      await appendAiMessageWithDelay(appendMessage, "I couldn't finish that search right now. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const handleRegenerateMessage = async (messageId: string) => {
    const retry = findPreviousUserMessage(messages, messageId);

    if (!retry) {
      showDialog({
        title: 'Nothing to regenerate',
        message: 'This reply does not have an earlier user question to retry yet.',
      });
      return;
    }

    scrollOnNextContentRef.current = true;
    await runAskQuestion(retry.message.text, {
      appendUserMessage: false,
      priorMessages: retry.priorMessages,
      priorConversationHistory: trimConversationHistory(retry.priorMessages),
      threadId: activeThreadId || undefined,
    });
  };

  const handleAsk = async () => {
    if (!query.trim() || loading || !activeThreadId) return;

    const question = normalizeUserInput(query.trim());
    setQuery('');
    await runAskQuestion(question);
  };

  return (
    <SafeAreaView style={styles.container} edges={['bottom']}>
      <KeyboardAvoidingView
        style={styles.container}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={KEYBOARD_OFFSET}
      >
        <View style={styles.topBar}>
          <View style={styles.topBarCopy}>
            <Text style={styles.topBarTitle}>Ask AI</Text>
            <Text style={styles.topBarText} numberOfLines={1}>
              {activeThread?.title || 'Your recent Ask conversations'}
            </Text>
          </View>
          <TouchableOpacity style={[styles.topActionBtn, loading && styles.topActionBtnDisabled]} onPress={handleNewChat} disabled={loading}>
            <Text style={styles.topActionBtnText}>New Chat</Text>
          </TouchableOpacity>
          <View style={[styles.modePill, connectivityMode === 'online' ? styles.modePillOnline : styles.modePillOffline]}>
            <Text style={styles.modePillText}>{connectivityMode === 'online' ? 'ONLINE' : 'OFFLINE'}</Text>
          </View>
        </View>

        <View style={styles.helperBar}>
          <Text style={styles.helperText}>
            {loading
              ? connectivityMode === 'online'
                ? 'Thinking through your question...'
                : 'Offline study core and Mini Lite are shaping your reply...'
              : sessionTopics.length > 0
                ? `Session memory: ${formatTopicCount(sessionTopics.length)} in play.`
                : connectivityMode === 'online'
                  ? 'Ask from your offline packs, or use online mode when available.'
                  : 'Offline study core plus Mini Lite local refinement is ready.'}
          </Text>
        </View>

        <ScrollView
          ref={scrollRef}
          style={styles.scroll}
          contentContainerStyle={{ padding: 16, paddingBottom: 148 + Math.max(insets.bottom, 12), flexGrow: 1 }}
          onContentSizeChange={maybeScrollToLatest}
          onScroll={handleChatScroll}
          scrollEventThrottle={16}
          keyboardShouldPersistTaps="handled"
        >
          {messages.length === 0 ? (
            <View style={styles.emptyState}>
              <Text style={styles.emptyIcon}>ASK</Text>
              <Text style={styles.emptyTitle}>Ask PocketScholar</Text>
              <Text style={styles.emptyText}>{greeting}</Text>
            </View>
          ) : null}

          {messages.map((message) => (
            <View
              key={message.id}
              style={[styles.bubble, message.role === 'user' ? styles.userBubble : message.role === 'system' ? styles.systemBubble : styles.aiBubble]}
            >
              {message.role === 'ai' ? <Text style={styles.aiLabel}>POCKETSCHOLAR</Text> : null}
              {message.role === 'system' ? <Text style={styles.systemLabel}>SYSTEM</Text> : null}
              <Text style={styles.bubbleText}>{message.text}</Text>
              {message.role === 'ai' && message.sources && message.sources.length > 0 ? (
                <View style={styles.sourceRow}>
                  {uniqueStrings(message.sources).map((source) => (
                    <TouchableOpacity key={`${message.id}-${source}`} style={styles.sourceChip} onPress={() => handleOpenAskSource(source)}>
                      <Text style={styles.sourceChipText}>{parseAskSourceLabel(source).display}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              ) : null}
              <View style={styles.metaRow}>
                <Text style={styles.timestamp}>{formatTime(message.createdAt)}</Text>
                <View style={styles.metaActions}>
                  {message.role === 'ai' ? (
                    <>
                      <TouchableOpacity onPress={() => handleRegenerateMessage(message.id)} disabled={loading}>
                        <Text style={[styles.copyText, loading && styles.deleteTextDisabled]}>Regenerate</Text>
                      </TouchableOpacity>
                      <TouchableOpacity onPress={() => handleCopyMessage(message)} disabled={loading}>
                        <Text style={[styles.copyText, loading && styles.deleteTextDisabled]}>
                          {copiedMessageId === message.id ? 'Copied' : 'Copy'}
                        </Text>
                      </TouchableOpacity>
                    </>
                  ) : null}
                  <TouchableOpacity onPress={() => handleDeleteMessage(message.id)} disabled={loading}>
                    <Text style={[styles.deleteText, loading && styles.deleteTextDisabled]}>Delete</Text>
                  </TouchableOpacity>
                </View>
              </View>
            </View>
          ))}

          {loading ? (
            <View style={[styles.bubble, styles.aiBubble, styles.loadingBubble]}>
              <Text style={styles.aiLabel}>{connectivityMode === 'online' ? 'POCKETSCHOLAR THINKING' : 'OFFLINE STUDY CORE THINKING'}</Text>
              <Text style={styles.loadingText}>
                {connectivityMode === 'online'
                  ? 'Checking your study context and building the best reply...'
                  : 'Searching offline knowledge, then refining the answer with Mini Lite...'}
              </Text>
            </View>
          ) : null}
        </ScrollView>
        <View style={[styles.inputBar, { paddingBottom: Math.max(insets.bottom, 12) }]}>
          <TextInput
            style={styles.input}
            value={query}
            onChangeText={setQuery}
            placeholder={loading ? 'PocketScholar is working...' : 'Ask anything from your PocketScholar study packs...'}
            placeholderTextColor="#a0a0b0"
            returnKeyType="send"
            multiline
            editable={!loading}
            onSubmitEditing={handleAsk}
          />
          <TouchableOpacity style={[styles.sendBtn, !canSend && styles.sendBtnDisabled]} onPress={handleAsk} disabled={!canSend}>
            <Text style={styles.sendText}>{loading ? 'Wait' : 'Send'}</Text>
          </TouchableOpacity>
        </View>

      </KeyboardAvoidingView>
      {dialogNode}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0d0d1a' },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#1e1e3a',
    backgroundColor: '#0d0d1a',
  },
  topBarCopy: { flex: 1 },
  topBarTitle: { color: '#ffffff', fontSize: 15, fontWeight: '700' },
  topBarText: { color: '#a0a0b0', fontSize: 12, marginTop: 3 },
  topActionBtn: { borderRadius: 12, backgroundColor: '#16213e', borderWidth: 1, borderColor: '#223156', paddingHorizontal: 12, paddingVertical: 10 },
  topActionBtnDisabled: { opacity: 0.45 },
  topActionBtnText: { color: '#ffffff', fontSize: 12, fontWeight: '700' },
  modePill: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 6, borderWidth: 1 },
  modePillOnline: { backgroundColor: '#3a0f18', borderColor: '#e94560' },
  modePillOffline: { backgroundColor: '#16213e', borderColor: '#2c355c' },
  modePillText: { color: '#ffffff', fontSize: 11, fontWeight: '800', letterSpacing: 0.8 },
  helperBar: { paddingHorizontal: 16, paddingVertical: 10, backgroundColor: '#11162a', borderBottomWidth: 1, borderBottomColor: '#1e1e3a' },
  helperText: { color: '#94a3b8', fontSize: 12, lineHeight: 18 },
  scroll: { flex: 1 },
  emptyState: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24, paddingBottom: 40 },
  emptyIcon: { fontSize: 22, color: '#e94560', marginBottom: 16, fontWeight: '800', letterSpacing: 2 },
  emptyTitle: { color: '#ffffff', fontSize: 22, fontWeight: '700', marginBottom: 10, textAlign: 'center' },
  emptyText: { color: '#a0a0b0', fontSize: 14, textAlign: 'center', lineHeight: 22, maxWidth: 320 },
  bubble: { maxWidth: '88%', borderRadius: 18, padding: 14, marginBottom: 12 },
  userBubble: { backgroundColor: '#533483', alignSelf: 'flex-end', borderBottomRightRadius: 6 },
  aiBubble: { backgroundColor: '#16213e', alignSelf: 'flex-start', borderWidth: 1, borderColor: '#1e1e3a', borderBottomLeftRadius: 6 },
  systemBubble: { backgroundColor: '#1f2937', alignSelf: 'center', borderWidth: 1, borderColor: '#334155' },
  loadingBubble: { opacity: 0.95 },
  aiLabel: { color: '#e94560', fontSize: 10, fontWeight: '800', letterSpacing: 1, marginBottom: 6 },
  systemLabel: { color: '#cbd5e1', fontSize: 10, fontWeight: '800', letterSpacing: 1, marginBottom: 6 },
  bubbleText: { color: '#ffffff', fontSize: 14, lineHeight: 22 },
  loadingText: { color: '#dbe4ff', fontSize: 14, lineHeight: 21, fontStyle: 'italic' },
  sourceRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10 },
  sourceChip: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 6, backgroundColor: '#0f172a', borderWidth: 1, borderColor: '#223156' },
  sourceChipText: { color: '#dbe4ff', fontSize: 11, fontWeight: '700' },
  metaRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 10, gap: 12 },
  metaActions: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  timestamp: { color: '#a0a0b0', fontSize: 10 },
  copyText: { color: '#93c5fd', fontSize: 11, fontWeight: '700' },
  deleteText: { color: '#fda4af', fontSize: 11, fontWeight: '700' },
  deleteTextDisabled: { color: '#6b7280' },
  inputBar: { flexDirection: 'row', alignItems: 'flex-end', backgroundColor: '#11162a', paddingTop: 12, paddingHorizontal: 12, borderTopWidth: 1, borderTopColor: '#1e1e3a', gap: 8 },
  input: { flex: 1, minHeight: 52, maxHeight: 110, backgroundColor: '#0d0d1a', color: '#ffffff', borderRadius: 14, paddingHorizontal: 14, paddingVertical: 13, fontSize: 14, borderWidth: 1, borderColor: '#1e1e3a' },
  sendBtn: { backgroundColor: '#e94560', borderRadius: 12, paddingHorizontal: 16, paddingVertical: 14 },
  sendBtnDisabled: { opacity: 0.45 },
  sendText: { color: '#ffffff', fontSize: 14, fontWeight: '700' },
});
