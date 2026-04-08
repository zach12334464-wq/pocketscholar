import * as WebBrowser from 'expo-web-browser';
import React, { useState } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { saveEncyclopediaArticle } from '../lib/offlineContent';
import { fetchWikipediaArticle, searchAllWikipediaSources, searchWikipediaSource, type WikipediaSearchResult } from '../lib/wikipedia';

type SourceFilter = 'all' | 'wikipedia' | 'simple-wikipedia' | 'wikibooks';
const KEYBOARD_OFFSET = Platform.select({ ios: 0, android: 0, default: 0 });

export default function EncyclopediaScreen() {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<SourceFilter>('all');
  const [results, setResults] = useState<WikipediaSearchResult[]>([]);
  const [selectedArticle, setSelectedArticle] = useState<Awaited<ReturnType<typeof fetchWikipediaArticle>> | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSearch = async () => {
    if (!query.trim()) return;
    setLoading(true);
    setSelectedArticle(null);

    try {
      const items =
        filter === 'all' ? await searchAllWikipediaSources(query.trim()) : await searchWikipediaSource(filter, query.trim());
      setResults(items);
    } catch {
      Alert.alert('Search failed', 'I could not reach the encyclopedia source right now.');
    } finally {
      setLoading(false);
    }
  };

  const handleOpenArticle = async (item: WikipediaSearchResult) => {
    setLoading(true);
    try {
      const article = await fetchWikipediaArticle(item.title, item.sourceId);
      setSelectedArticle(article);
    } catch {
      Alert.alert('Could not open article', 'Please try another result or source.');
    } finally {
      setLoading(false);
    }
  };

  const handleSave = async () => {
    if (!selectedArticle) return;
    await saveEncyclopediaArticle({
      id: `${selectedArticle.sourceId}-${selectedArticle.title}-${Date.now()}`,
      title: selectedArticle.title,
      summary: selectedArticle.summary,
      content: selectedArticle.content,
      source: selectedArticle.source,
      sourceId: selectedArticle.sourceId,
      sourceType: 'encyclopedia',
      description: selectedArticle.description,
      url: selectedArticle.url,
      tags: [selectedArticle.source, selectedArticle.title],
      savedAt: new Date().toISOString(),
    });
    Alert.alert('Saved to Library', `${selectedArticle.title} is now available offline.`);
  };

  return (
    <KeyboardAvoidingView style={styles.container} behavior="padding" keyboardVerticalOffset={KEYBOARD_OFFSET}>
      <View style={styles.hero}>
        <Text style={styles.eyebrow}>Encyclopedia</Text>
        <Text style={styles.title}>Research From Real Sources</Text>
        <Text style={styles.subtitle}>
          Search Wikipedia, Simple Wikipedia, and Wikibooks, read the plain-text article extract, and save it for offline access.
        </Text>
      </View>

      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRow}>
          {[
            { id: 'all', label: 'All Sources' },
            { id: 'wikipedia', label: 'Wikipedia' },
            { id: 'simple-wikipedia', label: 'Simple Wikipedia' },
            { id: 'wikibooks', label: 'Wikibooks' },
          ].map((source) => (
            <TouchableOpacity key={source.id} style={[styles.filterChip, filter === source.id && styles.filterChipActive]} onPress={() => setFilter(source.id as SourceFilter)}>
              <Text style={[styles.filterChipText, filter === source.id && styles.filterChipTextActive]}>{source.label}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>

        <View style={styles.searchRow}>
          <TextInput
            style={styles.input}
            value={query}
            onChangeText={setQuery}
            onSubmitEditing={handleSearch}
            placeholder="Search encyclopedia sources..."
            placeholderTextColor="#6b7280"
          />
          <TouchableOpacity style={styles.primaryBtn} onPress={handleSearch}>
            <Text style={styles.primaryBtnText}>Search</Text>
          </TouchableOpacity>
        </View>

        {loading ? <ActivityIndicator color="#e94560" style={{ marginVertical: 12 }} /> : null}

        {results.map((item) => (
          <TouchableOpacity key={item.id} style={styles.resultCard} onPress={() => handleOpenArticle(item)}>
            <Text style={styles.resultSource}>{item.source}</Text>
            <Text style={styles.resultTitle}>{item.title}</Text>
            <Text style={styles.resultSnippet} numberOfLines={3}>{item.snippet}</Text>
          </TouchableOpacity>
        ))}

        {!loading && query.trim() && results.length === 0 ? <Text style={styles.emptyText}>No matching article was found from the selected sources.</Text> : null}

        {selectedArticle ? (
          <View style={styles.articleCard}>
            <View style={styles.articleHeader}>
              <View style={{ flex: 1 }}>
                <Text style={styles.articleSource}>{selectedArticle.source}</Text>
                <Text style={styles.articleTitle}>{selectedArticle.title}</Text>
                {selectedArticle.description ? <Text style={styles.articleMeta}>{selectedArticle.description}</Text> : null}
                <Text style={styles.articleUrl}>{selectedArticle.url}</Text>
              </View>
            </View>
            <View style={styles.actionRow}>
              <TouchableOpacity style={styles.secondaryBtn} onPress={() => WebBrowser.openBrowserAsync(selectedArticle.url)}>
                <Text style={styles.secondaryBtnText}>Open Source</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.primaryBtn} onPress={handleSave}>
                <Text style={styles.primaryBtnText}>Save</Text>
              </TouchableOpacity>
            </View>
            <Text style={styles.articleSectionLabel}>Real encyclopedia content</Text>
            <Text style={styles.articleBody}>{selectedArticle.content}</Text>
          </View>
        ) : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0d0d1a' },
  hero: { paddingHorizontal: 18, paddingTop: 16, paddingBottom: 16, backgroundColor: '#16213e', borderBottomWidth: 1, borderBottomColor: '#1e1e3a' },
  eyebrow: { color: '#22c55e', fontSize: 11, fontWeight: '800', letterSpacing: 1.5, textTransform: 'uppercase' },
  title: { color: '#ffffff', fontSize: 24, fontWeight: '800', marginTop: 6 },
  subtitle: { color: '#94a3b8', fontSize: 14, lineHeight: 21, marginTop: 8 },
  content: { padding: 16, paddingBottom: 36 },
  filterRow: { gap: 10, paddingBottom: 8 },
  filterChip: { borderRadius: 999, paddingHorizontal: 14, paddingVertical: 10, borderWidth: 1, borderColor: '#2a2a3a', backgroundColor: '#16213e' },
  filterChipActive: { backgroundColor: '#e94560', borderColor: '#e94560' },
  filterChipText: { color: '#94a3b8', fontSize: 13, fontWeight: '700' },
  filterChipTextActive: { color: '#ffffff' },
  searchRow: { flexDirection: 'row', gap: 10, marginTop: 14, marginBottom: 16 },
  input: { flex: 1, backgroundColor: '#16213e', color: '#ffffff', borderRadius: 14, paddingHorizontal: 14, paddingVertical: 13, fontSize: 14, borderWidth: 1, borderColor: '#1e1e3a' },
  primaryBtn: { backgroundColor: '#e94560', borderRadius: 12, paddingHorizontal: 18, paddingVertical: 12, alignItems: 'center', justifyContent: 'center' },
  primaryBtnText: { color: '#ffffff', fontSize: 13, fontWeight: '700' },
  secondaryBtn: { backgroundColor: '#16213e', borderRadius: 12, paddingHorizontal: 18, paddingVertical: 12, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#2a2a3a' },
  secondaryBtnText: { color: '#ffffff', fontSize: 13, fontWeight: '700' },
  resultCard: { backgroundColor: '#16213e', borderRadius: 14, padding: 15, marginBottom: 10, borderWidth: 1, borderColor: '#1e1e3a' },
  resultSource: { color: '#22c55e', fontSize: 11, fontWeight: '800', letterSpacing: 1.2, textTransform: 'uppercase' },
  resultTitle: { color: '#ffffff', fontSize: 16, fontWeight: '700', marginTop: 6, marginBottom: 6 },
  resultSnippet: { color: '#94a3b8', fontSize: 13, lineHeight: 20 },
  emptyText: { color: '#6b7280', fontSize: 14, lineHeight: 22, marginTop: 8 },
  articleCard: { backgroundColor: '#16213e', borderRadius: 18, padding: 18, borderWidth: 1, borderColor: '#1e1e3a', marginTop: 12 },
  articleHeader: { marginBottom: 12 },
  actionRow: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  articleSource: { color: '#22c55e', fontSize: 12, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 1.2 },
  articleTitle: { color: '#ffffff', fontSize: 21, fontWeight: '800', marginTop: 6 },
  articleMeta: { color: '#94a3b8', fontSize: 13, marginTop: 8 },
  articleUrl: { color: '#e94560', fontSize: 12, marginTop: 8 },
  articleSectionLabel: { color: '#e94560', fontSize: 11, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 1.2, marginBottom: 10 },
  articleBody: { color: '#94a3b8', fontSize: 14, lineHeight: 23 },
});
