import React, { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { FlatList, KeyboardAvoidingView, Platform, Share, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAppTheme } from '../lib/themeEngine';

const DICTIONARY_DATA = require('../assets/dictionary.json') as Record<string, string>;

type DictionaryItem = {
  word: string;
  meaning: string;
  letter: string;
  searchWord: string;
  searchMeaning: string;
};

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
const SEARCH_LIMIT = 100;
const KEYBOARD_OFFSET = Platform.select({ ios: 0, android: 0, default: 0 });

const ALL_WORDS: DictionaryItem[] = Object.entries(DICTIONARY_DATA)
  .map(([word, meaning]) => ({
    word,
    meaning,
    letter: word.charAt(0).toUpperCase(),
    searchWord: word.toLowerCase(),
    searchMeaning: meaning.toLowerCase(),
  }))
  .sort((a, b) => a.word.localeCompare(b.word));

const WORDS_BY_LETTER = new Map<string, DictionaryItem[]>(
  ALPHABET.map((letter) => [letter, ALL_WORDS.filter((item) => item.letter === letter)])
);

function getSearchResults(normalizedQuery: string) {
  if (!normalizedQuery) {
    return [];
  }

  const exactMatches: DictionaryItem[] = [];
  const prefixMatches: DictionaryItem[] = [];
  const wordMatches: DictionaryItem[] = [];
  const meaningMatches: DictionaryItem[] = [];

  for (const item of ALL_WORDS) {
    if (item.searchWord === normalizedQuery) {
      exactMatches.push(item);
      continue;
    }

    if (item.searchWord.startsWith(normalizedQuery)) {
      prefixMatches.push(item);
      continue;
    }

    if (item.searchWord.includes(normalizedQuery)) {
      wordMatches.push(item);
      continue;
    }

    if (item.searchMeaning.includes(normalizedQuery)) {
      meaningMatches.push(item);
    }
  }

  return [...exactMatches, ...prefixMatches, ...wordMatches, ...meaningMatches].slice(0, SEARCH_LIMIT);
}

function formatMeaningPreview(meaning: string) {
  return meaning.replace(/\s+/g, ' ').trim();
}

function DictionaryRow({
  item,
  active,
  onPress,
  styles,
}: {
  item: DictionaryItem;
  active: boolean;
  onPress: (item: DictionaryItem) => void;
  styles: any;
}) {
  return (
    <TouchableOpacity style={[styles.wordCard, active && styles.wordCardActive]} onPress={() => onPress(item)}>
      <View style={styles.wordCardHeader}>
        <Text style={styles.wordCardWord}>{item.word}</Text>
        <Text style={styles.wordCardBadge}>{item.letter}</Text>
      </View>
      <Text style={styles.wordCardMeaning} numberOfLines={2}>
        {formatMeaningPreview(item.meaning)}
      </Text>
    </TouchableOpacity>
  );
}

export default function DictionaryScreen() {
  const { colors } = useAppTheme();
  const [query, setQuery] = useState('');
  const [selectedEntry, setSelectedEntry] = useState<DictionaryItem | null>(null);
  const [activeLetter, setActiveLetter] = useState('A');
  const [searchOpen, setSearchOpen] = useState(false);
  const [recentWords, setRecentWords] = useState<DictionaryItem[]>([]);
  const [copyFeedback, setCopyFeedback] = useState('');
  const deferredQuery = useDeferredValue(query);
  const normalizedQuery = deferredQuery.trim().toLowerCase();
  const isSearching = normalizedQuery.length > 0;

  const browseWords = isSearching
    ? getSearchResults(normalizedQuery)
    : WORDS_BY_LETTER.get(activeLetter) ?? [];
  const visibleWords = browseWords;

  const styles = useMemo(() => StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.bgPrimary },
    fixedHeader: {
      paddingHorizontal: 18,
      paddingTop: 16,
      paddingBottom: 14,
      backgroundColor: colors.cardBg,
      borderBottomWidth: 1,
      borderBottomColor: colors.borderDefault,
    },
    headerRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 },
    heroCopy: { flex: 1, paddingRight: 8 },
    eyebrow: { color: colors.accentPrimary, fontSize: 11, fontWeight: '800', letterSpacing: 1.6, textTransform: 'uppercase' },
    heroTitle: { color: colors.textPrimary, fontSize: 26, fontWeight: '800', marginTop: 6 },
    heroText: { color: colors.textSecondary, fontSize: 14, lineHeight: 21, marginTop: 8 },
    searchToggle: {
      backgroundColor: colors.cardBg,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: colors.borderSecondary,
      paddingHorizontal: 14,
      paddingVertical: 12,
      marginTop: 4,
    },
    searchToggleText: { color: colors.textPrimary, fontSize: 13, fontWeight: '700' },
    searchRow: { flexDirection: 'row', gap: 10, marginTop: 14 },
    input: {
      flex: 1,
      backgroundColor: colors.cardBg,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: colors.borderDefault,
      color: colors.textPrimary,
      fontSize: 15,
      paddingHorizontal: 16,
      paddingVertical: 14,
    },
    clearBtn: {
      backgroundColor: colors.cardBg,
      borderRadius: 14,
      paddingHorizontal: 16,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1,
      borderColor: colors.borderDefault,
    },
    clearBtnText: { color: '#ffffff', fontSize: 13, fontWeight: '700' },
    alphabetRail: {
      maxHeight: 46,
      backgroundColor: colors.bgPrimary,
      borderBottomWidth: 1,
      borderBottomColor: colors.borderDefault,
    },
    alphabetContent: { paddingHorizontal: 12, paddingVertical: 8, gap: 6 },
    letterChip: {
      width: 32,
      height: 32,
      borderRadius: 10,
      backgroundColor: colors.cardBg,
      borderWidth: 1,
      borderColor: colors.borderDefault,
      alignItems: 'center',
      justifyContent: 'center',
    },
    letterChipActive: { backgroundColor: colors.accentPrimary, borderColor: colors.accentPrimary },
    letterChipDisabled: { opacity: 0.35 },
    letterChipText: { color: colors.textSecondary, fontSize: 11, fontWeight: '700' },
    letterChipTextActive: { color: colors.textPrimary },
    summaryRow: { flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 10, flexWrap: 'wrap' },
    summaryPill: {
      borderRadius: 999,
      paddingHorizontal: 12,
      paddingVertical: 7,
      backgroundColor: colors.cardBg,
      borderWidth: 1,
      borderColor: colors.borderSecondary,
    },
    summaryPillText: { color: colors.textSecondary, fontSize: 12, fontWeight: '700' },
    featuredCard: {
      marginHorizontal: 16,
      marginBottom: 10,
      backgroundColor: colors.cardBg,
      borderRadius: 18,
      borderWidth: 1,
      borderColor: colors.borderSecondary,
      padding: 16,
    },
    featuredHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
    featuredLabel: { color: colors.accentPrimary, fontSize: 11, fontWeight: '800', letterSpacing: 1.2, textTransform: 'uppercase' },
    featuredMeta: { color: colors.textTertiary, fontSize: 12, fontWeight: '700' },
    featuredWord: { color: colors.textPrimary, fontSize: 24, fontWeight: '800' },
    featuredMeaning: { color: colors.textSecondary, fontSize: 15, lineHeight: 23, marginTop: 12 },
    featuredActions: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 14, flexWrap: 'wrap' },
    copyBtn: { borderRadius: 12, backgroundColor: colors.cardBg, borderWidth: 1, borderColor: colors.borderSecondary, paddingHorizontal: 14, paddingVertical: 10 },
    copyBtnText: { color: colors.textPrimary, fontSize: 12, fontWeight: '700' },
    copyFeedback: { color: colors.textTertiary, fontSize: 12, fontWeight: '700' },
    infoCard: {
      marginHorizontal: 16,
      marginBottom: 10,
      backgroundColor: colors.cardBg,
      borderRadius: 18,
      borderWidth: 1,
      borderColor: colors.borderDefault,
      padding: 16,
    },
    infoTitle: { color: colors.textPrimary, fontSize: 15, fontWeight: '700' },
    infoText: { color: colors.textTertiary, fontSize: 13, lineHeight: 20, marginTop: 6 },
    recentSection: { marginBottom: 10 },
    recentTitle: { color: colors.textPrimary, fontSize: 14, fontWeight: '700', marginHorizontal: 16, marginBottom: 10 },
    recentContent: { paddingHorizontal: 16, gap: 8 },
    recentChip: { borderRadius: 999, paddingHorizontal: 12, paddingVertical: 9, backgroundColor: colors.cardBg, borderWidth: 1, borderColor: colors.borderSecondary },
    recentChipActive: { backgroundColor: colors.cardBg, borderColor: colors.accentPrimary },
    recentChipText: { color: colors.textSecondary, fontSize: 12, fontWeight: '700' },
    recentChipTextActive: { color: colors.textPrimary },
    listContent: { paddingBottom: 32, gap: 10 },
    wordCard: {
      marginHorizontal: 16,
      backgroundColor: colors.cardBg,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: colors.borderDefault,
      padding: 16,
    },
    wordCardActive: { borderColor: colors.accentPrimary, backgroundColor: colors.cardBg },
    wordCardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
    wordCardWord: { color: colors.textPrimary, fontSize: 17, fontWeight: '800' },
    wordCardBadge: { color: colors.accentPrimary, fontSize: 12, fontWeight: '700' },
    wordCardMeaning: { color: colors.textSecondary, fontSize: 14, lineHeight: 21 },
    emptyState: { paddingHorizontal: 24, paddingVertical: 40, alignItems: 'center' },
    emptyTitle: { color: '#ffffff', fontSize: 18, fontWeight: '700' },
    emptyText: { color: colors.textTertiary, fontSize: 13, lineHeight: 20, marginTop: 8, textAlign: 'center' },
  }), [colors]);

  useEffect(() => {
    if (isSearching) {
      setSearchOpen(true);
    }
  }, [isSearching]);

  useEffect(() => {
    if (visibleWords.length === 0) {
      setSelectedEntry(null);
      return;
    }

    setSelectedEntry((current) => {
      if (current && visibleWords.some((item) => item.word === current.word)) {
        return current;
      }

      return visibleWords[0];
    });
  }, [visibleWords]);

  useEffect(() => {
    if (!selectedEntry) {
      return;
    }

    setRecentWords((current) => [
      selectedEntry,
      ...current.filter((item) => item.word !== selectedEntry.word),
    ].slice(0, 8));
  }, [selectedEntry]);

  const selectedMeaning = selectedEntry ? formatMeaningPreview(selectedEntry.meaning) : '';
  const activeLetterCount = browseWords.length;

  const handleCopyDefinition = async () => {
    if (!selectedEntry) {
      return;
    }

    const text = `${selectedEntry.word}: ${selectedMeaning}`;

    try {
      const clipboard = globalThis.navigator?.clipboard;
      if (clipboard?.writeText) {
        await clipboard.writeText(text);
        setCopyFeedback('Copied');
        return;
      }
    } catch {}

    try {
      await Share.share({
        title: selectedEntry.word,
        message: text,
      });
      setCopyFeedback('Shared');
    } catch {
      setCopyFeedback('Unavailable');
    }
  };

  useEffect(() => {
    if (!copyFeedback) return;
    const timeout = setTimeout(() => setCopyFeedback(''), 1800);
    return () => clearTimeout(timeout);
  }, [copyFeedback]);

  return (
    <SafeAreaView style={styles.container} edges={['bottom']}>
      <KeyboardAvoidingView style={styles.container} behavior="padding" keyboardVerticalOffset={KEYBOARD_OFFSET}>
        <FlatList
          data={visibleWords}
          keyExtractor={(item) => item.word}
          renderItem={({ item }) => (
            <DictionaryRow
              item={item}
              active={selectedEntry?.word === item.word}
              onPress={setSelectedEntry}
              styles={styles}
            />
          )}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.listContent}
          ListHeaderComponent={
            <>
            <View style={styles.fixedHeader}>
              <View style={styles.headerRow}>
                <View style={styles.heroCopy}>
                  <Text style={styles.eyebrow}>Dictionary</Text>
                  <Text style={styles.heroTitle}>Find words fast</Text>
                  <Text style={styles.heroText}>
                    Search by word or meaning, or browse the dictionary one letter at a time.
                  </Text>
                </View>
                <TouchableOpacity style={styles.searchToggle} onPress={() => setSearchOpen((current) => !current)}>
                  <Text style={styles.searchToggleText}>{searchOpen ? 'Hide Search' : 'Search'}</Text>
                </TouchableOpacity>
              </View>

              {searchOpen ? (
                <View style={styles.searchRow}>
                  <TextInput
                    style={styles.input}
                    value={query}
                    onChangeText={setQuery}
                    placeholder="Search a word or meaning..."
                    placeholderTextColor="#8f96ad"
                    returnKeyType="search"
                    autoCorrect={false}
                    autoCapitalize="none"
                  />
                  {query ? (
                    <TouchableOpacity
                      style={styles.clearBtn}
                      onPress={() => {
                        setQuery('');
                      }}
                    >
                      <Text style={styles.clearBtnText}>Clear</Text>
                    </TouchableOpacity>
                  ) : null}
                </View>
              ) : null}
            </View>

            {!isSearching ? (
              <FlatList
                horizontal
                data={ALPHABET}
                keyExtractor={(item) => item}
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.alphabetContent}
                style={styles.alphabetRail}
                renderItem={({ item: letter }) => {
                  const hasWords = (WORDS_BY_LETTER.get(letter) ?? []).length > 0;
                  return (
                    <TouchableOpacity
                      style={[
                        styles.letterChip,
                        activeLetter === letter && styles.letterChipActive,
                        !hasWords && styles.letterChipDisabled,
                      ]}
                      onPress={() => {
                        if (!hasWords) return;
                        setActiveLetter(letter);
                      }}
                      disabled={!hasWords}
                    >
                      <Text style={[styles.letterChipText, activeLetter === letter && styles.letterChipTextActive]}>
                        {letter}
                      </Text>
                    </TouchableOpacity>
                  );
                }}
              />
            ) : null}

            <View style={styles.summaryRow}>
              <View style={styles.summaryPill}>
                <Text style={styles.summaryPillText}>{ALL_WORDS.length} total words</Text>
              </View>
              <View style={styles.summaryPill}>
                <Text style={styles.summaryPillText}>
                  {isSearching
                    ? `${visibleWords.length} result${visibleWords.length === 1 ? '' : 's'}`
                    : `${activeLetterCount} in ${activeLetter}`}
                </Text>
              </View>
            </View>

            {selectedEntry ? (
              <View style={styles.featuredCard}>
                <View style={styles.featuredHeader}>
                  <Text style={styles.featuredLabel}>{isSearching ? 'Best Match' : 'Selected Word'}</Text>
                  <Text style={styles.featuredMeta}>{selectedEntry.letter}</Text>
                </View>
                <Text style={styles.featuredWord}>{selectedEntry.word}</Text>
                <Text style={styles.featuredMeaning}>{selectedMeaning}</Text>
                <View style={styles.featuredActions}>
                  <TouchableOpacity style={styles.copyBtn} onPress={handleCopyDefinition}>
                    <Text style={styles.copyBtnText}>Copy Definition</Text>
                  </TouchableOpacity>
                  {copyFeedback ? <Text style={styles.copyFeedback}>{copyFeedback}</Text> : null}
                </View>
              </View>
            ) : (
              <View style={styles.infoCard}>
                <Text style={styles.infoTitle}>{isSearching ? 'Search results' : `Browsing ${activeLetter}`}</Text>
                <Text style={styles.infoText}>
                  {isSearching
                    ? `No results matched "${query.trim()}". Try another spelling or a shorter phrase.`
                    : `Showing only words that begin with ${activeLetter}.`}
                </Text>
              </View>
            )}

            {recentWords.length > 0 ? (
              <View style={styles.recentSection}>
                <Text style={styles.recentTitle}>Recently Viewed</Text>
                <FlatList
                  horizontal
                  data={recentWords}
                  keyExtractor={(item) => item.word}
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.recentContent}
                  renderItem={({ item }) => (
                    <TouchableOpacity
                      style={[
                        styles.recentChip,
                        selectedEntry?.word === item.word && styles.recentChipActive,
                      ]}
                      onPress={() => setSelectedEntry(item)}
                    >
                      <Text
                        style={[
                          styles.recentChipText,
                          selectedEntry?.word === item.word && styles.recentChipTextActive,
                        ]}
                      >
                        {item.word}
                      </Text>
                    </TouchableOpacity>
                  )}
                />
              </View>
            ) : null}
            </>
          }
          ListEmptyComponent={
            <View style={styles.emptyState}>
              <Text style={styles.emptyTitle}>No matches found</Text>
              <Text style={styles.emptyText}>Try another spelling or a simpler search word.</Text>
            </View>
          }
        />
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
