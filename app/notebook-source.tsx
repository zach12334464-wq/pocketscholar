import { router, useLocalSearchParams } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { getNotebookDocuments, type NotebookDocument } from '../lib/notebook';

function formatReadableText(text: string) {
  return text
    .replace(/\r/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/\s+\n/g, '\n')
    .trim();
}

export default function NotebookSourceScreen() {
  const params = useLocalSearchParams<{ name?: string }>();
  const [document, setDocument] = useState<NotebookDocument | null>(null);

  useEffect(() => {
    getNotebookDocuments().then((documents) => {
      const name = typeof params.name === 'string' ? params.name : '';
      setDocument(documents.find((item) => item.name === name) ?? null);
    });
  }, [params.name]);

  return (
    <SafeAreaView style={styles.container} edges={['bottom']}>
      <View style={styles.topBar}>
        <TouchableOpacity style={styles.backBtn} onPress={() => router.back()}>
          <Text style={styles.backBtnText}>Back</Text>
        </TouchableOpacity>
        <View style={styles.topBarCopy}>
          <Text style={styles.topBarTitle}>{document?.name || 'Notebook Source'}</Text>
          <Text style={styles.topBarMeta}>Uploaded notebook file</Text>
        </View>
      </View>

      {document ? (
        <ScrollView contentContainerStyle={styles.content}>
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Preview</Text>
            <Text style={styles.cardMeta}>
              {document.extractionStatus.toUpperCase()} extraction • {document.textLength} chars • {document.extractionMethod}
            </Text>
            {document.qualityWarnings.length > 0 ? (
              <Text style={styles.warningText}>{document.qualityWarnings[0]}</Text>
            ) : null}
            <Text style={styles.cardBody}>{formatReadableText(document.text)}</Text>
          </View>
        </ScrollView>
      ) : (
        <View style={styles.emptyState}>
          <Text style={styles.emptyTitle}>Source not found</Text>
          <Text style={styles.emptyText}>That notebook file is no longer available in local storage.</Text>
        </View>
      )}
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
  content: { padding: 16, paddingBottom: 32 },
  card: { backgroundColor: '#11162a', borderRadius: 20, borderWidth: 1, borderColor: '#1e1e3a', padding: 16 },
  cardTitle: { color: '#ffffff', fontSize: 16, fontWeight: '700', marginBottom: 10 },
  cardMeta: { color: '#94a3b8', fontSize: 12, marginBottom: 8 },
  warningText: { color: '#fda4af', fontSize: 12, lineHeight: 18, marginBottom: 10 },
  cardBody: { color: '#dbe4ff', fontSize: 14, lineHeight: 22 },
  emptyState: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24 },
  emptyTitle: { color: '#ffffff', fontSize: 22, fontWeight: '800' },
  emptyText: { color: '#94a3b8', fontSize: 14, lineHeight: 22, textAlign: 'center', marginTop: 8 },
});
