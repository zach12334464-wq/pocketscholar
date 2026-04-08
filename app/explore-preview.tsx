import { router, useLocalSearchParams } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Platform, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { getCxcSubjectById } from '../lib/cxcSubjects';
import { getStoredSubjectPacks, saveSubjectPack, type SubjectPack } from '../lib/offlineContent';
import { fetchPocketScholarTopic, type PocketScholarTopicContent } from '../lib/pocketScholar';
import { getPackApiSubjectLabel, getSubjectCatalogById, SUBJECT_PACK_DEFINITIONS, type SubjectPackDefinition } from '../lib/subjectPacks';

const TOPIC_FETCH_TIMEOUT_MS = 15000;
const TOPIC_FETCH_RETRY_TIMEOUT_MS = 20000;
const DOWNLOAD_CONCURRENCY = Platform.select({ web: 4, default: 2 });
const DOWNLOAD_RETRY_LIMIT = 4;
const PAUSE_POLL_INTERVAL_MS = 250;

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

type PreviewState =
  | { status: 'loading' }
  | { status: 'ready'; content: PocketScholarTopicContent; note?: string; source?: 'saved' | 'live' | 'fallback' };

type DownloadProgress = {
  current: number;
  total: number;
  topic: string;
  status: string;
  failed: number;
  paused: boolean;
};

function createPreviewFallback(topic: string, pack: SubjectPackDefinition): PocketScholarTopicContent {
  const subject = getSubjectCatalogById(pack.baseId)?.label ?? pack.label.replace(/\s+Advanced$/i, '');
  const summary = `${topic} is part of ${subject}. This lesson preview is written to feel like a short textbook page, so the learner can read real explanations before downloading the full pack.`;
  const sections = [
    {
      heading: 'What this topic means',
      content: `${topic} is an important topic inside ${subject}. Start by understanding the central idea, the language used to describe it, and the way it fits into the wider subject instead of memorizing the name alone.`,
    },
    {
      heading: 'How to understand it clearly',
      content: `A strong lesson on ${topic} would break the idea into simple parts, explain how each part works, and connect it to examples students can recognize. That makes revision easier and helps the topic stay readable.`,
    },
    {
      heading: 'How to study it',
      content: `Read the explanation once for meaning, then list the main facts, then explain ${topic} in your own words. After that, compare it with a related topic and test yourself with short questions as if you were working from a textbook chapter.`,
    },
  ];
  const keyFacts = [
    `${topic} belongs to ${subject}.`,
    pack.tier === 'advanced' ? `${topic} is part of the advanced expansion.` : `${topic} is part of the core pack.`,
    'This preview is designed to read like a short lesson, not a bare topic card.',
  ];

  return {
    topic,
    subject,
    summary,
    sections,
    keyFacts,
    sources: [],
    fullText: [summary, ...sections.map((section) => `${section.heading}\n${section.content}`), `Key facts\n${keyFacts.join('\n')}`]
      .join('\n\n')
      .trim(),
  };
}

function getPackDefinition(packId?: string | null): SubjectPackDefinition | null {
  if (!packId) {
    return null;
  }

  const pack = SUBJECT_PACK_DEFINITIONS.find((item) => item.id === packId);
  if (pack) {
    return pack;
  }

  const cxcSubject = getCxcSubjectById(packId);
  if (!cxcSubject) {
    return null;
  }

  return {
    id: cxcSubject.id,
    baseId: cxcSubject.id,
    label: cxcSubject.label,
    icon: cxcSubject.icon,
    tier: 'core',
    topics: cxcSubject.topics,
  };
}

function findSavedTopic(pack: SubjectPack | null, topic: string, label: string): PocketScholarTopicContent | null {
  const savedTopic = pack?.topics.find((item) => item.title === topic);
  if (!savedTopic) {
    return null;
  }

  return {
    topic: savedTopic.title,
    subject: label,
    summary: savedTopic.summary,
    sections: savedTopic.sections,
    keyFacts: savedTopic.keyFacts,
    sources: savedTopic.sources,
    fullText: savedTopic.fullText,
  };
}

function getMissingTopics(pack: SubjectPack | null, allTopics: string[]) {
  if (!pack) return allTopics;
  if (pack.missingTopics && pack.missingTopics.length > 0) return pack.missingTopics;
  const savedTopics = new Set(pack.topics.map((topic) => topic.title));
  return allTopics.filter((topic) => !savedTopics.has(topic));
}

function isTransientTopicError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error ?? '');
  return /\b(429|502|503|504)\b|rate limited|temporarily unavailable|timed out|Network request failed|Failed to fetch|software caused connection abort/i.test(
    message
  );
}

async function fetchTopicWithRetry(topic: string, subject: string) {
  let lastError: unknown = null;
  const timeouts = [
    TOPIC_FETCH_TIMEOUT_MS,
    TOPIC_FETCH_RETRY_TIMEOUT_MS,
    TOPIC_FETCH_RETRY_TIMEOUT_MS * 1.3,
    TOPIC_FETCH_RETRY_TIMEOUT_MS * 1.5,
    TOPIC_FETCH_RETRY_TIMEOUT_MS * 1.6,
  ];

  for (let attempt = 0; attempt <= DOWNLOAD_RETRY_LIMIT; attempt += 1) {
    try {
      return await fetchPocketScholarTopic(topic, subject, {
        timeoutMs: timeouts[Math.min(attempt, timeouts.length - 1)],
        depth: 'extended',
      });
    } catch (error) {
      lastError = error;
      if (attempt < DOWNLOAD_RETRY_LIMIT) {
        const baseDelay = 1400 * 2 ** attempt;
        const extra = isTransientTopicError(error) ? 3200 : 0;
        await sleep(baseDelay + extra);
      }
    }
  }

  throw lastError;
}

export default function ExplorePreviewScreen() {
  const params = useLocalSearchParams<{ packId?: string; topic?: string }>();
  const pack = useMemo(() => getPackDefinition(params.packId), [params.packId]);
  const topicSeed = useMemo(() => {
    if (!pack) {
      return '';
    }
    return typeof params.topic === 'string' && params.topic ? params.topic : pack.topics[0] ?? '';
  }, [pack, params.topic]);

  const [storedPack, setStoredPack] = useState<SubjectPack | null>(null);
  const [selectedTopic, setSelectedTopic] = useState('');
  const [previewState, setPreviewState] = useState<PreviewState | null>(null);
  const [downloadProgress, setDownloadProgress] = useState<DownloadProgress | null>(null);
  const [busyPackId, setBusyPackId] = useState('');
  const [downloadSummary, setDownloadSummary] = useState('');
  const pauseDownloadRef = useRef(false);
  const cancelDownloadRef = useRef(false);
  const previewLoadIdRef = useRef(0);

  const loadStoredPack = useCallback(async () => {
    const packs = await getStoredSubjectPacks();
    if (!pack) {
      setStoredPack(null);
      return;
    }

    setStoredPack(packs.find((item) => item.id === pack.id) ?? null);
  }, [pack]);

  useEffect(() => {
    loadStoredPack();
  }, [loadStoredPack]);

  useEffect(() => {
    setSelectedTopic(topicSeed);
  }, [topicSeed]);

  const loadTopicPreview = useCallback(
    async (topic: string) => {
      if (!pack) {
        return;
      }

      const loadId = ++previewLoadIdRef.current;
      const savedContent = findSavedTopic(storedPack, topic, pack.label);
      if (savedContent) {
        if (previewLoadIdRef.current !== loadId) return;
        setPreviewState({ status: 'ready', content: savedContent, note: 'Opened from saved offline study content.', source: 'saved' });
        return;
      }

      setPreviewState({ status: 'loading' });
      const fallbackContent = createPreviewFallback(topic, pack);
      if (previewLoadIdRef.current !== loadId) return;
      setPreviewState({ status: 'ready', content: fallbackContent, note: 'Showing a readable lesson preview while richer content loads.', source: 'fallback' });

      const subject = getPackApiSubjectLabel(pack);
      try {
        const content = await fetchTopicWithRetry(topic, subject);
        if (previewLoadIdRef.current !== loadId) return;
        setPreviewState({ status: 'ready', content, note: 'Lesson preview loaded.', source: 'live' });
      } catch (error) {
        if (previewLoadIdRef.current !== loadId) return;
        const message = error instanceof Error && error.message.trim() ? error.message.trim() : 'Preview content could not be loaded.';
        setPreviewState({ status: 'ready', content: fallbackContent, note: `Showing the built-in lesson preview for now. ${message}`, source: 'fallback' });
      }
    },
    [pack, storedPack]
  );

  useEffect(() => {
    if (!pack || !selectedTopic) {
      return;
    }

    loadTopicPreview(selectedTopic);
  }, [pack, selectedTopic, loadTopicPreview]);

  const handleRetryPreview = useCallback(() => {
    if (!pack || !selectedTopic) return;
    setPreviewState({ status: 'loading' });
    loadTopicPreview(selectedTopic);
  }, [loadTopicPreview, pack, selectedTopic]);

  const updateDownloadProgress = useCallback((updater: (current: DownloadProgress) => DownloadProgress) => {
    setDownloadProgress((current) => (current ? updater(current) : current));
  }, []);

  const waitWhilePaused = useCallback(async () => {
    while (pauseDownloadRef.current && !cancelDownloadRef.current) {
      await new Promise((resolve) => setTimeout(resolve, PAUSE_POLL_INTERVAL_MS));
    }
  }, []);

  const handleDownloadPack = useCallback(async () => {
    if (!pack || busyPackId) return;

    const targetTopics = storedPack?.isPartial ? getMissingTopics(storedPack, pack.topics) : pack.topics;
    if (targetTopics.length === 0 && storedPack && !storedPack.isPartial) return;

    const apiSubject = getPackApiSubjectLabel(pack);
    setBusyPackId(pack.id);
    setDownloadSummary('');
    pauseDownloadRef.current = false;
    cancelDownloadRef.current = false;
    setDownloadProgress({
      current: 0,
      total: targetTopics.length,
      topic: '',
      status: `${storedPack?.isPartial ? 'Resuming' : 'Downloading'} 0 of ${targetTopics.length}`,
      failed: 0,
      paused: false,
    });

    const savedTopics = new Map<string, SubjectPack['topics'][number]>(
      (storedPack?.topics ?? []).map((topic) => [topic.title, topic] as const)
    );
    const skippedTopics: string[] = [];
    let completedTopics = 0;
    let nextTopicIndex = 0;

    try {
      const workerCount = Math.min(DOWNLOAD_CONCURRENCY, targetTopics.length);

      const runWorker = async () => {
        while (!cancelDownloadRef.current) {
          await waitWhilePaused();
          if (cancelDownloadRef.current) return;

          const index = nextTopicIndex;
          nextTopicIndex += 1;
          if (index >= targetTopics.length) return;

          const topic = targetTopics[index];
          updateDownloadProgress((current) => ({
            ...current,
            topic,
            status: `${storedPack?.isPartial ? 'Resuming' : 'Downloading'} ${Math.min(current.current + 1, current.total)} of ${current.total}`,
          }));

          try {
            const content = await fetchTopicWithRetry(topic, apiSubject);

            if (!cancelDownloadRef.current) {
              savedTopics.set(topic, {
                title: topic,
                summary: content.summary,
                sections: content.sections,
                keyFacts: content.keyFacts,
                sources: content.sources,
                fullText: content.fullText,
              });
            }
          } catch {
            skippedTopics.push(topic);
          } finally {
            completedTopics += 1;
            updateDownloadProgress((current) => ({
              ...current,
              current: completedTopics,
              failed: skippedTopics.length,
              topic: cancelDownloadRef.current ? current.topic : completedTopics >= current.total ? '' : current.topic,
              status: cancelDownloadRef.current
                ? `Cancelling at ${completedTopics} of ${current.total}`
                : completedTopics >= current.total
                  ? `Finishing ${current.total} topic${current.total === 1 ? '' : 's'}`
                  : current.paused
                    ? `Paused at ${completedTopics} of ${current.total}`
                    : `${storedPack?.isPartial ? 'Resuming' : 'Downloading'} ${completedTopics} of ${current.total}`,
            }));
          }
        }
      };

      await Promise.all(Array.from({ length: workerCount }, () => runWorker()));

      const orderedSavedTopics = pack.topics
        .map((topicTitle) => savedTopics.get(topicTitle))
        .filter(Boolean) as SubjectPack['topics'];

      if (orderedSavedTopics.length > 0) {
        await saveSubjectPack({
          id: pack.id,
          label: pack.label,
          topics: orderedSavedTopics,
          downloadedAt: new Date().toISOString(),
          expectedTopicCount: pack.topics.length,
          savedTopicCount: orderedSavedTopics.length,
          isPartial: orderedSavedTopics.length < pack.topics.length,
          missingTopics: pack.topics.filter((topic) => !savedTopics.has(topic)),
        });
      }

      await loadStoredPack();

      if (cancelDownloadRef.current) {
        setDownloadSummary(
          orderedSavedTopics.length > 0
            ? `${pack.label} was cancelled after saving ${orderedSavedTopics.length} of ${pack.topics.length} topics offline.`
            : `${pack.label} download was cancelled before any topics finished saving.`
        );
        return;
      }

      if (orderedSavedTopics.length === 0) {
        setDownloadSummary('No topics finished downloading. Nothing was saved offline.');
      } else if (orderedSavedTopics.length < pack.topics.length || skippedTopics.length > 0) {
        setDownloadSummary(`${pack.label} partially downloaded: ${orderedSavedTopics.length} of ${pack.topics.length} topics saved offline.`);
      } else {
        setDownloadSummary(`${pack.label} downloaded completely: ${orderedSavedTopics.length} of ${pack.topics.length} topics saved offline.`);
      }
    } finally {
      pauseDownloadRef.current = false;
      cancelDownloadRef.current = false;
      setBusyPackId('');
      setDownloadProgress(null);
    }
  }, [busyPackId, loadStoredPack, pack, storedPack, updateDownloadProgress, waitWhilePaused]);

  const handlePauseOrResumeDownload = useCallback(() => {
    const nextPaused = !pauseDownloadRef.current;
    pauseDownloadRef.current = nextPaused;
    updateDownloadProgress((current) => ({
      ...current,
      paused: nextPaused,
      status: nextPaused ? `Paused at ${current.current} of ${current.total}` : `Downloading ${current.current} of ${current.total}`,
    }));
  }, [updateDownloadProgress]);

  const handleCancelDownload = useCallback(() => {
    cancelDownloadRef.current = true;
    pauseDownloadRef.current = false;
    updateDownloadProgress((current) => ({
      ...current,
      paused: false,
      status: `Cancelling at ${current.current} of ${current.total}`,
    }));
  }, [updateDownloadProgress]);

  const packSavedOffline = Boolean(pack && storedPack && !storedPack.isPartial && storedPack.topics.length >= pack.topics.length);

  if (!pack) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.topBar}>
          <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
            <Text style={styles.backBtnText}>Back</Text>
          </TouchableOpacity>
        </View>
        <View style={styles.emptyState}>
          <Text style={styles.emptyTitle}>Preview unavailable</Text>
          <Text style={styles.emptyText}>That pack could not be found.</Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container} edges={['bottom']}>
      <View style={styles.topBar}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
          <Text style={styles.backBtnText}>Back</Text>
        </TouchableOpacity>
        <View style={styles.topBarCopy}>
          <Text style={styles.topBarTitle}>{pack.label}</Text>
          <Text style={styles.topBarMeta}>{pack.tier === 'advanced' ? 'Advanced expansion' : 'Core pack'}</Text>
        </View>
        <TouchableOpacity
          style={[styles.downloadBtn, busyPackId === pack.id && styles.downloadBtnDisabled]}
          onPress={handleDownloadPack}
          disabled={busyPackId === pack.id || (!!storedPack && !storedPack.isPartial && storedPack.topics.length >= pack.topics.length)}
        >
          <Text style={styles.downloadBtnText}>
            {busyPackId === pack.id
              ? 'Downloading...'
              : storedPack?.isPartial
                ? 'Resume Download'
                : storedPack && storedPack.topics.length >= pack.topics.length
                  ? 'Saved Offline'
                  : 'Download Pack'}
          </Text>
        </TouchableOpacity>
      </View>

      {packSavedOffline ? (
        <View style={styles.libraryShortcutRow}>
          <Text style={styles.libraryShortcutText}>This pack is saved offline and ready to read from your Library.</Text>
          <TouchableOpacity style={styles.libraryShortcutBtn} onPress={() => router.push('/library' as never)}>
            <Text style={styles.libraryShortcutBtnText}>Open in Library</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {downloadProgress ? (
        <View style={styles.progressCard}>
          <ActivityIndicator color="#e94560" />
          <View style={styles.progressCopy}>
            <Text style={styles.progressTitle}>{downloadProgress.status}</Text>
            <Text style={styles.progressText}>
              {downloadProgress.topic || 'Preparing next topic...'}
              {downloadProgress.failed > 0 ? `  Skipped ${downloadProgress.failed}` : ''}
            </Text>
          </View>
          <View style={styles.progressActions}>
            <TouchableOpacity style={styles.progressBtn} onPress={handlePauseOrResumeDownload}>
              <Text style={styles.progressBtnText}>{downloadProgress.paused ? 'Resume' : 'Pause'}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.progressBtn, styles.progressCancelBtn]} onPress={handleCancelDownload}>
              <Text style={styles.progressBtnText}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : null}

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.topicTabs} contentContainerStyle={styles.topicTabsContent}>
        {pack.topics.map((topic) => (
          <TouchableOpacity
            key={topic}
            style={[styles.topicTab, selectedTopic === topic && styles.topicTabActive]}
            onPress={() => setSelectedTopic(topic)}
          >
            <Text style={[styles.topicTabText, selectedTopic === topic && styles.topicTabTextActive]}>{topic}</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      <ScrollView style={styles.reader} contentContainerStyle={styles.readerContent}>
        {downloadSummary ? (
          <View style={styles.summaryCard}>
            <Text style={styles.summaryText}>{downloadSummary}</Text>
          </View>
        ) : null}

        {!previewState || previewState.status === 'loading' ? (
          <View style={styles.loadingState}>
            <ActivityIndicator color="#e94560" />
            <Text style={styles.loadingText}>
              {selectedTopic ? `Loading study preview for ${selectedTopic}…` : 'Loading preview…'}
            </Text>
          </View>
        ) : previewState.content ? (
          <>
            {previewState.note ? (
              <View style={styles.noticeCard}>
                <Text style={styles.noticeText}>{previewState.note}</Text>
              </View>
            ) : null}

            <View style={styles.heroCard}>
              <Text style={styles.heroEyebrow}>
                {previewState.source === 'live'
                  ? 'Lesson preview'
                  : previewState.source === 'saved'
                  ? 'Saved lesson'
                  : 'Built-in lesson preview'}
              </Text>
              <Text style={styles.heroTitle}>{previewState.content.topic}</Text>
              <Text style={styles.heroSummary}>{previewState.content.summary}</Text>
            </View>

            {previewState.source === 'fallback' ? (
              <TouchableOpacity style={styles.retryBtn} onPress={handleRetryPreview}>
                <Text style={styles.retryBtnText}>Reload richer preview</Text>
              </TouchableOpacity>
            ) : null}

            {previewState.content.sections.map((section) => (
              <View key={`${previewState.content.topic}-${section.heading}`} style={styles.sectionCard}>
                <Text style={styles.sectionTitle}>{section.heading}</Text>
                <Text style={styles.sectionBody}>{section.content}</Text>
              </View>
            ))}

            {previewState.content.keyFacts.length > 0 ? (
              <View style={styles.sectionCard}>
                <Text style={styles.sectionTitle}>Key Facts</Text>
                {previewState.content.keyFacts.map((fact) => (
                  <Text key={fact} style={styles.factText}>
                    • {fact}
                  </Text>
                ))}
              </View>
            ) : null}
          </>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0d0d1a' },
  topBar: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingTop: 10, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: '#1e1e3a' },
  backBtn: { borderRadius: 12, backgroundColor: '#16213e', borderWidth: 1, borderColor: '#223156', paddingHorizontal: 14, paddingVertical: 10 },
  backBtnText: { color: '#ffffff', fontSize: 13, fontWeight: '700' },
  topBarCopy: { flex: 1 },
  topBarTitle: { color: '#ffffff', fontSize: 20, fontWeight: '800' },
  topBarMeta: { color: '#94a3b8', fontSize: 12, marginTop: 4 },
  downloadBtn: { borderRadius: 12, backgroundColor: '#e94560', paddingHorizontal: 14, paddingVertical: 10, alignItems: 'center', justifyContent: 'center', minWidth: 118 },
  downloadBtnDisabled: { opacity: 0.7 },
  downloadBtnText: { color: '#ffffff', fontSize: 12, fontWeight: '700', textAlign: 'center' },
  libraryShortcutRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12, backgroundColor: '#11162a', borderBottomWidth: 1, borderBottomColor: '#1e1e3a' },
  libraryShortcutText: { flex: 1, color: '#cbd5e1', fontSize: 12, lineHeight: 18 },
  libraryShortcutBtn: { borderRadius: 12, backgroundColor: '#16213e', borderWidth: 1, borderColor: '#223156', paddingHorizontal: 12, paddingVertical: 10 },
  libraryShortcutBtnText: { color: '#ffffff', fontSize: 12, fontWeight: '700' },
  progressCard: { flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: '#12182f', borderBottomWidth: 1, borderBottomColor: '#1e1e3a', paddingHorizontal: 16, paddingVertical: 14 },
  progressCopy: { flex: 1 },
  progressTitle: { color: '#ffffff', fontSize: 15, fontWeight: '700' },
  progressText: { color: '#94a3b8', fontSize: 13, marginTop: 4 },
  progressActions: { gap: 8 },
  progressBtn: { backgroundColor: '#16213e', borderRadius: 12, borderWidth: 1, borderColor: '#28406a', paddingHorizontal: 12, paddingVertical: 10 },
  progressCancelBtn: { backgroundColor: '#2b1620', borderColor: '#663144' },
  progressBtnText: { color: '#ffffff', fontSize: 12, fontWeight: '700' },
  topicTabs: { flexGrow: 0, paddingTop: 12 },
  topicTabsContent: { gap: 8, paddingHorizontal: 16, paddingBottom: 8, paddingRight: 24 },
  topicTab: { borderRadius: 999, paddingHorizontal: 12, paddingVertical: 9, backgroundColor: '#11162a', borderWidth: 1, borderColor: '#223156' },
  topicTabActive: { backgroundColor: '#1a2443', borderColor: '#e94560' },
  topicTabText: { color: '#dbe3ff', fontSize: 13, fontWeight: '700' },
  topicTabTextActive: { color: '#ffffff' },
  reader: { flex: 1 },
  readerContent: { padding: 16, gap: 12, paddingBottom: 32 },
  summaryCard: { borderRadius: 16, padding: 12, backgroundColor: '#12201e', borderWidth: 1, borderColor: '#23413c' },
  summaryText: { color: '#d1fae5', fontSize: 13, lineHeight: 20 },
  loadingState: { alignItems: 'center', justifyContent: 'center', gap: 10, paddingVertical: 40 },
  loadingText: { color: '#cbd5e1', fontSize: 13, textAlign: 'center' },
  noticeCard: { borderRadius: 16, padding: 12, backgroundColor: '#2a1b10', borderWidth: 1, borderColor: '#7c2d12' },
  noticeText: { color: '#fed7aa', fontSize: 12, lineHeight: 18 },
  heroCard: { borderRadius: 18, padding: 16, backgroundColor: '#11162a', borderWidth: 1, borderColor: '#223156' },
  heroEyebrow: { color: '#f97316', fontSize: 11, fontWeight: '800', letterSpacing: 1.2, textTransform: 'uppercase' },
  heroTitle: { color: '#ffffff', fontSize: 24, fontWeight: '800', marginTop: 8 },
  heroSummary: { color: '#dbe3ff', fontSize: 14, lineHeight: 22, marginTop: 10 },
  retryBtn: { marginTop: 12, borderRadius: 14, paddingVertical: 12, alignItems: 'center', backgroundColor: '#1d3f6a', borderWidth: 1, borderColor: '#3b68aa' },
  retryBtnText: { color: '#ffffff', fontSize: 13, fontWeight: '700' },
  sectionCard: { borderRadius: 18, padding: 16, backgroundColor: '#11162a', borderWidth: 1, borderColor: '#1e293b' },
  sectionTitle: { color: '#ffffff', fontSize: 16, fontWeight: '700', marginBottom: 10 },
  sectionBody: { color: '#dbe3ff', fontSize: 14, lineHeight: 22 },
  factText: { color: '#dbe3ff', fontSize: 14, lineHeight: 22, marginTop: 6 },
  emptyState: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24 },
  emptyTitle: { color: '#ffffff', fontSize: 22, fontWeight: '800' },
  emptyText: { color: '#94a3b8', fontSize: 14, lineHeight: 22, textAlign: 'center', marginTop: 8 },
});
