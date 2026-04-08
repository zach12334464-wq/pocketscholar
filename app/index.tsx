import { useFocusEffect } from '@react-navigation/native';
import * as DocumentPicker from 'expo-document-picker';
import { router, useLocalSearchParams } from 'expo-router';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
    ActivityIndicator,
    AppState,
    KeyboardAvoidingView,
    Platform,
    ScrollView,
    Share,
    StatusBar,
    StyleSheet,
    Text,
    TextInput,
    TouchableOpacity,
    View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import {
    getOnlineAiStatus,
    requestBestOnlineAi,
    type ChatCompletionMessage,
    type OnlineAiFailure,
    type OnlineAiFailureReason,
    type OnlineAiSuccess,
} from '../lib/ai';
import { getAppConnectivityMode, setAppConnectivityMode, subscribeToAppConnectivityMode, type AppConnectivityMode } from '../lib/appMode';
import {
    appendStoredMessage,
    createChatThread,
    createStoredMessage,
    deleteStoredMessage,
    ensureFreshChatThread,
    getChatThread,
    getChatThreads,
    StoredChatMessage,
    StoredChatThread,
} from '../lib/chatHistory';
import { answerFromChatMemory, buildChatMemoryContextText, rememberUserMessage } from '../lib/chatMemory';
import { normalizeUserInput } from '../lib/inputAssist';
import { answerWithLocalMiniEngine, chatWithLocalMiniEngine } from '../lib/localMiniEngine';
import { buildMemoryContextText, recordStudyActivity } from '../lib/memoryEngine';
import {
    addNotebookDocuments,
    addNotebookDocumentsForThread,
    answerNotebookQuestion,
    clearNotebookDocumentsForThread,
    describeNotebookUploadError,
    extractNotebookDocumentFromAsset,
    getNotebookDocumentsForThread,
    NotebookDocument,
    searchNotebookContext,
} from '../lib/notebook';
import type { SubjectPackContextMatch } from '../lib/offlineContent';
import { getStoredSubjectPacks, searchSubjectPackContext } from '../lib/offlineContent';
import {
    ensureAutomaticOnDeviceMiniModelDownload,
    ensureOnDeviceMiniModelReady,
    isAndroidOfflineRuntimeEmergencyDisabled,
} from '../lib/onDeviceMiniModel';
import { useAppDialog } from '../lib/useAppDialog';
import { useOfflineAiStatus } from '../lib/useOfflineAiStatus';

const KEYBOARD_OFFSET = Platform.OS === 'android' ? 80 : 0;

const DOCUMENT_TYPES = [
  'text/plain',
  'text/markdown',
  'text/csv',
  'text/tab-separated-values',
  'text/html',
  'text/xml',
  'text/yaml',
  'application/json',
  'application/x-yaml',
  'application/xml',
  'application/xhtml+xml',
  'application/javascript',
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/rtf',
  'application/octet-stream',
];

const SUPPORTED_TYPES = Platform.OS === 'web' ? DOCUMENT_TYPES : [...DOCUMENT_TYPES, 'image/*'];
const AI_REQUEST_TIMEOUT_MS = 25000;
const MESSAGE_APPEND_RETRIES = 2;

type NotebookAnswerPath = 'memory' | 'notebook_grounded' | 'online' | 'offline' | 'fallback';

type NotebookFallbackReason =
  | 'startup_preparing'
  | 'offline_downloading'
  | 'provider_unavailable'
  | 'offline_unavailable'
  | 'storage_failed'
  | 'unexpected';

type NotebookReplyResult = {
  text: string;
  answerBadge?: string;
  answerDetail?: string;
  sources?: string[];
  pathUsed: NotebookAnswerPath;
  success: boolean;
};

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string) {
  return new Promise<T>((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error(message)), timeoutMs);
    promise
      .then((value) => {
        clearTimeout(timeout);
        resolve(value);
      })
      .catch((error) => {
        clearTimeout(timeout);
        reject(error);
      });
  });
}

function getSafeErrorMessage(error: unknown) {
  if (error instanceof Error && error.message.trim()) {
    return error.message.trim();
  }

  return 'The request could not be completed.';
}

function buildWarmFallbackReply(params: {
  connectivityMode: AppConnectivityMode;
  offlineReady: boolean;
  downloading: boolean;
  startupPreparing: boolean;
}) {
  if (params.startupPreparing) {
    return 'I am getting things ready for you now. Give me one moment, then send that again and I will help.';
  }

  if (params.downloading) {
    return params.connectivityMode === 'offline'
      ? 'I am still getting private offline study files ready. Stay with me for a moment and I will be ready as soon as setup finishes.'
      : 'I am still here with you. The offline files are finishing setup, so if cloud help is busy right now you can try again in a moment.';
  }

  if (params.connectivityMode === 'online') {
    return params.offlineReady
      ? 'I am still here with you. The cloud answer did not come through this time, but you can try again now and I will keep working from what is available.'
      : 'I am still here with you. The answer did not come through this time, but please try again and I will do my best with what is ready on this device.';
  }

  return 'I am still here with you in private mode. The full answer did not come through this time, but ask again and I will keep it simple and helpful.';
}

function buildWarmFallbackDetail(
  reason: NotebookFallbackReason,
  params: {
    connectivityMode: AppConnectivityMode;
    offlineReady: boolean;
    offlineDetail?: string;
    errorDetail?: string;
  }
) {
  switch (reason) {
    case 'startup_preparing':
      return 'Chat is still preparing your notes, packs, and AI routes.';
    case 'offline_downloading':
      return params.offlineDetail || 'Offline AI is still downloading and verifying its local files.';
    case 'provider_unavailable':
      return params.offlineReady
        ? 'The main AI route did not answer, so the app stayed on a safe backup path.'
        : 'The main AI route did not answer, and offline AI is not fully ready yet.';
    case 'offline_unavailable':
      return params.connectivityMode === 'offline'
        ? 'Private mode is not fully ready yet, so I stayed on a safe local fallback.'
        : 'Offline backup was not ready when the cloud route missed this request.';
    case 'storage_failed':
      return 'The chat could not save this message cleanly, so the request was stopped before anything broke.';
    case 'unexpected':
    default:
      return params.errorDetail || 'The request hit an unexpected problem, so I returned a safe fallback reply.';
  }
}

function createWarmFallbackResult(params: {
  connectivityMode: AppConnectivityMode;
  offlineReady: boolean;
  downloading: boolean;
  startupPreparing: boolean;
  offlineDetail?: string;
  reason: NotebookFallbackReason;
  errorDetail?: string;
}): NotebookReplyResult {
  return {
    text: buildWarmFallbackReply(params),
    answerBadge: params.connectivityMode === 'online' ? 'Chat backup' : 'Private mode backup',
    answerDetail: buildWarmFallbackDetail(params.reason, {
      connectivityMode: params.connectivityMode,
      offlineReady: params.offlineReady,
      offlineDetail: params.offlineDetail,
      errorDetail: params.errorDetail,
    }),
    sources: undefined,
    pathUsed: 'fallback',
    success: false,
  };
}

function buildStartupHelperMessage(params: {
  startupPreparing: boolean;
  startupNotice: string;
  offlineDetail: string;
  offlineDownloading: boolean;
}) {
  if (params.startupPreparing) {
    return 'Getting your chat ready...';
  }
  if (params.startupNotice) {
    return params.startupNotice;
  }
  if (params.offlineDownloading) {
    return params.offlineDetail;
  }
  return params.offlineDetail;
}

function formatDocSummary(documents: NotebookDocument[]) {
  if (documents.length === 0) {
    return 'No Notebook files yet.';
  }

  if (documents.length === 1) {
    return `1 Notebook file loaded: ${documents[0].name}`;
  }

  return `${documents.length} Notebook files loaded`;
}

function formatTime(value: string) {
  const date = new Date(value);
  const now = new Date();
  const sameDay = date.toDateString() === now.toDateString();
  return sameDay
    ? date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    : date.toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function formatDocumentCount(count: number) {
  return `${count} file${count === 1 ? '' : 's'}`;
}

function buildChatSubtitle(params: {
  answeringQuestion: boolean;
  uploadingDocuments: boolean;
  notebookReady: boolean;
  documents: NotebookDocument[];
  onlineAiEnabled: boolean;
  packCount: number;
}) {
  if (params.uploadingDocuments) {
    return 'Adding files to your notebook...';
  }

  if (params.answeringQuestion) {
    return 'AI is thinking...';
  }

  if (params.notebookReady || params.packCount > 0) {
    const pieces = [];
    if (params.notebookReady) {
      pieces.push(formatDocumentCount(params.documents.length));
    }
    if (params.packCount > 0) {
      pieces.push(`${params.packCount} pack${params.packCount === 1 ? '' : 's'} ready`);
    }
    return `${pieces.join(' · ')} ready for grounded answers`;
  }

  return params.onlineAiEnabled
    ? 'Ask anything. Upload files or download packs when you want grounded answers.'
    : 'Ask anything. Download study files for stronger offline answers.';
}

function buildPackSourceLabels(matches: SubjectPackContextMatch[]) {
  return uniqueStrings(matches.slice(0, 6).map((match) => `${match.packId}|||${match.packLabel}|||${match.topicTitle}`));
}

function uniqueStrings(values: string[]) {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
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

function buildOnlineChatMessages(priorMessages: StoredChatMessage[], question: string): ChatCompletionMessage[] {
  const history: ChatCompletionMessage[] = priorMessages
    .filter((message) => message.role === 'user' || message.role === 'ai')
    .slice(-8)
    .map((message) => ({
      role: message.role === 'user' ? 'user' : 'assistant' as const,
      content: message.text,
    }));

  return [
    {
      role: 'system' as const,
      content:
        'You are PocketScholar. Answer clearly, helpfully, and honestly. Keep replies concise by default and say when you are uncertain.',
    },
    ...history,
    {
      role: 'user' as const,
      content: question,
    },
  ];
}

function buildOfflineRecentConversationContext(priorMessages: StoredChatMessage[], question: string) {
  const relevantMessages = priorMessages
    .filter((message) => message.role === 'user' || message.role === 'ai')
    .slice(-14);
  const summarizeMessage = (message: StoredChatMessage) => {
    const compact = message.text.replace(/\s+/g, ' ').trim();
    if (!compact) {
      return '';
    }

    if (message.role === 'user') {
      return `User wanted: ${compact.slice(0, 96).trim()}${compact.length > 96 ? '...' : ''}`;
    }

    return `Assistant replied: ${compact.slice(0, 108).trim()}${compact.length > 108 ? '...' : ''}`;
  };
  const recentTurns = relevantMessages
    .slice(-6)
    .map((message) => `${message.role === 'user' ? 'User' : 'Assistant'}: ${message.text.replace(/\s+/g, ' ').trim()}`)
    .filter(Boolean);
  const olderTurns = relevantMessages
    .slice(0, -6)
    .map(summarizeMessage)
    .filter(Boolean);

  if (olderTurns.length > 0) {
    const summary = olderTurns.slice(-4).join(' | ');
    recentTurns.unshift(`Conversation summary: ${summary}`);
  }

  recentTurns.push(`User: ${question.replace(/\s+/g, ' ').trim()}`);
  return recentTurns.join('\n');
}

function getOnlineProviderLabel(_provider: 'groq' | 'gemini') {
  return 'Cloud';
}

function getOnlineAnswerDetail(result: OnlineAiSuccess) {
  return `Answered by the cloud assistant.`;
}

function getOnlineFailureReasonLabel(reason: OnlineAiFailureReason, statusCode?: number) {
  switch (reason) {
    case 'offline':
      return 'the device is offline';
    case 'missing_api_key':
      return 'no online API key is available';
    case 'invalid_api_key':
      return 'the API key was rejected';
    case 'rate_limited':
      return 'the provider is rate limited';
    case 'request_timeout':
      return 'the provider timed out';
    case 'request_failed_network':
      return 'the network request failed';
    case 'empty_response':
      return 'the provider returned an empty reply';
    case 'request_failed':
      return statusCode ? `the provider returned HTTP ${statusCode}` : 'the provider request failed';
    default:
      return 'the provider request failed';
  }
}

function getOnlineFallbackDetail(result: OnlineAiFailure) {
  const attempts = result.attemptedProviders?.length
    ? result.attemptedProviders
    : [{ provider: result.provider, model: result.model, reason: result.reason, statusCode: result.statusCode }];
  const labels = uniqueStrings(attempts.map((attempt) => getOnlineProviderLabel(attempt.provider)));
  const lastAttempt = attempts[attempts.length - 1];
  return `Private mode stepped in because ${labels.join(' then ').toLowerCase()} could not answer: ${getOnlineFailureReasonLabel(lastAttempt.reason, lastAttempt.statusCode)}.`;
}

function combineAnswerDetails(...details: (string | undefined)[]) {
  return details.map((detail) => detail?.trim()).filter(Boolean).join(' ');
}

function getStudyActivityMeta(pathUsed: NotebookAnswerPath) {
  switch (pathUsed) {
    case 'notebook_grounded':
      return { subject: 'Notebook', mode: 'notebook' as const };
    case 'memory':
      return { subject: 'Memory', mode: 'ask' as const };
    case 'offline':
      return { subject: 'Offline AI', mode: 'ask' as const };
    case 'online':
      return { subject: 'Cloud AI', mode: 'ask' as const };
    case 'fallback':
    default:
      return { subject: 'Chat backup', mode: 'ask' as const };
  }
}

function formatQualityBadge(document: NotebookDocument) {
  if (document.extractionStatus === 'poor') {
    return `Not usable for chat yet • ${document.textLength} chars`;
  }

  if (document.extractionStatus === 'good') {
    return `${document.textLength} chars extracted`;
  }

  return `${document.extractionStatus.toUpperCase()} extraction • ${document.textLength} chars`;
}

function hasUsableNotebookDocument(documents: NotebookDocument[]) {
  return documents.some((document) => document.extractionStatus !== 'poor' && document.textLength >= 120);
}

function buildUploadSummary(documents: NotebookDocument[]) {
  const warnings = documents
    .flatMap((document) => document.qualityWarnings.slice(0, 1).map((warning) => `${document.name}: ${warning}`))
    .slice(0, 3);

  if (warnings.length === 0) {
    return formatDocSummary(documents);
  }

  return `${formatDocSummary(documents)}\n\nExtraction notes:\n${warnings.map((warning) => `- ${warning}`).join('\n')}`;
}

export default function Index() {
  const [threads, setThreads] = useState<StoredChatThread[]>([]);
  const [activeThreadId, setActiveThreadId] = useState('');
  const [input, setInput] = useState('');
  const [uploadingDocuments, setUploadingDocuments] = useState(false);
  const [answeringQuestion, setAnsweringQuestion] = useState(false);
  const [startupPreparing, setStartupPreparing] = useState(true);
  const [startupNotice, setStartupNotice] = useState('');
  const [aiStage, setAiStage] = useState<'idle' | 'preparing' | 'thinking' | 'uploading'>('idle');
  const [documents, setDocuments] = useState<NotebookDocument[]>([]);
  const [packCount, setPackCount] = useState(0);
  const [connectivityMode, setConnectivityMode] = useState<AppConnectivityMode>('online');
  const [copiedMessageId, setCopiedMessageId] = useState('');
  const scrollRef = useRef<ScrollView>(null);
  const isNearBottomRef = useRef(true);
  const scrollOnNextContentRef = useRef(true);
  const isMountedRef = useRef(true);
  const activeRequestIdRef = useRef(0);
  const inFlightThreadIdRef = useRef<string | null>(null);
  const queuedQuestionRef = useRef<{ question: string; threadId?: string } | null>(null);
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ threadAction?: string; threadId?: string; nonce?: string }>();
  const { showDialog, dialogNode } = useAppDialog();
  const offlineAi = useOfflineAiStatus();
  const activeThread = threads.find((thread) => thread.id === activeThreadId) ?? null;
  const messages = useMemo(() => activeThread?.messages ?? [], [activeThread]);
  const notebookReady = documents.length > 0;
  const usableNotebookReady = useMemo(() => hasUsableNotebookDocument(documents), [documents]);
  const busy = uploadingDocuments || answeringQuestion;
  const canSend = Boolean(input.trim()) && !answeringQuestion;

  const isRequestStillActive = (requestId: number) => activeRequestIdRef.current === requestId && isMountedRef.current;

  const handleOpenNotebookSource = (source: string) => {
    const parts = source.split('|||');
    if (parts.length === 3) {
      const [packId, , topicTitle] = parts;
      router.push(
        `/library?packId=${encodeURIComponent(packId)}&topic=${encodeURIComponent(topicTitle)}&nonce=${Date.now()}` as never
      );
      return;
    }

    router.push(`/notebook-source?name=${encodeURIComponent(source)}` as never);
  };

  const handleCopyMessage = async (message: StoredChatMessage) => {
    const text = [
      message.text,
      ...(message.sources ?? []).map((source) => `Source: ${source}`),
    ]
      .filter(Boolean)
      .join('\n\n');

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

  const handleDownloadOfflineAi = async () => {
    if (busy || offlineAi.downloading || offlineAi.ready) {
      return;
    }

    try {
      await ensureAutomaticOnDeviceMiniModelDownload();
    } catch (error) {
      showDialog({
        title: 'Offline AI download failed',
        message: error instanceof Error ? error.message : 'The offline AI model could not start downloading.',
      });
    }
  };

  const ensureActiveNotebookThreadId = async () => {
    if (activeThreadId) {
      return activeThreadId;
    }

    const chatState = await ensureFreshChatThread('notebook');
    if (isMountedRef.current) {
      setThreads(chatState.threads);
      setActiveThreadId(chatState.activeThread.id);
    }
    return chatState.activeThread.id;
  };

  useEffect(() => {
    isMountedRef.current = true;

    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      if ((nextState === 'background' || nextState === 'inactive') && answeringQuestion) {
        activeRequestIdRef.current = 0; // Clear request ID to allow proper cleanup
        inFlightThreadIdRef.current = null;
        if (isMountedRef.current) {
          setAnsweringQuestion(false);
          setAiStage('idle');
          setStartupNotice('Chat paused when the app went to the background. Send the message again and I will continue cleanly.');
        }
      }
    });

    return () => {
      subscription.remove();
    };
  }, [answeringQuestion]);

  useEffect(() => {
    let active = true;
    if (isMountedRef.current) {
      setStartupPreparing(true);
      setStartupNotice('');
    }

    Promise.all([ensureFreshChatThread('notebook'), getStoredSubjectPacks()])
      .then(async ([chatState, packs]) => {
        if (!active || !isMountedRef.current) return;
        const storedDocuments = await getNotebookDocumentsForThread(chatState.activeThread.id);
        if (!active || !isMountedRef.current) return;
        // Guard: only update threads if no AI request is in progress
        if (activeRequestIdRef.current === 0) {
          setThreads(chatState.threads);
        }
        setActiveThreadId(chatState.activeThread.id);
        setDocuments(storedDocuments);
        setPackCount(packs.length);
        setStartupNotice('');
      })
      .catch((error) => {
        console.error('[chat] Startup preparation failed', error);
        if (active && isMountedRef.current) {
          // Guard: only clear threads if no AI request is in progress to avoid losing messages
          if (activeRequestIdRef.current === 0) {
            setThreads([]);
          }
          setDocuments([]);
          setPackCount(0);
          setStartupNotice('Chat is open and ready, but some saved data could not load yet. You can still send a message.');
        }
      })
      .finally(() => {
        if (active && isMountedRef.current) {
          setStartupPreparing(false);
        }
      });

    return () => {
      active = false;
    };
  }, []);

  useFocusEffect(
    React.useCallback(() => {
      let active = true;

      const unsubscribeMode = subscribeToAppConnectivityMode((mode) => {
        try {
          if (active && isMountedRef.current) {
            setConnectivityMode(mode);
          }
        } catch (error) {
          console.error('[chat] Connectivity mode change failed', error);
        }
      });

      // Guard: skip expensive refresh if AI is currently thinking OR if we're in the middle of a mode switch
      if (activeRequestIdRef.current === 0) {
        Promise.all([getAppConnectivityMode(), getStoredSubjectPacks()])
          .then(async ([mode, packs]) => {
            const threadId = activeThreadId || (await ensureFreshChatThread('notebook')).activeThread.id;
            const storedDocuments = await getNotebookDocumentsForThread(threadId);
            if (active && isMountedRef.current && activeRequestIdRef.current === 0) {
              setConnectivityMode(mode);
              setDocuments(storedDocuments);
              setPackCount(packs.length);
            }
          })
          .catch((error) => {
            console.error('[chat] Focus refresh failed', error);
            if (active && isMountedRef.current) {
              setStartupNotice('Chat is ready, though some background refresh work did not finish. You can keep using it.');
            }
          });
      } else {
        // AI is processing, just update connectivity mode safely
        getAppConnectivityMode().then((mode) => {
          if (active && isMountedRef.current) {
            setConnectivityMode(mode);
          }
        }).catch((error) => {
          console.error('[chat] Safe connectivity mode update failed', error);
        });
      }

      return () => {
        active = false;
        unsubscribeMode();
      };
    }, [activeThreadId])
  );

  useEffect(() => {
    if (connectivityMode !== 'offline' || offlineAi.ready) {
      return;
    }

    setAppConnectivityMode('online').catch(() => {});
    if (isMountedRef.current) {
      setConnectivityMode('online');
    }
  }, [connectivityMode, offlineAi.ready]);

  useEffect(() => {
    if (!copiedMessageId) return;
    const timeout = setTimeout(() => setCopiedMessageId(''), 1800);
    return () => clearTimeout(timeout);
  }, [copiedMessageId]);

  useEffect(() => {
    if (!activeThreadId) {
      return;
    }

    let active = true;
    getNotebookDocumentsForThread(activeThreadId)
      .then((threadDocuments) => {
        if (active && isMountedRef.current) {
          setDocuments(threadDocuments);
        }
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [activeThreadId]);

  const onlineAiEnabled = connectivityMode === 'online';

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
    threadId?: string,
    options: { sources?: string[]; answerBadge?: string; answerDetail?: string } = {},
    requestId?: number
  ) => {
    const targetThreadId = threadId ?? (await ensureActiveNotebookThreadId());
    const message = createStoredMessage(role, text, options);
    const updated = await appendStoredMessage('notebook', targetThreadId, message);
    if (isMountedRef.current) {
      // Only update state if this request is still active (guard against race conditions)
      const currentRequestId = requestId ?? activeRequestIdRef.current;
      if (currentRequestId === activeRequestIdRef.current) {
        setThreads(updated);
      }
    }
  };

  const appendMessageSafely = async (
    role: StoredChatMessage['role'],
    text: string,
    threadId?: string,
    options: { sources?: string[]; answerBadge?: string; answerDetail?: string } = {},
    requestId?: number
  ) => {
    let lastError: unknown = null;

    for (let attempt = 0; attempt <= MESSAGE_APPEND_RETRIES; attempt += 1) {
      try {
        await appendMessage(role, text, threadId, options, requestId);
        return true;
      } catch (error) {
        lastError = error;
      }
    }

    console.error('[chat] Failed to append message', lastError);
    return false;
  };

  const createPendingUserMessage = (text: string): StoredChatMessage => ({
    id: `pending-${Date.now()}`,
    role: 'user',
    text,
    createdAt: new Date().toISOString(),
  });

  const handleNewChat = async () => {
    const thread = await createChatThread('notebook');
    const updated = await getChatThreads('notebook');
    if (isMountedRef.current) {
      setThreads(updated);
      setActiveThreadId(thread.id);
      setInput('');
    }
  };

  const pickDocuments = async () => {
    if (busy) return;

    setUploadingDocuments(true);
    setAiStage('uploading');
    try {
      const threadId = await ensureActiveNotebookThreadId();
      const result = await DocumentPicker.getDocumentAsync({
        type: SUPPORTED_TYPES,
        multiple: true,
        copyToCacheDirectory: true,
      });

      if (result.canceled || result.assets.length === 0) {
        return;
      }

      const settled = await Promise.allSettled(
        result.assets.map((asset) =>
          extractNotebookDocumentFromAsset({
            uri: asset.uri,
            name: asset.name,
            mimeType: asset.mimeType,
            size: asset.size,
          })
        )
      );

      const successful: NotebookDocument[] = [];
      const failed: string[] = [];

      settled.forEach((item, index) => {
        const assetName = result.assets[index]?.name || `File ${index + 1}`;

        if (item.status === 'fulfilled') {
          successful.push(item.value);
        } else {
          failed.push(describeNotebookUploadError(assetName, item.reason));
        }
      });

      if (successful.length > 0) {
        const updatedDocuments = threadId
          ? await addNotebookDocumentsForThread(threadId, successful)
          : await addNotebookDocuments(successful);
        if (isMountedRef.current) {
          setDocuments(updatedDocuments);
        }
        scrollOnNextContentRef.current = true;
        await appendMessage(
          'ai',
          `Added ${successful.length} file${successful.length === 1 ? '' : 's'} to your notebook.\n\n${buildUploadSummary(successful)}`,
          threadId
        );
      }

      if (failed.length > 0) {
        scrollOnNextContentRef.current = true;
        await appendMessage(
          'system',
          `Some Notebook uploads could not be added:\n\n${failed.slice(0, 3).join('\n')}${failed.length > 3 ? '\nMore files failed too.' : ''}`,
          threadId
        );
      }
    } catch {
      scrollOnNextContentRef.current = true;
      await appendMessageSafely('system', 'The upload did not complete. Please try again.');
    } finally {
      if (isMountedRef.current) {
        setUploadingDocuments(false);
        setAiStage('idle');
      }
    }
  };

  const handleDeleteMessage = (messageId: string) => {
    if (!activeThreadId) return;
    showDialog({
      title: 'Delete message?',
      message: 'This removes the selected notebook message only.',
      actions: [
        { label: 'Cancel' },
        {
          label: 'Delete',
          variant: 'danger',
          onPress: async () => {
            const updated = await deleteStoredMessage('notebook', activeThreadId, messageId);
            if (isMountedRef.current) {
              setThreads(updated);
            }
          },
        },
      ],
    });
  };

  const runNotebookQuestion = async (
    question: string,
    options: {
      appendUserMessage?: boolean;
      priorMessages?: StoredChatMessage[];
      threadId?: string;
    } = {}
  ) => {
    const trimmedQuestion = normalizeUserInput(question.trim());
    const appendUserMessage = options.appendUserMessage ?? true;
    const priorMessages = options.priorMessages ?? messages;

    if (!trimmedQuestion || answeringQuestion) return;
    if (uploadingDocuments) {
      showDialog({
        title: 'Still adding your files',
        message: 'Your file upload is still being processed. Give it a moment, then send your question once the files finish loading.',
      });
      return;
    }

    const threadId = options.threadId ?? (await ensureActiveNotebookThreadId());
    if (inFlightThreadIdRef.current === threadId) {
      return;
    }

    const requestId = Date.now();
    activeRequestIdRef.current = requestId;
    inFlightThreadIdRef.current = threadId;
    scrollOnNextContentRef.current = true;
    if (isMountedRef.current) {
      setAnsweringQuestion(true);
      setAiStage('preparing');
    }
    try {
      if (appendUserMessage) {
        const userMessageSaved = await appendMessageSafely('user', trimmedQuestion, threadId);
        if (!userMessageSaved) {
          if (isMountedRef.current) {
            setInput(trimmedQuestion);
          }
          showDialog({
            title: 'Message not sent yet',
            message: 'Your question could not be saved cleanly. Please try sending it again.',
          });
          return;
        }
      }

      const memoryMessages = appendUserMessage ? [...priorMessages, createPendingUserMessage(trimmedQuestion)] : priorMessages;

      await rememberUserMessage(trimmedQuestion).catch((error) => {
        console.error('[chat] Failed to remember user message', error);
      });

      const safeReply = createWarmFallbackResult({
        connectivityMode,
        offlineReady: offlineAi.ready,
        downloading: offlineAi.downloading,
        startupPreparing,
        offlineDetail: offlineAi.detail || offlineAi.downloadNotice,
        reason: startupPreparing
          ? 'startup_preparing'
          : offlineAi.downloading
            ? 'offline_downloading'
            : connectivityMode === 'offline' && !offlineAi.ready
              ? 'offline_unavailable'
              : 'provider_unavailable',
      });

      const memoryAnswer = await answerFromChatMemory(trimmedQuestion, memoryMessages).catch((error) => {
        console.error('[chat] Memory answer failed', error);
        return null;
      });
      if (memoryAnswer) {
        safeReply.text = memoryAnswer.text;
        safeReply.answerDetail = memoryAnswer.detail;
        safeReply.pathUsed = 'memory';
        safeReply.success = true;
      } else {
        if (isMountedRef.current) {
          setAiStage('thinking');
        }

        const packContext = await searchSubjectPackContext(trimmedQuestion).catch((error) => {
          console.error('[chat] Subject pack search failed', error);
          return { hasContent: false, matches: [], contextText: '', primarySubject: '', primaryTopic: '' };
        });
        const studyMemoryContext = await buildMemoryContextText().catch(() => '');
        const chatMemoryContext = await buildChatMemoryContextText(memoryMessages).catch(() => '');
        const memoryContext = [studyMemoryContext, chatMemoryContext].filter(Boolean).join('\n');
        const recentConversationContext = buildOfflineRecentConversationContext(priorMessages, trimmedQuestion);
        let onlineFallbackDetail = '';
        let notebookFallbackDetail = '';

        if (notebookReady && usableNotebookReady) {
          const notebookAnswer = await answerNotebookQuestion(trimmedQuestion, priorMessages, threadId).catch((error) => {
            console.error('[chat] Notebook search failed', error);
            return null;
          });

          if (notebookAnswer && notebookAnswer.status !== 'blocked') {
            if (connectivityMode === 'online') {
              const onlineStatus = await getOnlineAiStatus().catch(() => null);
              if (onlineStatus?.ready) {
                const evidence = notebookAnswer.matches
                  .slice(0, 4)
                  .map((match, index) => `Source ${index + 1}: ${match.documentName}\n${match.chunk}`)
                  .join('\n\n');

                const boostedAnswer = await withTimeout(
                  requestBestOnlineAi(
                    [
                      {
                        role: 'system',
                        content:
                          'You are PocketScholar notebook AI. Answer only from the uploaded document evidence provided to you. If the evidence is thin, say so clearly instead of guessing.',
                      },
                      {
                        role: 'user',
                        content: `Question: ${trimmedQuestion}\n\nUse only this uploaded-document evidence:\n\n${evidence || notebookAnswer.answer}`,
                      },
                    ],
                    900
                  ),
                  AI_REQUEST_TIMEOUT_MS,
                  'The cloud notebook answer took too long.'
                ).catch((error) => {
                  console.error('[chat] Cloud notebook answer failed', error);
                  return null;
                });

                if (boostedAnswer?.ok) {
                  safeReply.text = boostedAnswer.text;
                  safeReply.sources = notebookAnswer.sources;
                  safeReply.answerBadge = getOnlineProviderLabel(boostedAnswer.provider);
                  safeReply.answerDetail = getOnlineAnswerDetail(boostedAnswer);
                  safeReply.pathUsed = 'notebook_grounded';
                  safeReply.success = !notebookAnswer.limited;
                } else if (boostedAnswer && !boostedAnswer.ok) {
                  onlineFallbackDetail = getOnlineFallbackDetail(boostedAnswer);
                }
              }
            }

            if (!safeReply.success && connectivityMode === 'offline' && offlineAi.downloading) {
              safeReply.text = offlineAi.downloadNotice;
              safeReply.sources = notebookAnswer.sources;
              safeReply.answerBadge = 'Offline AI preparing';
              safeReply.answerDetail = 'Private mode is still setting up on this device.';
              safeReply.pathUsed = 'fallback';
            }

            if (!safeReply.success && (connectivityMode === 'offline' || !onlineAiEnabled)) {
              const notebookContext = await searchNotebookContext(trimmedQuestion, priorMessages, 6, threadId).catch((error) => {
                console.error('[chat] Notebook context lookup failed', error);
                return { hasContent: false, matches: [], contextText: '', primaryDocument: '' };
              });

              if (notebookContext.hasContent) {
                const localAnswer = await withTimeout(
                  answerWithLocalMiniEngine({
                    question: trimmedQuestion,
                    topic: notebookContext.primaryDocument || 'your notes',
                    context: notebookContext.contextText,
                    memoryContext,
                    contextLabel: 'Uploaded notebook notes',
                  }),
                  AI_REQUEST_TIMEOUT_MS,
                  'The offline notebook answer took too long.'
                ).catch((error) => {
                  console.error('[chat] Offline notebook answer failed', error);
                  return null;
                });

                if (localAnswer) {
                  safeReply.text = localAnswer.text;
                  safeReply.sources = notebookAnswer.sources;
                  safeReply.answerBadge = onlineFallbackDetail ? 'Private mode backup' : 'Private mode';
                  safeReply.answerDetail = combineAnswerDetails(localAnswer.detail, onlineFallbackDetail);
                  safeReply.pathUsed = 'offline';
                  safeReply.success = true;
                }
              }
            }

            if (!safeReply.success) {
              if (notebookAnswer.matches.length === 0) {
                notebookFallbackDetail = 'Your uploaded files did not have enough readable notebook text for this question, so I continued the conversation normally.';
              } else {
                safeReply.text = notebookAnswer.answer;
                safeReply.sources = notebookAnswer.sources;
                safeReply.answerBadge = onlineFallbackDetail ? 'Notebook backup' : 'Notebook grounded';
                safeReply.answerDetail = onlineFallbackDetail;
                safeReply.pathUsed = 'notebook_grounded';
                safeReply.success = !notebookAnswer.limited;
              }
            }
          }
        } else if (notebookReady) {
          notebookFallbackDetail = 'The uploaded file is saved, but I could not read enough clean text from it, so I continued the conversation without using that file.';
        }

        if (!safeReply.success && packContext.hasContent) {
          const packEvidence = packContext.contextText;
          if (connectivityMode === 'online') {
            const onlineStatus = await getOnlineAiStatus().catch(() => null);
            if (onlineStatus?.ready) {
              const onlineAnswer = await withTimeout(
                requestBestOnlineAi(
                  [
                    {
                      role: 'system',
                      content:
                        'You are PocketScholar. Answer clearly and briefly using the provided downloaded pack evidence. If the evidence is limited, say so instead of guessing.',
                    },
                    {
                      role: 'user',
                      content: `Question: ${trimmedQuestion}\n\nUse only this downloaded pack evidence:\n\n${packEvidence}`,
                    },
                  ],
                  900
                ),
                AI_REQUEST_TIMEOUT_MS,
                'The cloud pack answer took too long.'
              ).catch((error) => {
                console.error('[chat] Cloud pack answer failed', error);
                return null;
              });

              if (onlineAnswer?.ok) {
                safeReply.text = onlineAnswer.text.trim();
                safeReply.sources = buildPackSourceLabels(packContext.matches);
                safeReply.answerBadge = getOnlineProviderLabel(onlineAnswer.provider);
                safeReply.answerDetail = combineAnswerDetails(getOnlineAnswerDetail(onlineAnswer), notebookFallbackDetail);
                safeReply.pathUsed = 'online';
                safeReply.success = true;
              } else if (onlineAnswer && !onlineAnswer.ok) {
                onlineFallbackDetail = getOnlineFallbackDetail(onlineAnswer);
              }
            }
          }

          if (!safeReply.success) {
            if (connectivityMode === 'offline' && offlineAi.downloading) {
              safeReply.text = offlineAi.downloadNotice;
              safeReply.sources = buildPackSourceLabels(packContext.matches);
              safeReply.answerBadge = 'Offline AI preparing';
              safeReply.answerDetail = 'Private mode is still setting up on this device.';
              safeReply.pathUsed = 'fallback';
            } else {
              const packAnswer = await withTimeout(
                answerWithLocalMiniEngine({
                  question: trimmedQuestion,
                  topic: packContext.primaryTopic || 'downloaded packs',
                  context: packEvidence,
                  memoryContext,
                  contextLabel: 'Downloaded Library pack content',
                }),
                AI_REQUEST_TIMEOUT_MS,
                'The offline pack answer took too long.'
              ).catch((error) => {
                console.error('[chat] Offline pack answer failed', error);
                return null;
              });

              if (packAnswer) {
                safeReply.text = packAnswer.text;
                safeReply.sources = buildPackSourceLabels(packContext.matches);
                safeReply.answerBadge = onlineFallbackDetail ? 'Private mode backup' : 'Private mode';
                safeReply.answerDetail = combineAnswerDetails(packAnswer.detail, onlineFallbackDetail, notebookFallbackDetail);
                safeReply.pathUsed = 'offline';
                safeReply.success = true;
              }
            }
          }
        }

        if (!safeReply.success && connectivityMode === 'online') {
          const onlineAnswer = await withTimeout(
            requestBestOnlineAi(buildOnlineChatMessages(priorMessages, trimmedQuestion), 700),
            AI_REQUEST_TIMEOUT_MS,
            'The cloud chat answer took too long.'
          ).catch((error) => {
            console.error('[chat] Cloud chat answer failed', error);
            return null;
          });

          if (onlineAnswer?.ok) {
            safeReply.text = onlineAnswer.text.trim();
            safeReply.answerBadge = getOnlineProviderLabel(onlineAnswer.provider);
            safeReply.answerDetail = combineAnswerDetails(getOnlineAnswerDetail(onlineAnswer), notebookFallbackDetail);
            safeReply.pathUsed = 'online';
            safeReply.success = true;
          } else if (onlineAnswer && !onlineAnswer.ok) {
            onlineFallbackDetail = getOnlineFallbackDetail(onlineAnswer);
          }

          if (!safeReply.success && offlineAi.ready) {
            const offlineAnswer = await withTimeout(
              chatWithLocalMiniEngine({
                question: trimmedQuestion,
                memoryContext,
                recentContext: recentConversationContext,
              }),
              AI_REQUEST_TIMEOUT_MS,
              'The offline chat answer took too long.'
            ).catch((error) => {
              console.error('[chat] Offline chat backup failed', error);
              return null;
            });

            if (offlineAnswer) {
              safeReply.text = offlineAnswer.text;
              safeReply.answerBadge = 'Private mode backup';
              safeReply.answerDetail = combineAnswerDetails(offlineAnswer.detail, onlineFallbackDetail, notebookFallbackDetail);
              safeReply.pathUsed = 'offline';
              safeReply.success = true;
            }
          }
        }

        if (!safeReply.success && offlineAi.ready) {
          const offlineAnswer = await withTimeout(
            chatWithLocalMiniEngine({
              question: trimmedQuestion,
              memoryContext,
              recentContext: recentConversationContext,
            }),
            AI_REQUEST_TIMEOUT_MS,
            'The offline chat answer took too long.'
          ).catch((error) => {
            console.error('[chat] Offline chat answer failed', error);
            return null;
          });

          if (offlineAnswer) {
            safeReply.text = offlineAnswer.text;
            safeReply.answerBadge = 'Private mode';
            safeReply.answerDetail = combineAnswerDetails(offlineAnswer.detail, notebookFallbackDetail);
            safeReply.pathUsed = 'offline';
            safeReply.success = true;
          }
        }

        if (!safeReply.success) {
          const fallbackReply = createWarmFallbackResult({
            connectivityMode,
            offlineReady: offlineAi.ready,
            downloading: offlineAi.downloading,
            startupPreparing,
            offlineDetail: offlineAi.detail || offlineAi.downloadNotice,
            reason:
              startupPreparing
                ? 'startup_preparing'
                : offlineAi.downloading
                  ? 'offline_downloading'
                  : connectivityMode === 'offline' && !offlineAi.ready
                    ? 'offline_unavailable'
                    : 'provider_unavailable',
            errorDetail: combineAnswerDetails(
              onlineFallbackDetail || 'A full AI reply was not available this time.',
              notebookFallbackDetail
            ),
          });
          safeReply.text = fallbackReply.text;
          safeReply.answerBadge = fallbackReply.answerBadge;
          safeReply.answerDetail = fallbackReply.answerDetail;
          safeReply.pathUsed = 'fallback';
        }
      }

      if (!isRequestStillActive(requestId)) {
        return;
      }

      const appended = await appendMessageSafely('ai', safeReply.text, threadId, {
        sources: safeReply.sources,
        answerBadge: safeReply.answerBadge,
        answerDetail: safeReply.answerDetail,
      }, requestId);

      if (!appended) {
        showDialog({
          title: 'Reply not saved',
          message: 'The reply was prepared, but the chat could not save it cleanly. Please send the message again.',
        });
      }

      const studyActivityMeta = getStudyActivityMeta(safeReply.pathUsed);
      await recordStudyActivity({
        topic: trimmedQuestion,
        subject: studyActivityMeta.subject,
        mode: studyActivityMeta.mode,
        success: safeReply.success,
      }).catch((error) => {
        console.error('[chat] Failed to record study activity', error);
      });
    } catch (error) {
      console.error('[chat] Notebook question failed', error);
      if (!isRequestStillActive(requestId)) {
        return;
      }
      const fallbackReply = createWarmFallbackResult({
        connectivityMode,
        offlineReady: offlineAi.ready,
        downloading: offlineAi.downloading,
        startupPreparing,
        offlineDetail: offlineAi.detail || offlineAi.downloadNotice,
        reason: 'unexpected',
        errorDetail: getSafeErrorMessage(error),
      });
      await appendMessageSafely(
        'ai',
        fallbackReply.text,
        threadId,
        {
          answerBadge: fallbackReply.answerBadge,
          answerDetail: fallbackReply.answerDetail,
        },
        requestId
      );
    } finally {
      const queuedQuestion = activeRequestIdRef.current === requestId ? queuedQuestionRef.current : null;
      if (activeRequestIdRef.current === requestId) {
        queuedQuestionRef.current = null;
      }
      if (activeRequestIdRef.current === requestId) {
        inFlightThreadIdRef.current = null;
      }
      if (isMountedRef.current) {
        setAnsweringQuestion(false);
        setAiStage('idle');
        if (queuedQuestion) {
          setStartupNotice('Sending your queued message now...');
        } else if (startupNotice === 'Sending your queued message now...') {
          setStartupNotice('');
        }
      }
      if (queuedQuestion) {
        runNotebookQuestion(queuedQuestion.question, {
          threadId: queuedQuestion.threadId,
        }).finally(() => {
          if (isMountedRef.current) {
            setStartupNotice('');
          }
        });
      }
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

    await runNotebookQuestion(retry.message.text, {
      appendUserMessage: false,
      priorMessages: retry.priorMessages,
      threadId: activeThreadId || undefined,
    });
  };

  const handleSelectThread = async (threadId: string) => {
    const thread = await getChatThread('notebook', threadId);
    if (!thread) return;
    if (isMountedRef.current) {
      setActiveThreadId(thread.id);
    }
  };

  useEffect(() => {
    let active = true;

    if (!params.nonce) {
      return () => {
        active = false;
      };
    }

    if (params.threadAction === 'new') {
      handleNewChat().catch(() => {});
      return () => {
        active = false;
      };
    }

    if (params.threadAction === 'clear') {
      ensureFreshChatThread('notebook').then((chatState) => {
        if (!active || !isMountedRef.current) {
          return;
        }
        setThreads(chatState.threads);
        setActiveThreadId(chatState.activeThread.id);
        setInput('');
      });
      return () => {
        active = false;
      };
    }

    if (params.threadId) {
      handleSelectThread(params.threadId)
        .then(async () => {
          if (!params.threadId || !isMountedRef.current) return;
          const threadDocuments = await getNotebookDocumentsForThread(params.threadId);
          if (isMountedRef.current) {
            setDocuments(threadDocuments);
          }
        })
        .catch(() => {});
    }

    return () => {
      active = false;
    };
  }, [params.nonce, params.threadAction, params.threadId]);

  const handleSend = async () => {
    const question = input.trim();
    if (!question) return;
    if (answeringQuestion) {
      queuedQuestionRef.current = {
        question,
        threadId: activeThreadId || undefined,
      };
      setInput('');
      setStartupNotice('One more message is queued and will send next.');
      return;
    }
    if (uploadingDocuments) {
      showDialog({
        title: 'Still adding your files',
        message: 'Your files are still being processed. Send your question once the upload finishes.',
      });
      return;
    }
    setInput('');
    await runNotebookQuestion(question);
  };

  const handleModeSwitch = async (mode: AppConnectivityMode) => {
    let checkedOfflineReadiness:
      | Awaited<ReturnType<typeof ensureOnDeviceMiniModelReady>>
      | null = null;

    if (startupPreparing) {
      showDialog({
        title: 'Getting chat ready',
        message: 'The app is still preparing your chat. Give it one moment, then try switching modes again.',
      });
      return;
    }

    if (mode === 'offline') {
      checkedOfflineReadiness = await ensureOnDeviceMiniModelReady({ forceHealthCheck: true, repairIfNeeded: true });
      if (!checkedOfflineReadiness.runtimeReady) {
        await setAppConnectivityMode('online');
        if (isMountedRef.current) {
          setConnectivityMode('online');
        }
      }
    }

    if (mode === 'offline' && !(checkedOfflineReadiness?.runtimeReady ?? offlineAi.ready)) {
      const androidOfflineTemporarilyDisabled = isAndroidOfflineRuntimeEmergencyDisabled();
      showDialog({
        title: offlineAi.downloading
          ? 'Offline AI still downloading'
          : androidOfflineTemporarilyDisabled
            ? 'Offline AI unavailable'
            : 'Offline AI not ready',
        message: offlineAi.downloading
          ? offlineAi.downloadNotice
          : checkedOfflineReadiness?.detail ||
            offlineAi.detail ||
            'Download and verify Offline AI first, then switch this chat to offline mode.',
      });
      return;
    }

    await setAppConnectivityMode(mode);
    if (isMountedRef.current) {
      setConnectivityMode(mode);
    }
  };

  const handleClearThreadFiles = () => {
    if (!activeThreadId || documents.length === 0) {
      return;
    }

    showDialog({
      title: 'Clear files for this chat?',
      message: 'This removes notebook files from only the current chat. Other chats keep their own files.',
      actions: [
        { label: 'Cancel' },
        {
          label: 'Clear Files',
          variant: 'danger',
          onPress: async () => {
            await clearNotebookDocumentsForThread(activeThreadId);
            if (isMountedRef.current) {
              setDocuments([]);
            }
          },
        },
      ],
    });
  };

  return (
    <SafeAreaView style={styles.container} edges={['bottom']}>
      <StatusBar barStyle="light-content" backgroundColor="#0d0d1a" />
      <KeyboardAvoidingView
        style={styles.keyboardArea}
        behavior="padding"
        keyboardVerticalOffset={KEYBOARD_OFFSET}
      >
        <View style={styles.topBar}>
          <Text style={styles.topBarTitle}>Chat</Text>
          <View style={styles.topBarRight}>
            <View style={styles.modeToggleRow}>
              <TouchableOpacity
                style={[styles.modeToggleBtn, connectivityMode === 'online' && styles.modeToggleBtnActive]}
                onPress={() => handleModeSwitch('online')}
                disabled={busy}
              >
                <View style={[styles.modeToggleDot, { backgroundColor: '#22c55e' }]} />
                <Text style={styles.modeToggleText}>Online</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modeToggleBtn, connectivityMode === 'offline' && styles.modeToggleBtnActive]}
                onPress={() => handleModeSwitch('offline')}
                disabled={busy}
              >
                <View style={[styles.modeToggleDot, { backgroundColor: '#ef4444' }]} />
                <Text style={styles.modeToggleText}>Offline</Text>
              </TouchableOpacity>
            </View>
            <TouchableOpacity style={[styles.slimBtn, busy && styles.slimBtnDisabled]} onPress={pickDocuments} disabled={busy}>
              <Text style={styles.slimBtnText}>{uploadingDocuments ? 'Uploading\u2026' : 'Upload'}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.slimBtn, (busy || documents.length === 0) && styles.slimBtnDisabled]} onPress={handleClearThreadFiles} disabled={busy || documents.length === 0}>
              <Text style={styles.slimBtnText}>Clear</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.slimBtn, busy && styles.slimBtnDisabled]} onPress={handleNewChat} disabled={busy}>
              <Text style={styles.slimBtnText}>New</Text>
            </TouchableOpacity>
          </View>
        </View>

        {(startupPreparing || startupNotice || offlineAi.downloading || offlineAi.canDownload || offlineAi.detail) ? (
          <View style={styles.helperBar}>
            <Text style={styles.helperText}>
              {buildStartupHelperMessage({
                startupPreparing,
                startupNotice,
                offlineDetail:
                  offlineAi.downloading
                    ? offlineAi.downloadNotice
                    : offlineAi.detail || 'Offline study files are available to download for private use.',
                offlineDownloading: offlineAi.downloading,
              })}
            </Text>
            {offlineAi.canDownload && !startupPreparing ? (
              <TouchableOpacity style={[styles.downloadChip, busy && styles.topActionBtnDisabledNotebook]} onPress={handleDownloadOfflineAi} disabled={busy}>
                <Text style={styles.downloadChipTextNotebook}>Download offline files</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        ) : null}

        <ScrollView
          ref={scrollRef}
          style={styles.chat}
          contentContainerStyle={{ padding: 16, paddingBottom: 156 + Math.max(insets.bottom, 12), flexGrow: 1 }}
          onContentSizeChange={maybeScrollToLatest}
          onScroll={handleChatScroll}
          scrollEventThrottle={16}
          keyboardShouldPersistTaps="handled"
        >
          {messages.length === 0 ? (
            <View style={styles.emptyState}>
              <Text style={styles.emptyIcon}>CHAT</Text>
              <Text style={styles.emptyTitle}>Start a conversation</Text>
              <Text style={styles.emptyText}>
                Ask a question right away, or add PDFs, notes, and study packs when you want grounded answers from your own material.
              </Text>
            </View>
          ) : null}

          {documents.length > 0 && messages.length === 0 ? (
            <View style={styles.documentSummaryCard}>
              <Text style={styles.documentSummaryTitle}>Recent files</Text>
              {documents.slice(0, 3).map((document) => (
                <View key={document.id} style={styles.documentSummaryRow}>
                  <Text style={styles.documentSummaryName}>{document.name}</Text>
                  <Text style={styles.documentSummaryMeta}>{formatQualityBadge(document)}</Text>
                  {document.extractionStatus === 'poor' ? (
                    <Text style={styles.documentSummaryWarning}>This file is saved, but it will be skipped during chat until you upload a cleaner copy.</Text>
                  ) : null}
                  {document.qualityWarnings[0] ? <Text style={styles.documentSummaryWarning}>{document.qualityWarnings[0]}</Text> : null}
                </View>
              ))}
            </View>
          ) : null}

          {offlineAi.downloading ? (
            <View style={styles.noticeCard}>
              <Text style={styles.noticeText}>{offlineAi.downloadNotice}</Text>
            </View>
          ) : null}

          {messages.map((message) => (
            <View
              key={message.id}
              style={[styles.messageRow, message.role === 'user' ? styles.messageRowUser : styles.messageRowOther]}
            >
              {message.role === 'ai' ? (
                <View style={styles.aiBubbleLabel}>
                  <View style={styles.aiBubbleDot} />
                  <Text style={styles.aiBubbleLabelText}>{message.answerBadge || 'Assistant'}</Text>
                </View>
              ) : null}
              <View style={[styles.bubble, message.role === 'user' ? styles.userBubble : message.role === 'system' ? styles.systemBubble : styles.aiBubble]}>
                {message.role === 'system' ? (
                  <View style={styles.messageHeaderRow}>
                    <Text style={styles.messageAuthor}>Notebook note</Text>
                  </View>
                ) : null}
                <Text style={styles.bubbleText}>{message.text}</Text>
                {message.role === 'ai' && message.answerDetail ? (
                  <Text style={styles.answerDetailText}>{message.answerDetail}</Text>
                ) : null}
                {message.role === 'ai' && message.sources && message.sources.length > 0 ? (
                  <View style={styles.sourceRow}>
                    {uniqueStrings(message.sources).map((source) => (
                      <TouchableOpacity key={`${message.id}-${source}`} style={styles.sourceChip} onPress={() => handleOpenNotebookSource(source)}>
                        <Text style={styles.sourceChipText}>{source}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                ) : null}
                <View style={styles.metaRow}>
                  <Text style={styles.timestamp}>{formatTime(message.createdAt)}</Text>
                  <View style={styles.metaActions}>
                    {message.role === 'ai' ? (
                      <>
                        <TouchableOpacity onPress={() => handleRegenerateMessage(message.id)} disabled={busy} style={styles.iconAction}>
                          <Text style={[styles.iconActionText, busy && styles.iconActionDisabled]}>{'\u21ba Retry'}</Text>
                        </TouchableOpacity>
                        <TouchableOpacity onPress={() => handleCopyMessage(message)} disabled={busy} style={styles.iconAction}>
                          <Text style={[styles.iconActionText, busy && styles.iconActionDisabled]}>
                            {copiedMessageId === message.id ? '\u2713 Copied' : '\u2388 Copy'}
                          </Text>
                        </TouchableOpacity>
                      </>
                    ) : null}
                    {message.role === 'user' ? (
                      <TouchableOpacity onPress={() => handleDeleteMessage(message.id)} disabled={busy} style={styles.iconAction}>
                        <Text style={[styles.iconActionText, styles.iconActionDanger, busy && styles.iconActionDisabled]}>{'\u2715 Remove'}</Text>
                      </TouchableOpacity>
                    ) : null}
                  </View>
                </View>
              </View>
            </View>
          ))}

          {busy ? (
            <View style={[styles.messageRow, styles.messageRowOther]}>
              <View style={[styles.bubble, styles.aiBubble, styles.loadingBubble]}>
                <View style={styles.loadingHeaderRow}>
                  <Text style={styles.messageAuthor}>{uploadingDocuments ? 'Files' : 'AI'}</Text>
                  <ActivityIndicator size="small" color="#9fb3d9" />
                </View>
                <Text style={styles.loadingText}>
                  {uploadingDocuments ? 'Loading your files...' : aiStage === 'preparing' ? 'AI is preparing...' : 'AI is thinking...'}
                </Text>
                <Text style={styles.loadingSubtext}>
                  {uploadingDocuments
                    ? 'Preparing your notes so the next answer can use them.'
                    : aiStage === 'preparing'
                      ? 'Checking your chat, notes, packs, and AI routes before replying.'
                      : 'Checking your saved notes and study material before replying.'}
                </Text>
              </View>
            </View>
          ) : null}
        </ScrollView>

        <View style={[styles.inputBar, { paddingBottom: Math.max(insets.bottom, 12) }]}>
          <TouchableOpacity style={[styles.plusBtn, busy && styles.topActionBtnDisabledNotebook]} onPress={pickDocuments} disabled={busy}>
            <Text style={styles.plusText}>+</Text>
          </TouchableOpacity>
          <View style={styles.inputWrap}>
            <TextInput
              style={styles.input}
              value={input}
              onChangeText={setInput}
              placeholder={notebookReady ? 'Ask a study question...' : 'Ask anything or tap + to add a file...'}
              placeholderTextColor="#a0a0b0"
              autoCorrect
              spellCheck
              autoCapitalize="sentences"
              keyboardAppearance="dark"
              editable={!answeringQuestion}
              returnKeyType="send"
              multiline
              scrollEnabled={false}
              textAlignVertical="top"
              onSubmitEditing={handleSend}
            />
          </View>
          <TouchableOpacity style={[styles.sendBtn, !canSend && styles.sendBtnDisabled]} onPress={handleSend} disabled={!canSend}>
            <Text style={styles.sendText}>{answeringQuestion ? 'Wait' : 'Send'}</Text>
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>

      {dialogNode}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0d0d1a' },
  keyboardArea: { flex: 1 },
  topBar: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    backgroundColor: '#16213e', paddingHorizontal: 16, paddingVertical: 12,
    borderBottomWidth: 1, borderBottomColor: '#1e1e3a',
  },
  topBarTitle: { color: '#ffffff', fontSize: 18, fontWeight: '800' },
  topBarRight: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end', flex: 1, marginLeft: 12 },
  modeToggleRow: { flexDirection: 'row', gap: 6 },
  modeToggleBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 5,
    borderRadius: 999, backgroundColor: '#11162a',
    borderWidth: 1, borderColor: '#1e1e3a',
    paddingHorizontal: 10, paddingVertical: 7,
  },
  modeToggleBtnActive: { borderColor: '#e94560', backgroundColor: '#2b1020' },
  modeToggleDot: { width: 7, height: 7, borderRadius: 999 },
  modeToggleText: { color: '#ffffff', fontSize: 11, fontWeight: '700' },
  slimBtn: {
    borderRadius: 999, backgroundColor: '#11162a',
    borderWidth: 1, borderColor: '#1e1e3a',
    paddingHorizontal: 12, paddingVertical: 7,
  },
  slimBtnDisabled: { opacity: 0.4 },
  slimBtnText: { color: '#94a3b8', fontSize: 11, fontWeight: '700' },
  helperBar: { paddingHorizontal: 16, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: '#1e1e3a', backgroundColor: '#11162a' },
  helperText: { color: '#94a3b8', fontSize: 12, lineHeight: 18 },
  downloadChip: { alignSelf: 'flex-start', borderRadius: 999, paddingHorizontal: 12, paddingVertical: 8, backgroundColor: '#052e16', borderWidth: 1, borderColor: '#166534', marginTop: 8 },
  downloadChipTextNotebook: { color: '#22c55e', fontSize: 12, fontWeight: '800' },
  topActionBtnDisabledNotebook: { opacity: 0.4 },
  chat: { flex: 1, backgroundColor: '#0d0d1a' },
  emptyState: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24, paddingBottom: 40 },
  emptyIcon: { fontSize: 16, marginBottom: 16, color: '#6b7280', fontWeight: '800', letterSpacing: 3 },
  emptyTitle: { color: '#ffffff', fontSize: 22, fontWeight: '700', marginBottom: 10, textAlign: 'center' },
  emptyText: { color: '#6b7280', fontSize: 14, textAlign: 'center', lineHeight: 22, maxWidth: 340 },
  noticeCard: { marginBottom: 12, backgroundColor: '#1c1400', borderRadius: 16, borderWidth: 1, borderColor: '#854d0e', padding: 12 },
  noticeText: { color: '#fbbf24', fontSize: 12, lineHeight: 18 },
  documentSummaryCard: { marginBottom: 14, backgroundColor: '#16213e', borderRadius: 20, borderWidth: 1, borderColor: '#2a2a3a', padding: 14 },
  documentSummaryTitle: { color: '#ffffff', fontSize: 13, fontWeight: '800', marginBottom: 10 },
  documentSummaryRow: { paddingVertical: 8, borderTopWidth: 1, borderTopColor: '#1e1e3a' },
  documentSummaryName: { color: '#94a3b8', fontSize: 13, fontWeight: '700' },
  documentSummaryMeta: { color: '#6b7280', fontSize: 11, marginTop: 4 },
  documentSummaryWarning: { color: '#fda4af', fontSize: 11, lineHeight: 16, marginTop: 4 },
  messageRow: { marginBottom: 14 },
  messageRowUser: { alignItems: 'flex-end' },
  messageRowOther: { alignItems: 'flex-start' },
  aiBubbleLabel: { flexDirection: 'row', alignItems: 'center', gap: 5, marginBottom: 5, paddingLeft: 4 },
  aiBubbleDot: { width: 6, height: 6, borderRadius: 999, backgroundColor: '#60a5fa' },
  aiBubbleLabelText: { color: '#94a3b8', fontSize: 10, fontWeight: '700', letterSpacing: 0.5, textTransform: 'uppercase' },
  bubble: { maxWidth: '88%', borderRadius: 22, paddingHorizontal: 15, paddingVertical: 12 },
  userBubble: { backgroundColor: '#e94560', borderBottomRightRadius: 4 },
  aiBubble: { backgroundColor: '#16213e', borderWidth: 1, borderColor: '#2a2a3a', borderBottomLeftRadius: 4 },
  systemBubble: { backgroundColor: '#11162a', borderWidth: 1, borderColor: '#2a2a3a' },
  loadingBubble: { minWidth: 200 },
  loadingHeaderRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  messageHeaderRow: { alignSelf: 'flex-start', marginBottom: 6 },
  messageHeaderRowUser: { alignSelf: 'flex-end', marginBottom: 6 },
  messageAuthor: { color: '#dbeafe', fontSize: 10, fontWeight: '800', letterSpacing: 0.5, textTransform: 'uppercase' },
  userMessageLabel: { color: '#ffe4ea', fontSize: 10, fontWeight: '800', letterSpacing: 0.5, textTransform: 'uppercase' },
  bubbleText: { color: '#ffffff', fontSize: 15, lineHeight: 22 },
  answerDetailText: { color: '#9fb3d9', fontSize: 11, lineHeight: 17, marginTop: 10, backgroundColor: '#101a31', borderWidth: 1, borderColor: '#24365c', paddingHorizontal: 10, paddingVertical: 7, borderRadius: 10 },
  loadingText: { color: '#94a3b8', fontSize: 14, lineHeight: 21, fontWeight: '700' },
  loadingSubtext: { color: '#6b7280', fontSize: 12, lineHeight: 18, marginTop: 6 },
  sourceRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10 },
  sourceChip: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5, backgroundColor: '#11162a', borderWidth: 1, borderColor: '#1e1e3a' },
  sourceChipText: { color: '#94a3b8', fontSize: 11, fontWeight: '700' },
  metaRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 8, gap: 8, flexWrap: 'wrap' },
  metaActions: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  timestamp: { color: '#4b5563', fontSize: 10, fontWeight: '600' },
  iconAction: { paddingVertical: 2 },
  iconActionText: { color: '#60a5fa', fontSize: 11, fontWeight: '700' },
  iconActionDanger: { color: '#fda4af' },
  iconActionDisabled: { color: '#374151' },
  deleteTextDisabled: { color: '#374151' },
  inputBar: {
    flexDirection: 'row', alignItems: 'flex-end',
    backgroundColor: '#16213e', paddingTop: 10,
    paddingHorizontal: 12, borderTopWidth: 1,
    borderTopColor: '#1e1e3a', gap: 8,
  },
  plusBtn: { width: 44, height: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: '#11162a', borderWidth: 1, borderColor: '#1e1e3a' },
  plusText: { color: '#ffffff', fontWeight: '800', fontSize: 22, lineHeight: 22 },
  inputWrap: { flex: 1 },
  input: { minHeight: 48, maxHeight: 110, backgroundColor: '#0d0d1a', color: '#ffffff', borderRadius: 999, paddingHorizontal: 18, paddingTop: 13, paddingBottom: 13, fontSize: 14, lineHeight: 20, borderWidth: 1, borderColor: '#1e1e3a' },
  sendBtn: { backgroundColor: '#e94560', borderRadius: 999, paddingHorizontal: 18, paddingVertical: 14 },
  sendBtnDisabled: { opacity: 0.4 },
  sendText: { color: '#ffffff', fontSize: 14, fontWeight: '700' },
  readyBadge: { borderRadius: 999, backgroundColor: '#052e16', borderWidth: 1, borderColor: '#166534', paddingHorizontal: 10, paddingVertical: 7 },
  readyBadgeText: { color: '#22c55e', fontSize: 11, fontWeight: '800' },
});
