import * as DocumentPicker from 'expo-document-picker';
import { useLocalSearchParams } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { getCxcSubjectById, isCxcSubjectPackId } from '../lib/cxcSubjects';
import { addNotebookDocuments, describeNotebookUploadError, extractNotebookDocumentFromAsset } from '../lib/notebook';
import {
    OfflineArticle,
    SubjectPack,
    SubjectPackTopic,
    getLibraryArticles,
    getStoredSubjectPacks,
    removeSubjectPack,
    removeUserLibrarySource,
    saveUserLibrarySource,
} from '../lib/offlineContent';
import { SUBJECT_PACK_DEFINITIONS } from '../lib/subjectPacks';
import { useAppTheme } from '../lib/themeEngine';

type LibraryView = 'overview' | 'packTopics' | 'packTopic' | 'article';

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

function formatReadableText(text: string) {
  return text
    .replace(/\r/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/\s+\n/g, '\n')
    .replace(/\n([a-z])/g, '\n\n$1')
    .trim();
}

function formatSavedDate(value: string) {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return value || 'Saved offline';
  }

  return parsed.toLocaleDateString();
}

function getPackIcon(packId: string) {
  return getCxcSubjectById(packId)?.icon ?? SUBJECT_PACK_DEFINITIONS.find((pack) => pack.id === packId)?.icon ?? SUBJECT_PACK_DEFINITIONS.find((pack) => pack.baseId === packId)?.icon ?? '•';
}

export default function LibraryScreen() {
  const { colors } = useAppTheme();
  const params = useLocalSearchParams<{ packId?: string; topic?: string; nonce?: string }>();
  const [articles, setArticles] = useState<OfflineArticle[]>([]);
  const [packs, setPacks] = useState<SubjectPack[]>([]);
  const [selectedPack, setSelectedPack] = useState<SubjectPack | null>(null);
  const [selectedTopic, setSelectedTopic] = useState<SubjectPackTopic | null>(null);
  const [selectedArticle, setSelectedArticle] = useState<OfflineArticle | null>(null);
  const [view, setView] = useState<LibraryView>('overview');
  const [refreshing, setRefreshing] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const uploadedArticles = useMemo(
    () => articles.filter((article) => article.sourceType === 'document'),
    [articles]
  );
  const styles = useMemo(
    () =>
      StyleSheet.create({
        container: { flex: 1, backgroundColor: colors.bgPrimary },
        hero: { paddingHorizontal: 18, paddingTop: 18, paddingBottom: 12 },
        eyebrow: { color: colors.accentSecondary, fontSize: 11, fontWeight: '800', letterSpacing: 1.4, textTransform: 'uppercase' },
        title: { color: colors.textPrimary, fontSize: 28, fontWeight: '800', marginTop: 8 },
        subtitle: { color: colors.textTertiary, fontSize: 14, lineHeight: 22, marginTop: 8 },
        backText: { color: colors.statusErrorText, fontSize: 13, fontWeight: '700' },
        content: { padding: 18, paddingTop: 8, paddingBottom: 30, gap: 14 },
        sectionHeader: { flexDirection: 'row', gap: 12, alignItems: 'center', marginBottom: 6 },
        sectionTitle: { color: colors.textPrimary, fontSize: 18, fontWeight: '700', marginTop: 8 },
        sectionText: { color: colors.textTertiary, fontSize: 13, lineHeight: 20, marginTop: 4 },
        uploadError: { color: colors.statusErrorText, fontSize: 12, lineHeight: 18, marginTop: 8 },
        primaryBtn: { backgroundColor: colors.accentPrimary, borderRadius: 14, paddingHorizontal: 16, paddingVertical: 12, minWidth: 92, alignItems: 'center' },
        primaryBtnText: { color: colors.textPrimary, fontSize: 13, fontWeight: '700' },
        emptyText: { color: colors.textTertiary, fontSize: 13, lineHeight: 20, marginTop: 6 },
        card: { backgroundColor: colors.cardBg, borderRadius: 20, borderWidth: 1, borderColor: colors.borderSecondary, padding: 14, marginTop: 10, gap: 12 },
        cardMain: { flex: 1 },
        cardTitle: { color: colors.textPrimary, fontSize: 16, fontWeight: '700' },
        cardMeta: { color: colors.textTertiary, fontSize: 13, lineHeight: 20, marginTop: 6 },
        cardActions: { flexDirection: 'row', gap: 10 },
        readBtn: { flex: 1, backgroundColor: colors.buttonBg, borderRadius: 14, paddingVertical: 12, alignItems: 'center', borderWidth: 1, borderColor: colors.borderSecondary },
        readBtnText: { color: colors.textPrimary, fontSize: 13, fontWeight: '700' },
        secondaryBtn: { backgroundColor: colors.statusErrorBg, borderRadius: 14, paddingHorizontal: 16, paddingVertical: 12, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.statusErrorBorder },
        secondaryBtnText: { color: colors.statusErrorText, fontSize: 13, fontWeight: '700' },
        topicCard: { backgroundColor: colors.cardBg, borderRadius: 18, borderWidth: 1, borderColor: colors.borderSecondary, padding: 16, marginBottom: 12 },
        topicCardTitle: { color: colors.textPrimary, fontSize: 16, fontWeight: '700' },
        topicCardSummary: { color: colors.textTertiary, fontSize: 13, lineHeight: 20, marginTop: 8 },
        readerContent: { padding: 18, paddingTop: 8, paddingBottom: 30, gap: 14 },
        readerCard: { backgroundColor: colors.cardBg, borderRadius: 20, borderWidth: 1, borderColor: colors.borderSecondary, padding: 16 },
        readerSectionTitle: { color: colors.textPrimary, fontSize: 16, fontWeight: '700', marginBottom: 10 },
        readerBody: { color: colors.textSecondary, fontSize: 14, lineHeight: 22 },
        readerFact: { color: colors.textSecondary, fontSize: 14, lineHeight: 22, marginTop: 6 },
      }),
    [colors]
  );
  const cxcPacks = useMemo(() => packs.filter((pack) => isCxcSubjectPackId(pack.id)), [packs]);
  const subjectPacks = useMemo(() => packs.filter((pack) => !isCxcSubjectPackId(pack.id)), [packs]);

  const loadLibrary = useCallback(async () => {
    const [items, storedPacks] = await Promise.all([getLibraryArticles(), getStoredSubjectPacks()]);
    setArticles(items.sort((a, b) => String(b.savedAt).localeCompare(String(a.savedAt))));
    setPacks(storedPacks);

    setSelectedPack((current) => storedPacks.find((pack) => pack.id === current?.id) ?? null);
    setSelectedTopic((current) => {
      if (!current) return null;
      return storedPacks
        .flatMap((pack) => pack.topics)
        .find((topic) => topic.title === current.title) ?? null;
    });
  }, []);

  useEffect(() => {
    loadLibrary();
  }, [loadLibrary]);

  useEffect(() => {
    if (!params.nonce) {
      return;
    }

    loadLibrary().then(() => {
      if (!params.packId) {
        return;
      }

      setPacks((currentPacks) => {
        const pack = currentPacks.find((item) => item.id === params.packId);
        if (!pack) {
          return currentPacks;
        }

        setSelectedPack(pack);
        if (params.topic) {
          const topic = pack.topics.find((item) => item.title === params.topic);
          if (topic) {
            setSelectedTopic(topic);
            setView('packTopic');
          } else {
            setSelectedTopic(null);
            setView('packTopics');
          }
        } else {
          setSelectedTopic(null);
          setView('packTopics');
        }

        return currentPacks;
      });
    });
  }, [loadLibrary, params.nonce, params.packId, params.topic]);

  const handleRefresh = async () => {
    setRefreshing(true);
    await loadLibrary();
    setRefreshing(false);
  };

  const handleUploadSource = async () => {
    if (uploading) return;
    setUploading(true);
    setUploadError(null);

    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: DOCUMENT_TYPES,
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

      const successful = settled.filter((item): item is PromiseFulfilledResult<Awaited<ReturnType<typeof extractNotebookDocumentFromAsset>>> => item.status === 'fulfilled');
      const failed = settled
        .map((item, index) =>
          item.status === 'rejected' ? describeNotebookUploadError(result.assets[index]?.name || `File ${index + 1}`, item.reason) : null
        )
        .filter(Boolean) as string[];

      for (const item of successful) {
        const document = item.value;
        await saveUserLibrarySource({
          id: `user-source-${document.id}`,
          title: document.name,
          summary: document.preview,
          content: document.text,
          source: 'My Library',
          sourceId: document.id,
          sourceType: 'document',
          savedAt: document.addedAt,
        });
      }

      if (successful.length > 0) {
        await addNotebookDocuments(successful.map((item) => item.value));
      }

      if (failed.length > 0) {
        setUploadError(failed.slice(0, 3).join('\n'));
      }

      await loadLibrary();
    } finally {
      setUploading(false);
    }
  };

  const handleOpenPack = (pack: SubjectPack) => {
    setSelectedPack(pack);
    setSelectedTopic(null);
    setView('packTopics');
  };

  const handleOpenTopic = (topic: SubjectPackTopic) => {
    setSelectedTopic(topic);
    setView('packTopic');
  };

  const handleRemovePack = async (packId: string) => {
    await removeSubjectPack(packId);

    if (selectedPack?.id === packId) {
      setSelectedPack(null);
      setSelectedTopic(null);
      setView('overview');
    }

    await loadLibrary();
  };

  const handleRemoveArticle = async (articleId: string) => {
    await removeUserLibrarySource(articleId);

    if (selectedArticle?.id === articleId) {
      setSelectedArticle(null);
      setView('overview');
    }

    await loadLibrary();
  };

  if (view === 'packTopics' && selectedPack) {
    return (
      <View style={styles.container}>
        <View style={styles.hero}>
          <TouchableOpacity onPress={() => setView('overview')}>
            <Text style={styles.backText}>Back to Library</Text>
          </TouchableOpacity>
          <Text style={styles.title}>
            {getPackIcon(selectedPack.id)} {selectedPack.label}
          </Text>
          <Text style={styles.subtitle}>All downloaded topics for this pack are available fully offline.</Text>
        </View>

        <ScrollView contentContainerStyle={styles.content}>
          {selectedPack.topics.map((topic) => (
            <TouchableOpacity key={topic.title} style={styles.topicCard} onPress={() => handleOpenTopic(topic)}>
              <Text style={styles.topicCardTitle}>{topic.title}</Text>
              <Text style={styles.topicCardSummary} numberOfLines={3}>
                {topic.summary || topic.fullText || 'No topic summary saved yet.'}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </View>
    );
  }

  if (view === 'packTopic' && selectedPack && selectedTopic) {
    return (
      <View style={styles.container}>
        <View style={styles.hero}>
          <TouchableOpacity onPress={() => setView('packTopics')}>
            <Text style={styles.backText}>Back to Topics</Text>
          </TouchableOpacity>
          <Text style={styles.title}>{selectedTopic.title}</Text>
          <Text style={styles.subtitle}>{selectedPack.label}</Text>
        </View>

        <ScrollView contentContainerStyle={styles.readerContent}>
          <View style={styles.readerCard}>
            <Text style={styles.readerSectionTitle}>Summary</Text>
            <Text style={styles.readerBody}>
              {formatReadableText(selectedTopic.summary || selectedTopic.fullText || 'No summary saved for this topic.')}
            </Text>
          </View>

          {selectedTopic.sections.map((section) => (
            <View key={`${selectedTopic.title}-${section.heading}`} style={styles.readerCard}>
              <Text style={styles.readerSectionTitle}>{section.heading}</Text>
              <Text style={styles.readerBody}>{formatReadableText(section.content)}</Text>
            </View>
          ))}

          {selectedTopic.keyFacts.length > 0 ? (
            <View style={styles.readerCard}>
              <Text style={styles.readerSectionTitle}>Key Facts</Text>
              {selectedTopic.keyFacts.map((fact) => (
                <Text key={fact} style={styles.readerFact}>
                  • {fact}
                </Text>
              ))}
            </View>
          ) : null}
        </ScrollView>
      </View>
    );
  }

  if (view === 'article' && selectedArticle) {
    return (
      <View style={styles.container}>
        <View style={styles.hero}>
          <TouchableOpacity onPress={() => setView('overview')}>
            <Text style={styles.backText}>Back to Library</Text>
          </TouchableOpacity>
          <Text style={styles.title}>{selectedArticle.title}</Text>
          <Text style={styles.subtitle}>{selectedArticle.source}</Text>
        </View>

        <ScrollView contentContainerStyle={styles.readerContent}>
          <View style={styles.readerCard}>
            <Text style={styles.readerBody}>{formatReadableText(selectedArticle.content ?? selectedArticle.summary)}</Text>
          </View>
        </ScrollView>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <View style={styles.hero}>
        <Text style={styles.eyebrow}>Library</Text>
        <Text style={styles.title}>Your saved study materials</Text>
        <Text style={styles.subtitle}>
          Downloaded CXC subjects, saved packs, and uploaded reading live here. Open any saved topic and read it offline.
        </Text>
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={handleRefresh} tintColor="#e94560" />}
      >
        <View style={styles.sectionHeader}>
          <View style={{ flex: 1 }}>
            <Text style={styles.sectionTitle}>My sources</Text>
            <Text style={styles.sectionText}>Upload your own notes, PDFs, and documents so they are ready for study later.</Text>
            {uploadError ? <Text style={styles.uploadError}>{uploadError}</Text> : null}
          </View>
          <TouchableOpacity style={styles.primaryBtn} onPress={handleUploadSource} disabled={uploading}>
            {uploading ? <ActivityIndicator color="#ffffff" /> : <Text style={styles.primaryBtnText}>Upload</Text>}
          </TouchableOpacity>
        </View>

        <Text style={styles.sectionTitle}>Subject Library</Text>
        <Text style={styles.sectionText}>Subjects downloaded from Explore are stored here and used automatically during offline study and chat.</Text>
        {cxcPacks.length === 0 ? <Text style={styles.emptyText}>No downloaded subject packs yet. Open Explore to preview and download one.</Text> : null}
        {cxcPacks.map((pack) => (
          <View key={pack.id} style={styles.card}>
            <TouchableOpacity style={styles.cardMain} onPress={() => handleOpenPack(pack)}>
              <Text style={styles.cardTitle}>
                {getPackIcon(pack.id)} {pack.label}
              </Text>
              <Text style={styles.cardMeta}>
                {pack.topics.length} topics saved • Downloaded {formatSavedDate(pack.downloadedAt)}
              </Text>
            </TouchableOpacity>
            <View style={styles.cardActions}>
              <TouchableOpacity style={styles.readBtn} onPress={() => handleOpenPack(pack)}>
                <Text style={styles.readBtnText}>Read</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.secondaryBtn} onPress={() => handleRemovePack(pack.id)}>
                <Text style={styles.secondaryBtnText}>Remove</Text>
              </TouchableOpacity>
            </View>
          </View>
        ))}

        <Text style={styles.sectionTitle}>Saved packs</Text>
        {subjectPacks.length === 0 ? <Text style={styles.emptyText}>No other downloaded subject packs yet. Open Explore to preview and download one.</Text> : null}
        {subjectPacks.map((pack) => (
          <View key={pack.id} style={styles.card}>
            <TouchableOpacity style={styles.cardMain} onPress={() => handleOpenPack(pack)}>
              <Text style={styles.cardTitle}>
                {getPackIcon(pack.id)} {pack.label}
              </Text>
              <Text style={styles.cardMeta}>
                {pack.topics.length} topics saved • Downloaded {formatSavedDate(pack.downloadedAt)}
              </Text>
            </TouchableOpacity>
            <View style={styles.cardActions}>
              <TouchableOpacity style={styles.readBtn} onPress={() => handleOpenPack(pack)}>
                <Text style={styles.readBtnText}>Read</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.secondaryBtn} onPress={() => handleRemovePack(pack.id)}>
                <Text style={styles.secondaryBtnText}>Remove</Text>
              </TouchableOpacity>
            </View>
          </View>
        ))}

        <Text style={styles.sectionTitle}>Uploaded documents</Text>
        {uploadedArticles.length === 0 ? <Text style={styles.emptyText}>No uploaded files yet.</Text> : null}
        {uploadedArticles.map((article) => (
          <View key={article.id} style={styles.card}>
            <TouchableOpacity
              style={styles.cardMain}
              onPress={() => {
                setSelectedArticle(article);
                setView('article');
              }}
            >
              <Text style={styles.cardTitle}>{article.title}</Text>
              <Text style={styles.cardMeta}>{article.summary}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.secondaryBtn} onPress={() => handleRemoveArticle(article.id)}>
              <Text style={styles.secondaryBtnText}>Remove</Text>
            </TouchableOpacity>
          </View>
        ))}
      </ScrollView>
    </View>
  );
}
