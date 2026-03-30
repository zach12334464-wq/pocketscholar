import * as DocumentPicker from 'expo-document-picker';
import { useFocusEffect } from '@react-navigation/native';
import { router, useLocalSearchParams } from 'expo-router';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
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
import { getAppConnectivityMode, setAppConnectivityMode } from '../lib/appMode';
import {
  addNotebookDocuments,
  answerNotebookQuestion,
  describeNotebookUploadError,
  extractNotebookDocumentFromAsset,
  getNotebookDocuments,
  NotebookDocument,
} from '../lib/notebook';
import { getOnlineAiStatus, requestOnlineAi } from '../lib/ai';
import { useAppDialog } from '../lib/useAppDialog';

const KEYBOARD_OFFSET = Platform.select({ ios: 116, android: 0, default: 0 });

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
  return new Date(value).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function formatDocumentCount(count: number) {
  return `${count} file${count === 1 ? '' : 's'}`;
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

function getNotebookStatusCopy(params: {
  connectivityMode: 'online' | 'offline';
  onlineAiEnabled: boolean;
}) {
  const { connectivityMode, onlineAiEnabled } = params;

  if (onlineAiEnabled && connectivityMode === 'online') {
    return 'Offline grounding stays on, and online AI can strengthen answers when provider access is ready.';
  }

  if (connectivityMode === 'offline') {
    return 'Offline core is on. Notebook answers stay fully local and use only your uploaded files.';
  }

  return 'Online mode is on. Notebook will use local grounding first and only use online AI when the provider is ready.';
}

function formatQualityBadge(document: NotebookDocument) {
  if (document.extractionStatus === 'good') {
    return `${document.textLength} chars extracted`;
  }

  return `${document.extractionStatus.toUpperCase()} extraction • ${document.textLength} chars`;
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
  const [loading, setLoading] = useState(false);
  const [documents, setDocuments] = useState<NotebookDocument[]>([]);
  const [connectivityMode, setConnectivityMode] = useState<'online' | 'offline'>('online');
  const [copiedMessageId, setCopiedMessageId] = useState('');
  const scrollRef = useRef<ScrollView>(null);
  const isNearBottomRef = useRef(true);
  const scrollOnNextContentRef = useRef(true);
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ threadAction?: string; threadId?: string; nonce?: string }>();
  const { showDialog, dialogNode } = useAppDialog();
  const activeThread = threads.find((thread) => thread.id === activeThreadId) ?? null;
  const messages = useMemo(() => activeThread?.messages ?? [], [activeThread]);
  const notebookReady = documents.length > 0;
  const canSend = notebookReady && !loading && Boolean(input.trim());

  const handleOpenNotebookSource = (source: string) => {
    router.push(`/notebook-source?name=${encodeURIComponent(source)}` as never);
  };

  const handleCopyMessage = async (message: StoredChatMessage) => {
    const text = [message.text, ...(message.sources ?? []).map((source) => `Source: ${source}`)].join('\n\n');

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

  const ensureActiveNotebookThreadId = async () => {
    if (activeThreadId) {
      return activeThreadId;
    }

    const chatState = await ensureFreshChatThread('notebook');
    setThreads(chatState.threads);
    setActiveThreadId(chatState.activeThread.id);
    return chatState.activeThread.id;
  };

  useEffect(() => {
    let active = true;

    Promise.all([ensureFreshChatThread('notebook'), getNotebookDocuments()])
      .then(([chatState, storedDocuments]) => {
        if (!active) return;
        setThreads(chatState.threads);
        setActiveThreadId(chatState.activeThread.id);
        setDocuments(storedDocuments);
      })
      .catch(() => {
        if (active) {
          setThreads([]);
        }
      });

    return () => {
      active = false;
    };
  }, []);

  useFocusEffect(
    React.useCallback(() => {
      let active = true;

      Promise.all([getAppConnectivityMode()]).then(([mode]) => {
        if (active) {
          setConnectivityMode(mode);
        }
      });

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

  const onlineAiEnabled = connectivityMode === 'online';
  const notebookStatusText = getNotebookStatusCopy({ connectivityMode, onlineAiEnabled });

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
    options: { sources?: string[] } = {}
  ) => {
    const targetThreadId = threadId ?? (await ensureActiveNotebookThreadId());
    const message = createStoredMessage(role, text, options);
    const updated = await appendStoredMessage('notebook', targetThreadId, message);
    setThreads(updated);
  };

  const handleConnectivityModeChange = async (mode: 'online' | 'offline') => {
    setConnectivityMode(mode);
    await setAppConnectivityMode(mode);
  };

  const handleTurnOnOnlineAi = async () => {
    if (connectivityMode !== 'online') {
      await handleConnectivityModeChange('online');
    }
    showDialog({
      title: 'Online AI is on',
      message: 'Notebook can now use online AI whenever the provider is reachable. Local document grounding stays on.',
    });
  };

  const handleTurnOffOnlineAi = async () => {
    await handleConnectivityModeChange('offline');
    showDialog({
      title: 'Offline core only',
      message: 'Notebook is back to local offline answers only.',
    });
  };

  const handleNewChat = async () => {
    const thread = await createChatThread('notebook');
    const updated = await getChatThreads('notebook');
    setThreads(updated);
    setActiveThreadId(thread.id);
    setInput('');
  };

  const pickDocuments = async () => {
    if (loading) return;

    setLoading(true);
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
        const updatedDocuments = await addNotebookDocuments(successful);
        setDocuments(updatedDocuments);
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
      await appendMessage('system', 'The upload did not complete. Please try again.');
    } finally {
      setLoading(false);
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
            setThreads(updated);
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
    const trimmedQuestion = question.trim();
    const appendUserMessage = options.appendUserMessage ?? true;
    const priorMessages = options.priorMessages ?? messages;

    if (!trimmedQuestion || loading) return;
    if (!notebookReady) {
      showDialog({
        title: 'Upload a Notebook first',
        message: 'Add at least one Notebook file before sending a message here.',
      });
      return;
    }

    const threadId = options.threadId ?? (await ensureActiveNotebookThreadId());
    scrollOnNextContentRef.current = true;
    if (appendUserMessage) {
      await appendMessage('user', trimmedQuestion, threadId);
    }
    setLoading(true);

    try {
      const offlineResult = await answerNotebookQuestion(trimmedQuestion, priorMessages);
      if (offlineResult.status === 'blocked') {
        showDialog({
          title: 'Upload a Notebook first',
          message: 'Add at least one Notebook file before sending a message here.',
        });
        return;
      }

      if (connectivityMode === 'online' && documents.length > 0) {
        const onlineStatus = await getOnlineAiStatus();
        if (onlineStatus.ready) {
          const evidence = offlineResult.matches
            .slice(0, 4)
            .map((match, index) => `Source ${index + 1}: ${match.documentName}\n${match.chunk}`)
            .join('\n\n');

          const boostedAnswer = await requestOnlineAi(
            [
              {
                role: 'system',
                content:
                  'You are PocketScholar notebook AI. Answer only from the uploaded document evidence provided to you. If the evidence is thin, say so clearly instead of guessing.',
              },
              {
                role: 'user',
                content: `Question: ${trimmedQuestion}\n\nUse only this uploaded-document evidence:\n\n${evidence || offlineResult.answer}`,
              },
            ],
            900
          );
          if (boostedAnswer.ok) {
            await appendMessage(
              'ai',
              `${boostedAnswer.text}\n\nAnswer source: online AI grounded in your Notebook files.`,
              threadId,
              { sources: offlineResult.sources }
            );
            return;
          }
          await appendMessage(
            'system',
            `Online AI was unavailable (${boostedAnswer.provider === 'gemini' ? 'Gemini' : 'Groq'} ${boostedAnswer.reason}), so Notebook stayed on local grounded answers.`,
            threadId
          );
        }
      }

      await appendMessage('ai', offlineResult.answer, threadId, { sources: offlineResult.sources });
    } catch {
      await appendMessage('ai', 'I could not search your notebook just now. Please try again.', threadId);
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

    await runNotebookQuestion(retry.message.text, {
      appendUserMessage: false,
      priorMessages: retry.priorMessages,
      threadId: activeThreadId || undefined,
    });
  };

  const handleSelectThread = async (threadId: string) => {
    const thread = await getChatThread('notebook', threadId);
    if (!thread) return;
    setActiveThreadId(thread.id);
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
      ensureFreshChatThread('notebook').then((chatState) => {
        setThreads(chatState.threads);
        setActiveThreadId(chatState.activeThread.id);
        setInput('');
      });
      return;
    }

    if (params.threadId) {
      handleSelectThread(params.threadId);
    }
  }, [params.nonce, params.threadAction, params.threadId]);

  const handleSend = async () => {
    const question = input.trim();
    if (!question || loading) return;
    setInput('');
    await runNotebookQuestion(question);
  };

  return (
    <SafeAreaView style={styles.container} edges={['bottom']}>
      <StatusBar barStyle="light-content" backgroundColor="#0d0d1a" />
      <KeyboardAvoidingView
        style={styles.keyboardArea}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={KEYBOARD_OFFSET}
      >
        <View style={styles.docBar}>
          <View style={styles.docBarCopy}>
            <Text style={styles.docBarTitle}>{onlineAiEnabled ? 'Notebook AI 2.0' : 'Offline Notebook'}</Text>
            <Text style={styles.docBarText} numberOfLines={1}>
              {activeThread?.title || formatDocSummary(documents)}
            </Text>
          </View>

          <TouchableOpacity style={[styles.topActionBtn, loading && styles.topActionBtnDisabled]} onPress={handleNewChat} disabled={loading}>
            <Text style={styles.topActionBtnText}>New Chat</Text>
          </TouchableOpacity>
          <Text style={styles.docBarBadge}>{onlineAiEnabled ? 'ONLINE READY' : 'OFFLINE ONLY'}</Text>
        </View>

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
              <Text style={styles.emptyIcon}>NOTEBOOK</Text>
              <Text style={styles.emptyTitle}>Upload To Start Your Notebook</Text>
              <Text style={styles.emptyText}>
                Upload Notebook files, notes, PDFs, or text documents first. Notebook AI will answer from that content, show extraction quality, and keep track of the recent conversation.
              </Text>
            </View>
          ) : null}

          {documents.length > 0 ? (
            <View style={styles.documentSummaryCard}>
              <Text style={styles.documentSummaryTitle}>Notebook Files</Text>
              {documents.slice(0, 3).map((document) => (
                <View key={document.id} style={styles.documentSummaryRow}>
                  <Text style={styles.documentSummaryName}>{document.name}</Text>
                  <Text style={styles.documentSummaryMeta}>{formatQualityBadge(document)}</Text>
                  {document.qualityWarnings[0] ? <Text style={styles.documentSummaryWarning}>{document.qualityWarnings[0]}</Text> : null}
                </View>
              ))}
            </View>
          ) : null}

          {messages.map((message) => (
            <View
              key={message.id}
              style={[styles.bubble, message.role === 'user' ? styles.userBubble : message.role === 'system' ? styles.systemBubble : styles.aiBubble]}
            >
              {message.role === 'ai' ? <Text style={styles.aiLabel}>NOTEBOOK AI</Text> : null}
              <Text style={styles.bubbleText}>{message.text}</Text>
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
              <Text style={styles.aiLabel}>{onlineAiEnabled ? 'NOTEBOOK AI THINKING' : 'OFFLINE CORE THINKING'}</Text>
              <Text style={styles.loadingText}>Searching your notebook and preparing a grounded reply...</Text>
            </View>
          ) : null}
        </ScrollView>

        <View style={styles.modeBar}>
          <View style={styles.modeCopy}>
            <Text style={styles.modeTitle}>Notebook Engine</Text>
            <Text style={styles.modeText}>{notebookStatusText}</Text>
          </View>
          {onlineAiEnabled ? (
            <TouchableOpacity style={[styles.modeBtn, styles.modeBtnSecondary, loading && styles.modeBtnDisabled]} onPress={handleTurnOffOnlineAi} disabled={loading}>
              <Text style={styles.modeBtnText}>Use Offline Only</Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity style={[styles.modeBtn, loading && styles.modeBtnDisabled]} onPress={handleTurnOnOnlineAi} disabled={loading}>
              <Text style={styles.modeBtnText}>Turn On Online AI</Text>
            </TouchableOpacity>
          )}
        </View>

        <View style={styles.helperBar}>
          <Text style={styles.helperText}>
            {loading
              ? 'Working on your notebook request...'
              : notebookReady
                ? `${formatDocumentCount(documents.length)} ready for grounded answers.${documents.some((document) => document.extractionStatus !== 'good') ? ' Some files have limited extraction quality.' : ''}`
                : 'Upload notes, PDFs, images, or text files to begin.'}
          </Text>
        </View>

        <View style={[styles.inputBar, { paddingBottom: Math.max(insets.bottom, 12) }]}>
          <TouchableOpacity style={styles.plusBtn} onPress={pickDocuments} disabled={loading}>
            <Text style={styles.plusText}>+</Text>
          </TouchableOpacity>
          <View style={styles.inputWrap}>
            <TextInput
              style={styles.input}
              value={input}
              onChangeText={setInput}
              placeholder={notebookReady ? 'Ask about your Notebook files...' : 'Upload a Notebook file to start chatting...'}
              placeholderTextColor="#a0a0b0"
              autoCorrect
              spellCheck
              autoCapitalize="sentences"
              keyboardAppearance="dark"
              editable={!loading && notebookReady}
              returnKeyType="send"
              multiline
              onSubmitEditing={handleSend}
            />
          </View>
          <TouchableOpacity style={[styles.sendBtn, !canSend && styles.sendBtnDisabled]} onPress={handleSend} disabled={!canSend}>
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
  keyboardArea: { flex: 1 },
  docBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#0d0d1a',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#1e1e3a',
    gap: 10,
  },
  docBarCopy: { flex: 1 },
  docBarTitle: { color: '#ffffff', fontSize: 15, fontWeight: '700' },
  docBarText: { color: '#a0a0b0', fontSize: 12, marginTop: 3 },
  docBarBadge: { color: '#fda4af', fontSize: 11, fontWeight: '700' },
  topActionBtn: { borderRadius: 12, backgroundColor: '#16213e', borderWidth: 1, borderColor: '#223156', paddingHorizontal: 12, paddingVertical: 10 },
  topActionBtnDisabled: { opacity: 0.45 },
  topActionBtnText: { color: '#ffffff', fontSize: 12, fontWeight: '700' },
  chat: { flex: 1 },
  emptyState: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24, paddingBottom: 40 },
  emptyIcon: { fontSize: 22, marginBottom: 16, color: '#e94560', fontWeight: '800', letterSpacing: 2 },
  emptyTitle: { color: '#ffffff', fontSize: 22, fontWeight: '700', marginBottom: 10, textAlign: 'center' },
  emptyText: { color: '#a0a0b0', fontSize: 14, textAlign: 'center', lineHeight: 22, maxWidth: 330 },
  documentSummaryCard: { marginBottom: 14, backgroundColor: '#11162a', borderRadius: 18, borderWidth: 1, borderColor: '#1e1e3a', padding: 14 },
  documentSummaryTitle: { color: '#ffffff', fontSize: 13, fontWeight: '800', marginBottom: 10, letterSpacing: 0.6 },
  documentSummaryRow: { paddingVertical: 8, borderTopWidth: 1, borderTopColor: '#1b2444' },
  documentSummaryName: { color: '#e5ecff', fontSize: 13, fontWeight: '700' },
  documentSummaryMeta: { color: '#94a3b8', fontSize: 11, marginTop: 4 },
  documentSummaryWarning: { color: '#fda4af', fontSize: 11, lineHeight: 16, marginTop: 4 },
  bubble: { maxWidth: '88%', borderRadius: 18, padding: 14, marginBottom: 12 },
  userBubble: { backgroundColor: '#533483', alignSelf: 'flex-end', borderBottomRightRadius: 6 },
  aiBubble: { backgroundColor: '#16213e', alignSelf: 'flex-start', borderWidth: 1, borderColor: '#1e1e3a', borderBottomLeftRadius: 6 },
  systemBubble: { backgroundColor: '#1e1e3a', alignSelf: 'center', borderRadius: 12 },
  loadingBubble: { opacity: 0.95 },
  aiLabel: { color: '#e94560', fontSize: 10, fontWeight: '800', letterSpacing: 1, marginBottom: 6 },
  bubbleText: { color: '#ffffff', fontSize: 14, lineHeight: 20 },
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
  modeBar: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 14, paddingVertical: 10, backgroundColor: '#0f1426', borderTopWidth: 1, borderTopColor: '#1e1e3a' },
  modeCopy: { flex: 1 },
  modeTitle: { color: '#ffffff', fontSize: 13, fontWeight: '700' },
  modeText: { color: '#a0a0b0', fontSize: 12, lineHeight: 18, marginTop: 2 },
  modeBtn: { backgroundColor: '#e94560', borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12, alignItems: 'center', justifyContent: 'center', minWidth: 138 },
  modeBtnSecondary: { backgroundColor: '#16213e', borderWidth: 1, borderColor: '#223156' },
  modeBtnDisabled: { opacity: 0.45 },
  modeBtnText: { color: '#ffffff', fontSize: 12, fontWeight: '700', textAlign: 'center' },
  helperBar: { paddingHorizontal: 14, paddingVertical: 10, backgroundColor: '#11162a', borderTopWidth: 1, borderTopColor: '#1e1e3a' },
  helperText: { color: '#94a3b8', fontSize: 12, lineHeight: 18 },
  inputBar: { flexDirection: 'row', alignItems: 'flex-end', backgroundColor: '#11162a', paddingTop: 12, paddingHorizontal: 12, borderTopWidth: 1, borderTopColor: '#1e1e3a', gap: 8 },
  plusBtn: { width: 48, height: 52, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: '#533483' },
  plusText: { color: '#ffffff', fontWeight: '800', fontSize: 24, lineHeight: 24 },
  inputWrap: { flex: 1 },
  input: { minHeight: 52, maxHeight: 110, backgroundColor: '#0d0d1a', color: '#ffffff', borderRadius: 14, paddingHorizontal: 14, paddingVertical: 13, fontSize: 14, borderWidth: 1, borderColor: '#1e1e3a' },
  sendBtn: { backgroundColor: '#e94560', borderRadius: 12, paddingHorizontal: 16, paddingVertical: 14 },
  sendBtnDisabled: { opacity: 0.45 },
  sendText: { color: '#ffffff', fontSize: 14, fontWeight: '700' },
});
