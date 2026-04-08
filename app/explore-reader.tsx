import { router, useLocalSearchParams } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { CXC_SUBJECTS, getCxcSubjectById } from '../lib/cxcSubjects';
import { getStoredSubjectPacks, type SubjectPack } from '../lib/offlineContent';
import { fetchPocketScholarTopic, type PocketScholarSection, type PocketScholarTopicContent } from '../lib/pocketScholar';
import { SUBJECT_PACK_DEFINITIONS, getSubjectCatalogById } from '../lib/subjectPacks';

type ReaderState =
  | { status: 'loading' }
  | { status: 'ready'; content: PocketScholarTopicContent; note?: string }
  | { status: 'error'; content: PocketScholarTopicContent; note: string };

function normalizeParagraphs(text: string) {
  return text
    .replace(/\r/g, '\n')
    .split(/\n{2,}/)
    .map((paragraph) => paragraph.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

function makeTopicFallback(topic: string, subject: string): PocketScholarTopicContent {
  const summary = `${topic} is a key idea in ${subject}. This reader view presents the topic as a focused lesson, with clear explanation, study guidance, and practical review steps.`;
  const sections: PocketScholarSection[] = [
    {
      heading: 'What this means',
      content: `${topic} belongs within ${subject} and should be understood as more than a short definition. This section explains the core meaning and how the topic connects to the wider subject.`,
    },
    {
      heading: 'How it works',
      content: `To make ${topic} easier to remember, look for the main idea, the process behind it, and the reason it matters. That kind of structured understanding makes revision more useful than memorizing isolated terms.`,
    },
    {
      heading: 'Study with purpose',
      content: `A practical way to review ${topic} is to explain it in your own words, compare it with a related idea, and then test yourself on the most important points. This turns the topic into a short chapter rather than a single note.`,
    },
  ];
  const keyFacts = [
    `${topic} appears inside ${subject} and is best learned through meaning and examples.`,
    `${topic} becomes easier to recall when you connect it to its purpose within the subject.`,
    'Read each section slowly, then restate the main ideas to strengthen memory.',
  ];

  return {
    topic,
    subject,
    summary,
    sections,
    keyFacts,
    sources: [],
    fullText: [summary, ...sections.map((section) => `${section.heading}\n${section.content}`), `Key facts\n${keyFacts.join('\n')}`].join('\n\n'),
  };
}

function makeSubjectFallback(subjectLabel: string, topics: string[]): PocketScholarTopicContent {
  const summary = `${subjectLabel} brings together connected ideas that students build over time. This reader view is organized like a concise course introduction, moving from foundation to application in a calm, readable format.`;
  const chapterTopics = topics.slice(0, 4);
  const sections: PocketScholarSection[] = [
    {
      heading: 'Chapter 1: Core ideas',
      content: `${chapterTopics[0] ?? 'This subject'} introduces the main study focus. Start by understanding the most important terms and how they shape the subject overall.`,
    },
    {
      heading: 'Chapter 2: Connected concepts',
      content: `${chapterTopics[1] ?? 'Next'} explores related concepts and shows why the subject matters in practice. Learning the links between topics helps revision feel more like a story.`,
    },
    {
      heading: 'Chapter 3: Revision practice',
      content: `${chapterTopics[2] ?? 'Then'} focus on key facts, common examples, and the practical steps students use to remember the material.`,
    },
  ];
  const keyFacts = [
    `${subjectLabel} is best learned by connecting ideas across chapters.`,
    `Strong revision uses explanation, examples, and testing, not just memorization.`,
    'This reader is written to feel like a short lesson rather than a set of notes.',
  ];

  return {
    topic: subjectLabel,
    subject: subjectLabel,
    summary,
    sections,
    keyFacts,
    sources: [],
    fullText: [summary, ...sections.map((section) => `${section.heading}\n${section.content}`), `Key facts\n${keyFacts.join('\n')}`].join('\n\n'),
  };
}

function buildTopicContentFromPack(pack: SubjectPack | null, topic: string, subject: string) {
  const savedTopic = pack?.topics.find((item) => item.title === topic);
  if (!savedTopic) {
    return null;
  }

  return {
    topic: savedTopic.title,
    subject,
    summary: savedTopic.summary,
    sections: savedTopic.sections,
    keyFacts: savedTopic.keyFacts,
    sources: savedTopic.sources,
    fullText: savedTopic.fullText,
  } satisfies PocketScholarTopicContent;
}

function buildSubjectContentFromPack(pack: SubjectPack | null, subjectLabel: string) {
  if (!pack || pack.topics.length === 0) {
    return null;
  }

  const summary =
    pack.topics[0]?.summary ||
    `${subjectLabel} is presented here as a connected reader built from the saved offline pack content. The content is organized into short chapters so you can study the subject like a course.`;

  const sections = pack.topics.slice(0, 6).map((topic, index) => ({
    heading: `Chapter ${index + 1}: ${topic.title}`,
    content:
      topic.summary ||
      topic.sections[0]?.content ||
      topic.fullText ||
      `${topic.title} is an important chapter in ${subjectLabel}. Review the main ideas, facts, and examples to make the concept stick.`,
  }));

  const keyFacts = [
    `${subjectLabel} has ${pack.topics.length} saved topic${pack.topics.length === 1 ? '' : 's'} in this pack.`,
    ...pack.topics
      .flatMap((topic) => topic.keyFacts)
      .filter((fact) => fact.length > 20)
      .slice(0, 4),
  ];

  return {
    topic: subjectLabel,
    subject: subjectLabel,
    summary,
    sections,
    keyFacts,
    sources: pack.topics.flatMap((topic) => topic.sources).filter(Boolean).slice(0, 8),
    fullText: [summary, ...sections.map((section) => `${section.heading}\n${section.content}`), `Key facts\n${keyFacts.join('\n')}`].join('\n\n'),
  } satisfies PocketScholarTopicContent;
}

async function buildLiveSubjectContent(subjectLabel: string, topics: string[]) {
  const selectedTopics = topics.slice(0, 4);
  const settled = await Promise.allSettled(
    selectedTopics.map((topic) => fetchPocketScholarTopic(topic, subjectLabel, { depth: 'extended' }))
  );
  const successful = settled.flatMap((result) => (result.status === 'fulfilled' ? [result.value] : []));

  if (successful.length === 0) {
    throw new Error('No live subject chapters were available.');
  }

  const summary =
    successful[0]?.summary ||
    `${subjectLabel} is explored through a small set of representative chapters drawn from this subject.`;
  const sections = successful.map((chapter, index) => ({
    heading: `Chapter ${index + 1}: ${chapter.topic}`,
    content: chapter.summary || chapter.sections[0]?.content || chapter.fullText,
  }));
  const keyFacts = successful
    .flatMap((chapter) => chapter.keyFacts)
    .filter((fact) => fact.length > 20)
    .slice(0, 5);
  const sources = successful.flatMap((chapter) => chapter.sources).filter(Boolean).slice(0, 10);

  return {
    topic: subjectLabel,
    subject: subjectLabel,
    summary,
    sections,
    keyFacts: keyFacts.length > 0 ? keyFacts : [`${subjectLabel} is made up of connected chapters that support one another during revision.`],
    sources,
    fullText: [summary, ...sections.map((section) => `${section.heading}\n${section.content}`), keyFacts.join('\n')].join('\n\n'),
  } satisfies PocketScholarTopicContent;
}

export default function ExploreReaderScreen() {
  const params = useLocalSearchParams<{
    mode?: string;
    topic?: string;
    subject?: string;
    packId?: string;
    subjectId?: string;
  }>();
  const [readerState, setReaderState] = useState<ReaderState>({ status: 'loading' });

  const screenTitle = useMemo(() => {
    if (typeof params.topic === 'string' && params.topic.trim()) {
      return params.topic.trim();
    }
    if (typeof params.subject === 'string' && params.subject.trim()) {
      return params.subject.trim();
    }
    return 'Reader';
  }, [params.subject, params.topic]);

  useEffect(() => {
    let active = true;

    const loadReader = async () => {
      setReaderState({ status: 'loading' });

      const mode = params.mode === 'subject' ? 'subject' : 'topic';
      const storedPacks = await getStoredSubjectPacks();

      if (mode === 'subject') {
        const subjectId = typeof params.subjectId === 'string' ? params.subjectId : '';
        const subjectDefinition = getCxcSubjectById(subjectId) ?? CXC_SUBJECTS.find((item) => item.label === params.subject) ?? null;
        const subjectLabel = subjectDefinition?.label || (typeof params.subject === 'string' ? params.subject : '').trim();
        const topics = subjectDefinition?.topics ?? [];
        const storedPack = subjectId ? storedPacks.find((pack) => pack.id === subjectId) ?? null : null;

        if (!subjectLabel) {
          throw new Error('Subject reader details were missing.');
        }

        const savedContent = buildSubjectContentFromPack(storedPack, subjectLabel);
        if (savedContent) {
          if (active) {
            setReaderState({ status: 'ready', content: savedContent, note: 'Built from saved offline pack content.' });
          }
          return;
        }

        try {
          const liveContent = await buildLiveSubjectContent(subjectLabel, topics);
          if (active) {
            setReaderState({ status: 'ready', content: liveContent, note: 'Built from live topic chapters for this subject.' });
          }
          return;
        } catch (error) {
          if (active) {
            setReaderState({
              status: 'error',
              content: makeSubjectFallback(subjectLabel, topics),
              note: error instanceof Error && error.message ? error.message : 'A live subject reader could not be built.',
            });
          }
          return;
        }
      }

      const topic = (typeof params.topic === 'string' ? params.topic : '').trim();
      const packId = typeof params.packId === 'string' ? params.packId : '';
      const packDefinition = SUBJECT_PACK_DEFINITIONS.find((item) => item.id === packId) ?? null;
      const subject =
        (typeof params.subject === 'string' ? params.subject : '').trim() ||
        (packDefinition ? getSubjectCatalogById(packDefinition.baseId)?.label ?? packDefinition.label.replace(/\s+Advanced$/i, '') : '');
      const storedPack = packId ? storedPacks.find((pack) => pack.id === packId) ?? null : null;

      if (!topic || !subject) {
        throw new Error('Topic reader details were missing.');
      }

      const savedContent = buildTopicContentFromPack(storedPack, topic, subject);
      if (savedContent) {
        if (active) {
          setReaderState({ status: 'ready', content: savedContent, note: 'Opened from saved offline pack content.' });
        }
        return;
      }

      try {
        const liveContent = await fetchPocketScholarTopic(topic, subject, { depth: 'extended' });
        if (active) {
          setReaderState({ status: 'ready', content: liveContent, note: 'Opened from live PocketScholar content.' });
        }
      } catch (error) {
        if (active) {
          setReaderState({
            status: 'error',
            content: makeTopicFallback(topic, subject),
            note: error instanceof Error && error.message ? error.message : 'Live reader content could not be loaded.',
          });
        }
      }
    };

    loadReader().catch((error) => {
      if (!active) {
        return;
      }

      const topic = (typeof params.topic === 'string' ? params.topic : '').trim();
      const subject = (typeof params.subject === 'string' ? params.subject : '').trim();
      const fallback =
        params.mode === 'subject'
          ? makeSubjectFallback(subject || 'Subject', [])
          : makeTopicFallback(topic || 'Topic', subject || 'Study subject');

      setReaderState({
        status: 'error',
        content: fallback,
        note: error instanceof Error && error.message ? error.message : 'The reader could not be opened.',
      });
    });

    return () => {
      active = false;
    };
  }, [params.mode, params.packId, params.subject, params.subjectId, params.topic]);

  const content = readerState.status === 'loading' ? null : readerState.content;

  return (
    <SafeAreaView style={styles.container} edges={['bottom']}>
      <View style={styles.stickyHeader}>
        <TouchableOpacity style={styles.backButton} onPress={() => router.back()}>
          <Text style={styles.backButtonText}>Back</Text>
        </TouchableOpacity>
        <Text style={styles.stickyTitle} numberOfLines={1}>
          {screenTitle}
        </Text>
      </View>

      {readerState.status === 'loading' ? (
        <View style={styles.loadingWrap}>
          <ActivityIndicator color="#ffffff" />
          <Text style={styles.loadingText}>Opening reader...</Text>
        </View>
      ) : (
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.scrollHeaderSpacer} />

          {readerState.note ? (
            <View style={[styles.noticeCard, readerState.status === 'error' && styles.noticeCardWarning]}>
              <Text style={styles.noticeText}>
                {readerState.status === 'error' ? 'Showing a readable fallback. ' : ''}
                {readerState.note}
              </Text>
            </View>
          ) : null}

          {content ? (
            <>
              <View style={styles.heroBlock}>
                <Text style={styles.subjectLabel}>{content.subject}</Text>
                <Text style={styles.pageTitle}>{content.topic}</Text>
                {normalizeParagraphs(content.summary).map((paragraph, index) => (
                  <Text key={`${content.topic}-summary-${index}`} style={styles.summaryParagraph}>
                    {paragraph}
                  </Text>
                ))}
              </View>

              {content.sections.map((section) => (
                <View key={`${content.topic}-${section.heading}`} style={styles.chapterBlock}>
                  <Text style={styles.chapterTitle}>{section.heading}</Text>
                  {normalizeParagraphs(section.content).map((paragraph, index) => (
                    <Text key={`${section.heading}-${index}`} style={styles.chapterParagraph}>
                      {paragraph}
                    </Text>
                  ))}
                </View>
              ))}

              {content.keyFacts.length > 0 ? (
                <View style={styles.factsCard}>
                  <Text style={styles.factsTitle}>Key Facts</Text>
                  {content.keyFacts.map((fact, index) => (
                    <Text key={`${fact}-${index}`} style={styles.factParagraph}>
                      {fact}
                    </Text>
                  ))}
                </View>
              ) : null}

              {content.sources.length > 0 ? (
                <View style={styles.sourcesBlock}>
                  <Text style={styles.sourcesTitle}>Sources</Text>
                  {content.sources.map((source, index) => (
                    <Text key={`${source}-${index}`} style={styles.sourceText}>
                      {source}
                    </Text>
                  ))}
                </View>
              ) : null}
            </>
          ) : null}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0d0d1a',
  },
  stickyHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#1e1e3a',
    backgroundColor: '#0d0d1a',
  },
  backButton: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#2b3555',
    backgroundColor: '#12182f',
  },
  backButtonText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '700',
  },
  stickyTitle: {
    flex: 1,
    color: '#d9def2',
    fontSize: 15,
    fontWeight: '700',
  },
  loadingWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    paddingHorizontal: 24,
  },
  loadingText: {
    color: '#c9d0e8',
    fontSize: 15,
    lineHeight: 24,
    textAlign: 'center',
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 20,
    paddingBottom: 40,
  },
  scrollHeaderSpacer: {
    height: 18,
  },
  noticeCard: {
    marginBottom: 18,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#223156',
    backgroundColor: '#11162a',
  },
  noticeCardWarning: {
    borderColor: '#5f4630',
    backgroundColor: '#1a1716',
  },
  noticeText: {
    color: '#aeb8d8',
    fontSize: 12,
    lineHeight: 18,
  },
  heroBlock: {
    marginBottom: 22,
  },
  subjectLabel: {
    color: '#8f96ad',
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 1.1,
    textTransform: 'uppercase',
    marginBottom: 10,
  },
  pageTitle: {
    color: '#ffffff',
    fontSize: 32,
    lineHeight: 38,
    fontWeight: '800',
    marginBottom: 18,
  },
  summaryParagraph: {
    color: '#f5f7ff',
    fontSize: 16,
    lineHeight: 26,
    marginBottom: 14,
  },
  chapterBlock: {
    marginBottom: 22,
  },
  chapterTitle: {
    color: '#ffffff',
    fontSize: 18,
    lineHeight: 26,
    fontWeight: '800',
    marginBottom: 12,
  },
  chapterParagraph: {
    color: '#f5f7ff',
    fontSize: 16,
    lineHeight: 26,
    marginBottom: 14,
  },
  factsCard: {
    marginTop: 6,
    marginBottom: 20,
    paddingHorizontal: 16,
    paddingVertical: 16,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#32476d',
    backgroundColor: '#172038',
  },
  factsTitle: {
    color: '#ffffff',
    fontSize: 17,
    lineHeight: 24,
    fontWeight: '800',
    marginBottom: 10,
  },
  factParagraph: {
    color: '#edf2ff',
    fontSize: 15,
    lineHeight: 25,
    marginBottom: 10,
  },
  sourcesBlock: {
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: '#1e1e3a',
  },
  sourcesTitle: {
    color: '#7f88a5',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    marginBottom: 8,
  },
  sourceText: {
    color: '#7f88a5',
    fontSize: 12,
    lineHeight: 18,
    marginBottom: 4,
  },
});
