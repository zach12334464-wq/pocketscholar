import { router } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SubjectPack, getStoredSubjectPacks, removeSubjectPack, saveSubjectPack } from '../lib/offlineContent';
import { fetchPocketScholarTopic } from '../lib/pocketScholar';
import { SUBJECT_CATALOG, SUBJECT_PACK_DEFINITIONS, SubjectPackDefinition, getPackApiSubjectLabel, getSubjectCatalogById } from '../lib/subjectPacks';
import { useAppTheme } from '../lib/themeEngine';

const TOPIC_FETCH_TIMEOUT_MS = 18000;
const TOPIC_FETCH_RETRY_TIMEOUT_MS = 22000;
const ESTIMATED_TOPIC_SIZE_KB = 50;
const DOWNLOAD_CONCURRENCY = Platform.select({ web: 4, default: 2 });
const PAUSE_POLL_INTERVAL_MS = 250;
const DOWNLOAD_RETRY_LIMIT = 4;
const KEYBOARD_OFFSET = Platform.select({ ios: 0, android: 0, default: 0 });

type DownloadProgress = {
  current: number;
  total: number;
  topic: string;
  status: string;
  failed: number;
  paused: boolean;
};

function formatEstimatedSize(topicCount: number) {
  return `${topicCount * ESTIMATED_TOPIC_SIZE_KB}KB`;
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getTopicPreview(topics: string[]) {
  return topics.slice(0, 4);
}

function getDownloadedTopicCount(packs: SubjectPack[], packId: string) {
  const pack = packs.find((item) => item.id === packId);
  return pack?.savedTopicCount ?? pack?.topics.length ?? 0;
}

function getExpectedTopicCount(packs: SubjectPack[], packId: string, fallback: number) {
  const pack = packs.find((item) => item.id === packId);
  return pack?.expectedTopicCount ?? fallback;
}

function isPartialPack(packs: SubjectPack[], packId: string) {
  return Boolean(packs.find((item) => item.id === packId)?.isPartial);
}

function getMissingTopics(packs: SubjectPack[], packId: string, allTopics: string[]) {
  const pack = packs.find((item) => item.id === packId);
  if (!pack) return allTopics;
  if (pack.missingTopics && pack.missingTopics.length > 0) return pack.missingTopics;
  const savedTopics = new Set(pack.topics.map((topic) => topic.title));
  return allTopics.filter((topic) => !savedTopics.has(topic));
}

function openTopicReader(pack: SubjectPackDefinition, topic: string) {
  const subjectLabel = getSubjectCatalogById(pack.baseId)?.label ?? pack.label.replace(/\s+Advanced$/i, '');
  router.push(
    `/explore-reader?mode=topic&packId=${encodeURIComponent(pack.id)}&topic=${encodeURIComponent(topic)}&subject=${encodeURIComponent(subjectLabel)}` as never
  );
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

export default function ExploreScreen() {
  useAppTheme();
  const [packs, setPacks] = useState<SubjectPack[]>([]);
  const [busyPackId, setBusyPackId] = useState('');
  const [progress, setProgress] = useState<DownloadProgress | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [lastSummary, setLastSummary] = useState('');
  const [expandedAdvancedIds, setExpandedAdvancedIds] = useState<string[]>([]);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const pauseDownloadRef = useRef(false);
  const cancelDownloadRef = useRef(false);

  const updateProgress = useCallback((updater: (current: DownloadProgress) => DownloadProgress) => {
    setProgress((current) => (current ? updater(current) : current));
  }, []);

  const waitWhilePaused = useCallback(async () => {
    while (pauseDownloadRef.current && !cancelDownloadRef.current) {
      await new Promise((resolve) => setTimeout(resolve, PAUSE_POLL_INTERVAL_MS));
    }
  }, []);

  const loadPacks = useCallback(async () => {
    const stored = await getStoredSubjectPacks();
    setPacks(stored);
  }, []);

  useEffect(() => {
    loadPacks();
  }, [loadPacks]);

  const downloadedIds = useMemo(() => new Set(packs.map((pack) => pack.id)), [packs]);
  const normalizedQuery = searchQuery.trim().toLowerCase();
  const filteredSubjects = useMemo(() => {
    if (!normalizedQuery) return SUBJECT_CATALOG;
    return SUBJECT_CATALOG.filter((subject) => {
      const haystack = [subject.label, ...subject.topics, ...subject.advancedTopics].join(' ').toLowerCase();
      return haystack.includes(normalizedQuery);
    });
  }, [normalizedQuery]);
  const handleRefresh = async () => {
    setRefreshing(true);
    await loadPacks();
    setRefreshing(false);
  };

  const openPreviewScreen = (pack: SubjectPackDefinition) => {
    const firstTopic = pack.topics[0] ?? '';
    router.push(
      `/explore-preview?packId=${encodeURIComponent(pack.id)}${firstTopic ? `&topic=${encodeURIComponent(firstTopic)}` : ''}` as never
    );
  };

  const downloadPack = useCallback(
    async (definition: SubjectPackDefinition, existingPack: SubjectPack | null) => {
      if (busyPackId) return;

      const targetTopics = existingPack?.isPartial ? getMissingTopics(packs, definition.id, definition.topics) : definition.topics;
      if (targetTopics.length === 0 && existingPack && !existingPack.isPartial) return;

      const apiSubject = getPackApiSubjectLabel(definition);
      const actionLabel = existingPack?.isPartial ? 'Resuming' : 'Downloading';
      setBusyPackId(definition.id);
      setLastSummary('');
      pauseDownloadRef.current = false;
      cancelDownloadRef.current = false;
      setProgress({
        current: 0,
        total: targetTopics.length,
        topic: '',
        status: `${actionLabel} ${definition.label}`,
        failed: 0,
        paused: false,
      });

      const savedTopics = new Map<string, SubjectPack['topics'][number]>(
        (existingPack?.topics ?? []).map((topic) => [topic.title, topic] as const)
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
            updateProgress((current) => ({
              ...current,
              topic,
              status: `${actionLabel} ${definition.label} ${Math.min(current.current + 1, current.total)}/${current.total}`,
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
              updateProgress((current) => ({
                ...current,
                current: completedTopics,
                failed: skippedTopics.length,
                topic: cancelDownloadRef.current ? current.topic : completedTopics >= current.total ? '' : current.topic,
                status: cancelDownloadRef.current
                  ? `Cancelling ${definition.label} at ${completedTopics}/${current.total}`
                  : completedTopics >= current.total
                    ? `Finishing ${definition.label}`
                    : current.paused
                      ? `Paused ${definition.label} at ${completedTopics}/${current.total}`
                      : `${actionLabel} ${definition.label} ${completedTopics}/${current.total}`,
              }));
            }
          }
        };

        await Promise.all(Array.from({ length: workerCount }, () => runWorker()));

        const orderedSavedTopics = definition.topics
          .map((topicTitle) => savedTopics.get(topicTitle))
          .filter(Boolean) as SubjectPack['topics'];

        if (orderedSavedTopics.length > 0) {
          await saveSubjectPack({
            id: definition.id,
            label: definition.label,
            topics: orderedSavedTopics,
            downloadedAt: new Date().toISOString(),
            expectedTopicCount: definition.topics.length,
            savedTopicCount: orderedSavedTopics.length,
            isPartial: orderedSavedTopics.length < definition.topics.length,
            missingTopics: definition.topics.filter((topic) => !savedTopics.has(topic)),
          });
        }

        await loadPacks();

        if (cancelDownloadRef.current) {
          setLastSummary(
            orderedSavedTopics.length > 0
              ? `${definition.label} was cancelled after saving ${orderedSavedTopics.length} of ${definition.topics.length} topics offline. You can resume the missing topics later.`
              : `${definition.label} download was cancelled before any topics finished saving. Nothing was saved offline.`
          );
          return;
        }

        if (orderedSavedTopics.length === 0) {
          setLastSummary('No topics finished downloading. Nothing was saved offline.');
        } else if (orderedSavedTopics.length < definition.topics.length || skippedTopics.length > 0) {
          setLastSummary(`${definition.label} partially downloaded: ${orderedSavedTopics.length} of ${definition.topics.length} topics saved offline.`);
        } else {
          setLastSummary(`${definition.label} downloaded completely: ${orderedSavedTopics.length} of ${definition.topics.length} topics saved offline.`);
        }
      } finally {
        pauseDownloadRef.current = false;
        cancelDownloadRef.current = false;
        setBusyPackId('');
        setProgress(null);
      }
    },
    [busyPackId, loadPacks, packs, updateProgress, waitWhilePaused]
  );

  const handleDownloadPack = async (packId: string) => {
    const definition = SUBJECT_PACK_DEFINITIONS.find((item) => item.id === packId);
    if (!definition) return;
    const existingPack = packs.find((pack) => pack.id === packId) ?? null;
    await downloadPack(definition, existingPack);
  };

  const handlePauseOrResumeDownload = () => {
    const nextPaused = !pauseDownloadRef.current;
    pauseDownloadRef.current = nextPaused;
    updateProgress((current) => ({
      ...current,
      paused: nextPaused,
      status: nextPaused ? `Paused at ${current.current} of ${current.total}` : `Downloading ${current.current} of ${current.total}`,
    }));
  };

  const handleCancelDownload = () => {
    cancelDownloadRef.current = true;
    pauseDownloadRef.current = false;
    updateProgress((current) => ({
      ...current,
      paused: false,
      status: `Cancelling at ${current.current} of ${current.total}`,
    }));
  };

  const handleRemovePack = async (packId: string) => {
    await removeSubjectPack(packId);
    await loadPacks();
  };

  const toggleAdvanced = (subjectId: string) => {
    setExpandedAdvancedIds((current) =>
      current.includes(subjectId) ? current.filter((id) => id !== subjectId) : [...current, subjectId]
    );
  };

  return (
    <KeyboardAvoidingView style={styles.container} behavior="padding" keyboardVerticalOffset={KEYBOARD_OFFSET}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={handleRefresh} tintColor="#e94560" />}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.heroSection}>
          <View style={styles.headerRow}>
            <View style={styles.heroCopy}>
              <Text style={styles.heroEyebrow}>Explore</Text>
              <Text style={styles.heroTitle}>Preview and download subject packs</Text>
            </View>
            <TouchableOpacity style={styles.searchBtn} onPress={() => setSearchOpen((current) => !current)}>
              <Text style={styles.searchBtnText}>{searchOpen ? 'Close' : 'Search'}</Text>
            </TouchableOpacity>
          </View>
          {searchOpen ? (
            <TextInput
              style={styles.searchInput}
              value={searchQuery}
              onChangeText={setSearchQuery}
              placeholder="Search subjects or topics..."
              placeholderTextColor="#8f96ad"
            />
          ) : (
            <>
              <Text style={styles.heroText}>
                Browse subjects, preview lessons, and download readable study packs you can keep offline in your Library and chat.
              </Text>
              <Text style={styles.heroSubtext}>
                Each subject opens like a mini textbook: core lessons first, then deeper chapters for stronger revision and exam practice.
              </Text>
              <View style={styles.heroFeatureRow}>
                <View style={styles.heroFeatureChip}>
                  <Text style={styles.heroFeatureText}>Preview first</Text>
                </View>
                <View style={styles.heroFeatureChip}>
                  <Text style={styles.heroFeatureText}>Offline ready</Text>
                </View>
                <View style={styles.heroFeatureChip}>
                  <Text style={styles.heroFeatureText}>Exam-style topics</Text>
                </View>
              </View>
            </>
          )}
        </View>

        {lastSummary ? (
          <View style={styles.summaryCard}>
            <Text style={styles.summaryText}>{lastSummary}</Text>
          </View>
        ) : null}
        {progress ? (
          <View style={styles.progressCard}>
            <ActivityIndicator color="#e94560" />
            <View style={styles.progressCopy}>
              <Text style={styles.progressTitle}>{progress.status}</Text>
              <Text style={styles.progressText}>
                {progress.topic || 'Preparing next topic...'}
                {progress.failed > 0 ? `  Skipped ${progress.failed}` : ''}
              </Text>
            </View>
            <View style={styles.progressActions}>
              <TouchableOpacity style={styles.progressBtn} onPress={handlePauseOrResumeDownload}>
                <Text style={styles.progressBtnText}>{progress.paused ? 'Resume' : 'Pause'}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.progressBtn, styles.progressCancelBtn]} onPress={handleCancelDownload}>
                <Text style={styles.progressBtnText}>Cancel</Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : null}

        {filteredSubjects.map((subject) => {
          const corePack = SUBJECT_PACK_DEFINITIONS.find((pack) => pack.id === subject.id)!;
          const advancedPack = SUBJECT_PACK_DEFINITIONS.find((pack) => pack.id === `${subject.id}-advanced`)!;
          const advancedExpanded = expandedAdvancedIds.includes(subject.id);
          const coreDownloaded = downloadedIds.has(corePack.id);
          const advancedDownloaded = downloadedIds.has(advancedPack.id);
          const corePartial = isPartialPack(packs, corePack.id);
          const advancedPartial = isPartialPack(packs, advancedPack.id);
          const downloadsLocked = Boolean(busyPackId);
          const coreBusy = busyPackId === corePack.id;
          const advancedBusy = busyPackId === advancedPack.id;
          const coreCount = getDownloadedTopicCount(packs, corePack.id);
          const advancedCount = getDownloadedTopicCount(packs, advancedPack.id);
          const coreExpected = getExpectedTopicCount(packs, corePack.id, corePack.topics.length);
          const advancedExpected = getExpectedTopicCount(packs, advancedPack.id, advancedPack.topics.length);

          return (
            <View key={subject.id} style={styles.card}>
              <View style={styles.cardHeader}>
                <View style={styles.cardIconWrap}>
                  <Text style={styles.cardIcon}>{subject.icon}</Text>
                </View>
                <View style={styles.cardCopy}>
                  <Text style={styles.cardTitle}>{subject.label}</Text>
                  <View style={styles.cardTagRow}>
                    <View style={styles.packTag}>
                      <Text style={styles.packTagText}>Study path</Text>
                    </View>
                    <View style={[styles.packTag, coreDownloaded ? styles.packTagActive : styles.packTagMuted]}>
                      <Text style={styles.packTagText}>{coreDownloaded ? 'Offline ready' : 'Download to save'}</Text>
                    </View>
                  </View>
                  <View style={styles.metaRow}>
                    <View style={styles.metaPill}>
                      <Text style={styles.metaPillText}>{corePack.topics.length} core topics</Text>
                    </View>
                    <View style={styles.metaPill}>
                      <Text style={styles.metaPillText}>+{advancedPack.topics.length} advanced</Text>
                    </View>
                    <View style={styles.metaPill}>
                      <Text style={styles.metaPillText}>Est. {formatEstimatedSize(corePack.topics.length + advancedPack.topics.length)}</Text>
                    </View>
                  </View>
                </View>
              </View>

              <View style={styles.topicChipRow}>
                {getTopicPreview(corePack.topics).map((topic) => (
                  <TouchableOpacity key={topic} style={styles.topicChip} activeOpacity={0.88} onPress={() => openTopicReader(corePack, topic)}>
                    <Text style={styles.topicChipText}>{topic}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              <Text style={styles.cardTopics}>
                Open this subject to read lesson-style previews. The core pack covers the foundations, while the advanced expansion adds deeper chapters, harder ideas, and better revision support.
              </Text>
              <View style={styles.statusStack}>
                <Text style={styles.cardStatus}>
                  {coreDownloaded ? `Core ${corePartial ? 'partially downloaded' : 'downloaded'} - ${coreCount}/${coreExpected} topics saved` : `Core pack ready to download - ${coreExpected} topics`}
                </Text>
                <Text style={styles.cardStatusSecondary}>
                  {advancedDownloaded ? `Advanced add-on ${advancedPartial ? 'partially downloaded' : 'downloaded'} - ${advancedCount}/${advancedExpected} topics saved` : `Advanced add-on ready - ${advancedExpected} extra topics`}
                </Text>
              </View>

              <View style={styles.packSection}>
                <View style={styles.packSectionHeader}>
                  <Text style={styles.packSectionTitle}>Core Pack</Text>
                  <Text style={styles.packSectionMeta}>{corePack.topics.length} topics | {formatEstimatedSize(corePack.topics.length)}</Text>
                </View>
                <View style={styles.cardActions}>
                  <TouchableOpacity style={styles.previewBtn} onPress={() => openPreviewScreen(corePack)}>
                    <Text style={styles.previewBtnText}>Preview</Text>
                  </TouchableOpacity>
                  {coreDownloaded && !corePartial ? (
                    <TouchableOpacity style={styles.removeBtn} onPress={() => handleRemovePack(corePack.id)}>
                      <Text style={styles.removeBtnText}>Remove</Text>
                    </TouchableOpacity>
                  ) : (
                    <TouchableOpacity
                      style={[styles.downloadBtn, downloadsLocked && styles.downloadBtnDisabled]}
                      onPress={() => handleDownloadPack(corePack.id)}
                      disabled={downloadsLocked}
                    >
                      <Text style={styles.downloadBtnText}>{coreBusy ? 'Downloading...' : corePartial ? 'Resume Download' : 'Download'}</Text>
                    </TouchableOpacity>
                  )}
                </View>
              </View>

              <View style={styles.packSection}>
                <TouchableOpacity style={styles.advancedToggle} onPress={() => toggleAdvanced(subject.id)}>
                  <View>
                    <Text style={styles.packSectionTitle}>Advanced Expansion</Text>
                    <Text style={styles.advancedToggleText}>
                      {advancedPack.topics.length} extra topics | {formatEstimatedSize(advancedPack.topics.length)}
                    </Text>
                  </View>
                  <Text style={styles.advancedToggleIcon}>{advancedExpanded ? 'Hide' : 'Show'}</Text>
                </TouchableOpacity>

                {advancedExpanded ? (
                  <View style={styles.advancedPanel}>
                    <View style={styles.topicChipRow}>
                      {getTopicPreview(advancedPack.topics).map((topic) => (
                        <TouchableOpacity key={topic} style={styles.topicChipAlt} activeOpacity={0.88} onPress={() => openTopicReader(advancedPack, topic)}>
                          <Text style={styles.topicChipText}>{topic}</Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                    <Text style={styles.cardTopics}>
                      Advanced topics build on the core lessons with deeper explanations, stronger links between ideas, and more detailed revision material.
                    </Text>
                    <View style={styles.cardActions}>
                      <TouchableOpacity style={styles.previewBtn} onPress={() => openPreviewScreen(advancedPack)}>
                        <Text style={styles.previewBtnText}>Preview</Text>
                      </TouchableOpacity>
                      {advancedDownloaded && !advancedPartial ? (
                        <TouchableOpacity style={styles.removeBtn} onPress={() => handleRemovePack(advancedPack.id)}>
                          <Text style={styles.removeBtnText}>Remove</Text>
                        </TouchableOpacity>
                      ) : (
                        <TouchableOpacity
                          style={[styles.downloadBtnAlt, downloadsLocked && styles.downloadBtnDisabled]}
                          onPress={() => handleDownloadPack(advancedPack.id)}
                          disabled={downloadsLocked}
                        >
                          <Text style={styles.downloadBtnText}>{advancedBusy ? 'Downloading...' : advancedPartial ? 'Resume Download' : 'Download'}</Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  </View>
                ) : null}
              </View>
            </View>
          );
        })}

        {filteredSubjects.length === 0 ? (
          <View style={styles.emptyState}>
            <Text style={styles.emptyTitle}>No subjects found</Text>
            <Text style={styles.emptyText}>Try a different keyword or close search to browse all packs.</Text>
          </View>
        ) : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}


const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0d0d1a' },
  heroSection: { marginBottom: 2 },
  headerRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 },
  heroCopy: { flex: 1, paddingRight: 6 },
  heroEyebrow: { color: '#f97316', fontSize: 11, fontWeight: '800', letterSpacing: 1.5, textTransform: 'uppercase' },
  heroTitle: { color: '#ffffff', fontSize: 28, fontWeight: '800', marginTop: 8 },
  heroText: { color: '#d1d5db', fontSize: 14, lineHeight: 22, marginTop: 8 },
  heroSubtext: { color: '#94a3b8', fontSize: 13, lineHeight: 20, marginTop: 10 },
  heroFeatureRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 14 },
  heroFeatureChip: { borderRadius: 999, backgroundColor: '#11192f', borderWidth: 1, borderColor: '#223156', paddingHorizontal: 12, paddingVertical: 8 },
  heroFeatureText: { color: '#ffffff', fontSize: 11, fontWeight: '700', letterSpacing: 0.6 },
  searchBtn: { backgroundColor: '#16213e', borderRadius: 12, borderWidth: 1, borderColor: '#223156', paddingHorizontal: 14, paddingVertical: 12, marginTop: 4 },
  searchBtnText: { color: '#ffffff', fontSize: 13, fontWeight: '700' },
  searchInput: { marginTop: 12, backgroundColor: '#11162a', borderRadius: 14, borderWidth: 1, borderColor: '#1e1e3a', color: '#ffffff', fontSize: 15, paddingHorizontal: 14, paddingVertical: 13 },
  content: { padding: 18, gap: 14, paddingBottom: 30 },
  tabs: { flexDirection: 'row', gap: 10, marginTop: 18 },
  tab: { flex: 1, borderRadius: 14, paddingVertical: 12, alignItems: 'center', backgroundColor: '#16213e', borderWidth: 1, borderColor: '#223156' },
  tabActive: { backgroundColor: '#e94560', borderColor: '#e94560' },
  tabText: { color: '#ffffff', fontSize: 13, fontWeight: '700' },
  tabTextActive: { color: '#ffffff' },
  progressCard: { flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: '#12182f', borderRadius: 18, borderWidth: 1, borderColor: '#1e1e3a', padding: 16 },
  progressCopy: { flex: 1 },
  progressTitle: { color: '#ffffff', fontSize: 15, fontWeight: '700' },
  progressText: { color: '#94a3b8', fontSize: 13, marginTop: 4 },
  progressActions: { gap: 8 },
  progressBtn: { backgroundColor: '#16213e', borderRadius: 12, borderWidth: 1, borderColor: '#28406a', paddingHorizontal: 12, paddingVertical: 10 },
  progressCancelBtn: { backgroundColor: '#2b1620', borderColor: '#663144' },
  progressBtnText: { color: '#ffffff', fontSize: 12, fontWeight: '700' },
  summaryCard: { backgroundColor: '#12201e', borderRadius: 18, borderWidth: 1, borderColor: '#23413c', padding: 16 },
  summaryText: { color: '#d1fae5', fontSize: 13, lineHeight: 20 },
  cxcSection: { gap: 12, marginBottom: 4 },
  sectionHeadingRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sectionHeadingCopy: { flex: 1 },
  sectionEyebrow: { color: '#e94560', fontSize: 11, fontWeight: '800', letterSpacing: 1.2, textTransform: 'uppercase' },
  sectionTitle: { color: '#ffffff', fontSize: 22, fontWeight: '800', marginTop: 6 },
  sectionText: { color: '#a0a0b0', fontSize: 14, lineHeight: 21 },
  cxcGrid: { gap: 12 },
  cxcCard: { backgroundColor: '#16213e', borderRadius: 20, padding: 16, borderWidth: 1, borderColor: '#223156' },
  cxcCardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  cxcIcon: { fontSize: 28 },
  cxcCardTitle: { color: '#ffffff', fontSize: 17, fontWeight: '700', marginTop: 12 },
  cxcCardMeta: { color: '#a0a0b0', fontSize: 13, marginTop: 6 },
  cxcDownloadBtn: { marginTop: 14, borderRadius: 14, paddingVertical: 12, alignItems: 'center', backgroundColor: '#e94560' },
  cxcDownloadBtnComplete: { backgroundColor: '#1d5c41' },
  cxcDownloadBtnText: { color: '#ffffff', fontSize: 13, fontWeight: '700' },
  downloadedBadge: { borderRadius: 999, backgroundColor: '#113022', borderWidth: 1, borderColor: '#1d5c41', paddingHorizontal: 10, paddingVertical: 6 },
  downloadedBadgeText: { color: '#d1fae5', fontSize: 11, fontWeight: '800' },
  inlineProgressRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 12 },
  inlineProgressText: { color: '#ffffff', fontSize: 12, fontWeight: '700' },
  card: { backgroundColor: '#11162a', borderRadius: 24, borderWidth: 1, borderColor: '#223156', padding: 16, shadowColor: '#000000', shadowOpacity: 0.18, shadowRadius: 14, shadowOffset: { width: 0, height: 8 }, elevation: 4 },
  cardHeader: { flexDirection: 'row', gap: 12, alignItems: 'center' },
  cardIconWrap: { width: 52, height: 52, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: '#16213e', borderWidth: 1, borderColor: '#28406a' },
  cardIcon: { fontSize: 28 },
  cardCopy: { flex: 1 },
  cardTitle: { color: '#ffffff', fontSize: 18, fontWeight: '700' },
  cardTagRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
  packTag: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5, backgroundColor: '#11172d', borderWidth: 1, borderColor: '#223156' },
  packTagActive: { backgroundColor: '#113022', borderColor: '#1f3b2e' },
  packTagMuted: { backgroundColor: '#111628', borderColor: '#1f2a40' },
  packTagText: { color: '#cbd5e1', fontSize: 11, fontWeight: '700' },
  metaRow: { flexDirection: 'row', gap: 8, flexWrap: 'wrap', marginTop: 8 },
  metaPill: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5, backgroundColor: '#16213e', borderWidth: 1, borderColor: '#223156' },
  metaPillText: { color: '#cbd5e1', fontSize: 11, fontWeight: '700' },
  topicChipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14 },
  topicChip: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 7, backgroundColor: '#0f172a', borderWidth: 1, borderColor: '#1e293b' },
  topicChipText: { color: '#e2e8f0', fontSize: 12, fontWeight: '600' },
  cardTopics: { color: '#94a3b8', fontSize: 13, lineHeight: 20, marginTop: 12 },
  statusStack: { gap: 4, marginTop: 14 },
  cardStatus: { color: '#fda4af', fontSize: 12, fontWeight: '700' },
  cardStatusSecondary: { color: '#93c5fd', fontSize: 12, fontWeight: '700' },
  packSection: { marginTop: 14, paddingTop: 14, borderTopWidth: 1, borderTopColor: '#1e293b' },
  packSectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  packSectionTitle: { color: '#ffffff', fontSize: 14, fontWeight: '700' },
  packSectionMeta: { color: '#94a3b8', fontSize: 12, fontWeight: '700' },
  advancedToggle: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  advancedToggleText: { color: '#94a3b8', fontSize: 12, marginTop: 4 },
  advancedToggleIcon: { color: '#f97316', fontSize: 12, fontWeight: '700' },
  advancedPanel: { marginTop: 12 },
  topicChipAlt: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 7, backgroundColor: '#26160d', borderWidth: 1, borderColor: '#7c2d12' },
  cardActions: { flexDirection: 'row', gap: 10, marginTop: 14 },
  previewBtn: { flex: 1, borderRadius: 14, paddingVertical: 12, alignItems: 'center', backgroundColor: '#16213e', borderWidth: 1, borderColor: '#233254' },
  previewBtnText: { color: '#ffffff', fontSize: 13, fontWeight: '700' },
  downloadBtn: { flex: 1, borderRadius: 14, paddingVertical: 12, alignItems: 'center', backgroundColor: '#e94560' },
  downloadBtnAlt: { flex: 1, borderRadius: 14, paddingVertical: 12, alignItems: 'center', backgroundColor: '#f97316' },
  downloadBtnDisabled: { opacity: 0.7 },
  downloadBtnText: { color: '#ffffff', fontSize: 13, fontWeight: '700' },
  removeBtn: { flex: 1, borderRadius: 14, paddingVertical: 12, alignItems: 'center', backgroundColor: '#2b1020', borderWidth: 1, borderColor: '#4c1d2f' },
  removeBtnText: { color: '#fecdd3', fontSize: 13, fontWeight: '700' },
  emptyState: { backgroundColor: '#11162a', borderRadius: 18, borderWidth: 1, borderColor: '#1e1e3a', padding: 20, alignItems: 'center' },
  emptyTitle: { color: '#ffffff', fontSize: 18, fontWeight: '700' },
  emptyText: { color: '#a0a0b0', fontSize: 13, lineHeight: 20, textAlign: 'center', marginTop: 8 },
});
