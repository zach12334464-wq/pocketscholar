import React, { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { clearOnDeviceMiniModelRuntimeEvents, getOnDeviceMiniModelRuntimeEvents } from '../lib/onDeviceMiniModel';
import { useAppDialog } from '../lib/useAppDialog';

type RuntimeEvent = Awaited<ReturnType<typeof getOnDeviceMiniModelRuntimeEvents>>[number];

function formatEventTime(value: string) {
  return new Date(value).toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
  });
}

export default function OfflineAiDebugScreen() {
  const [events, setEvents] = useState<RuntimeEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const { showDialog, dialogNode } = useAppDialog();

  const loadEvents = useCallback(async () => {
    setLoading(true);
    const nextEvents = await getOnDeviceMiniModelRuntimeEvents().catch(() => []);
    setEvents(nextEvents.slice().reverse());
    setLoading(false);
  }, []);

  useEffect(() => {
    loadEvents().catch(() => {});
  }, [loadEvents]);

  const handleClear = () => {
    showDialog({
      title: 'Clear offline AI log?',
      message: 'This removes the saved runtime events on this device.',
      actions: [
        { label: 'Cancel' },
        {
          label: 'Clear',
          variant: 'danger',
          onPress: async () => {
            await clearOnDeviceMiniModelRuntimeEvents();
            await loadEvents();
          },
        },
      ],
    });
  };

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <View>
          <Text style={styles.title}>Offline AI Debug Log</Text>
          <Text style={styles.subtitle}>Recent runtime health, repair, and generation events</Text>
        </View>
        <View style={styles.headerActions}>
          <TouchableOpacity style={styles.actionBtn} onPress={() => loadEvents()}>
            <Text style={styles.actionBtnText}>Refresh</Text>
          </TouchableOpacity>
          <TouchableOpacity style={[styles.actionBtn, styles.clearBtn]} onPress={handleClear}>
            <Text style={styles.actionBtnText}>Clear</Text>
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        {loading ? <Text style={styles.emptyText}>Loading runtime events...</Text> : null}
        {!loading && events.length === 0 ? (
          <Text style={styles.emptyText}>No offline AI runtime events have been recorded yet.</Text>
        ) : null}
        {events.map((event, index) => (
          <View key={`${event.at}-${event.type}-${index}`} style={styles.card}>
            <View style={styles.cardTop}>
              <Text style={styles.badge}>{event.type.replace(/_/g, ' ')}</Text>
              <Text style={styles.time}>{formatEventTime(event.at)}</Text>
            </View>
            {event.phase ? <Text style={styles.phase}>Phase: {event.phase}</Text> : null}
            <Text style={styles.detail}>{event.detail}</Text>
          </View>
        ))}
      </ScrollView>
      {dialogNode}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0d0d1a' },
  header: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#1e1e3a',
    gap: 12,
  },
  title: { color: '#fff', fontSize: 20, fontWeight: '800' },
  subtitle: { color: '#94a3b8', fontSize: 12, marginTop: 4 },
  headerActions: { flexDirection: 'row', gap: 8 },
  actionBtn: {
    backgroundColor: '#16213e',
    borderColor: '#2a2a3a',
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  clearBtn: { backgroundColor: '#30151c', borderColor: '#7f1d1d' },
  actionBtnText: { color: '#fff', fontSize: 12, fontWeight: '700' },
  content: { padding: 16, gap: 12 },
  emptyText: { color: '#94a3b8', fontSize: 14, lineHeight: 20 },
  card: {
    backgroundColor: '#11162a',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#1e1e3a',
    padding: 14,
    gap: 8,
  },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between', gap: 10, alignItems: 'center' },
  badge: { color: '#60a5fa', fontSize: 11, fontWeight: '800', textTransform: 'uppercase' },
  time: { color: '#64748b', fontSize: 11, fontWeight: '600' },
  phase: { color: '#cbd5e1', fontSize: 12, fontWeight: '700' },
  detail: { color: '#fff', fontSize: 14, lineHeight: 20 },
});
