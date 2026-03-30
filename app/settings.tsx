import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Switch, Text, TouchableOpacity, View } from 'react-native';
import { getAppConnectivityMode, setAppConnectivityMode } from '../lib/appMode';
import { getStoredMessageKey } from '../lib/chatHistory';
import {
  clearOnDeviceMiniModel,
  getOnDeviceMiniModelStatus,
  importOnDeviceMiniModel,
  setOnDeviceMiniModelEnabled,
  type OnDeviceMiniModelStatus,
} from '../lib/onDeviceMiniModel';
import { getOnlineAiPlan, getPreferredOnlineAiProvider, setOnlineAiPlan, setPreferredOnlineAiProvider, type OnlineAiPlan, type OnlineAiProvider } from '../lib/onlineAiConfig';
import { supabase } from '../lib/supabase';
import { clearStoredGeneratedTexts, getStoredGeneratedTexts, type StoredGeneratedText } from '../lib/textGenerationEngine';
import { useAppDialog } from '../lib/useAppDialog';
import { UsageSnapshot, clearUsageState, getUsageSnapshot } from '../lib/usage';

const MEMORY_KEYS = [
  'user_memory',
  'conversation_memory',
  'mastery_memory',
  'pattern_memory',
  'achievement_memory',
  'review_reminders',
  'reasoning_memory',
  'logic_memory',
] as const;

export default function SettingsScreen() {
  const [userEmail, setUserEmail] = useState('');
  const [storageUsed, setStorageUsed] = useState('Calculating...');
  const [usage, setUsage] = useState<UsageSnapshot | null>(null);
  const [connectivityMode, setConnectivityModeState] = useState<'online' | 'offline'>('online');
  const [generatedTexts, setGeneratedTexts] = useState<StoredGeneratedText[]>([]);
  const [onlineAiPlan, setOnlineAiPlanState] = useState<OnlineAiPlan>('free');
  const [onlineAiProvider, setOnlineAiProviderState] = useState<OnlineAiProvider>('groq');
  const [localMiniStatus, setLocalMiniStatus] = useState<OnDeviceMiniModelStatus | null>(null);
  const { showDialog, dialogNode } = useAppDialog();

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setUserEmail(session?.user?.email ?? '');
    });
    calcStorage();
    refreshUsage();
    loadGeneratedTexts();
    getAppConnectivityMode().then(setConnectivityModeState);
    getOnlineAiPlan().then(setOnlineAiPlanState);
    getPreferredOnlineAiProvider().then(setOnlineAiProviderState);
    refreshLocalMiniStatus();
  }, []);

  const calcStorage = async () => {
    try {
      const keys = await AsyncStorage.getAllKeys();
      let total = 0;
      for (const key of keys) {
        const val = await AsyncStorage.getItem(key);
        total += (val?.length ?? 0);
      }
      setStorageUsed(`${(total / 1024).toFixed(1)} KB`);
    } catch { setStorageUsed('Unknown'); }
  };

  const refreshUsage = async () => {
    const snapshot = await getUsageSnapshot();
    setUsage(snapshot);
  };

  const loadGeneratedTexts = async () => {
    const items = await getStoredGeneratedTexts();
    setGeneratedTexts(items);
  };

  const refreshLocalMiniStatus = async () => {
    const status = await getOnDeviceMiniModelStatus();
    setLocalMiniStatus(status);
  };

  const clearData = (label: string, key: string) => {
    showDialog({
      title: `Clear ${label}?`,
      message: 'This cannot be undone.',
      actions: [
        { label: 'Cancel' },
        {
          label: 'Clear',
          variant: 'danger',
          onPress: async () => {
            await AsyncStorage.removeItem(key);
            await calcStorage();
            showDialog({ title: 'Done', message: `${label} cleared.` });
          },
        },
      ],
    });
  };

  const clearAll = () => {
    showDialog({
      title: 'Clear all data?',
      message: 'This will remove all saved packs, quizzes and chats.',
      actions: [
        { label: 'Cancel' },
        {
          label: 'Clear All',
          variant: 'danger',
          onPress: async () => {
            await AsyncStorage.clear();
            await calcStorage();
            showDialog({ title: 'Done', message: 'All local data cleared.' });
          },
        },
      ],
    });
  };

  const clearDailyUsage = () => {
    showDialog({
      title: 'Reset daily usage?',
      message: 'This clears today’s usage counters and ad rewards on this device.',
      actions: [
        { label: 'Cancel' },
        {
          label: 'Reset',
          variant: 'danger',
          onPress: async () => {
            await clearUsageState();
            await refreshUsage();
            showDialog({ title: 'Done', message: 'Daily usage was reset.' });
          },
        },
      ],
    });
  };

  const clearMemory = () => {
    showDialog({
      title: 'Clear AI memory?',
      message: 'This removes the AI memory profile, mastery tracking, achievements, patterns, and reminders.',
      actions: [
        { label: 'Cancel' },
        {
          label: 'Clear',
          variant: 'danger',
          onPress: async () => {
            await AsyncStorage.multiRemove([...MEMORY_KEYS]);
            await calcStorage();
            showDialog({ title: 'Done', message: 'AI memory cleared.' });
          },
        },
      ],
    });
  };

  const clearGeneratedTextLibrary = () => {
    showDialog({
      title: 'Clear generated texts?',
      message: 'This removes saved offline essays, poems, summaries and paragraphs.',
      actions: [
        { label: 'Cancel' },
        {
          label: 'Clear',
          variant: 'danger',
          onPress: async () => {
            await clearStoredGeneratedTexts();
            await loadGeneratedTexts();
            await calcStorage();
            showDialog({ title: 'Done', message: 'Generated texts cleared.' });
          },
        },
      ],
    });
  };

  const handleConnectivityToggle = async (enabled: boolean) => {
    const nextMode = enabled ? 'online' : 'offline';
    setConnectivityModeState(nextMode);
    await setAppConnectivityMode(nextMode);
  };

  const handlePremiumPress = () => {
    showDialog({
      title: onlineAiPlan === 'premium' ? 'Switch back to Free?' : 'Enable Premium mode?',
      message:
        onlineAiPlan === 'premium'
          ? 'Free mode locks online AI to Groq and uses the daily limiter.'
          : 'Premium mode unlocks provider switching and stops using the free daily chat limiter on this device.',
      actions: [
        { label: 'Cancel' },
        {
          label: onlineAiPlan === 'premium' ? 'Use Free' : 'Enable Premium',
          variant: 'primary',
          onPress: async () => {
            const nextPlan: OnlineAiPlan = onlineAiPlan === 'premium' ? 'free' : 'premium';
            await setOnlineAiPlan(nextPlan);
            setOnlineAiPlanState(nextPlan);
            if (nextPlan === 'free') {
              await setPreferredOnlineAiProvider('groq');
              setOnlineAiProviderState('groq');
            }
          },
        },
      ],
    });
  };

  const handleProviderChange = async (provider: OnlineAiProvider) => {
    await setPreferredOnlineAiProvider(provider);
    setOnlineAiProviderState(provider);
  };

  const handleImportLocalMiniModel = async () => {
    try {
      const config = await importOnDeviceMiniModel();
      await refreshLocalMiniStatus();
      if (config) {
        showDialog({
          title: 'Mini Lite model added',
          message: `${config.fileName} is now installed for on-device AI. Use a development build to run it.`,
        });
      }
    } catch (error) {
      showDialog({
        title: 'Model import failed',
        message: error instanceof Error ? error.message : 'The model file could not be imported.',
      });
    }
  };

  const handleToggleLocalMini = async (enabled: boolean) => {
    await setOnDeviceMiniModelEnabled(enabled);
    await refreshLocalMiniStatus();
  };

  const handleRemoveLocalMiniModel = () => {
    showDialog({
      title: 'Remove local Mini Lite model?',
      message: 'This deletes the stored GGUF model from the app and turns off on-device AI.',
      actions: [
        { label: 'Cancel' },
        {
          label: 'Remove',
          variant: 'danger',
          onPress: async () => {
            await clearOnDeviceMiniModel();
            await refreshLocalMiniStatus();
            showDialog({ title: 'Removed', message: 'The local Mini Lite model was removed from this device.' });
          },
        },
      ],
    });
  };

  const signOut = async () => {
    await supabase.auth.signOut();
  };

  return (
    <ScrollView style={styles.container} contentContainerStyle={{ padding: 20 }}>
      {/* Account */}
      <Text style={styles.section}>ACCOUNT</Text>
      <View style={styles.card}>
        <Text style={styles.cardLabel}>Signed in as</Text>
        <Text style={styles.cardValue}>{userEmail}</Text>
      </View>
      <View style={styles.card}>
        <Text style={styles.cardLabel}>Plan</Text>
        <Text style={[styles.cardValue, { color: onlineAiPlan === 'premium' ? '#8ef6c8' : '#e94560' }]}>
          {onlineAiPlan === 'premium' ? 'Premium' : 'Free'}
        </Text>
      </View>
      <TouchableOpacity style={styles.premiumBtn} onPress={handlePremiumPress}>
        <Text style={styles.premiumBtnText}>{onlineAiPlan === 'premium' ? 'Switch to Free Mode' : 'Enable Premium Mode'}</Text>
      </TouchableOpacity>

      <Text style={styles.section}>ONLINE AI</Text>
      <View style={styles.cardColumn}>
        <Text style={styles.cardLabel}>Provider</Text>
        <Text style={styles.modeText}>
          {onlineAiPlan === 'free'
            ? 'Free mode uses Groq and follows the daily online chat limiter.'
            : 'Premium mode can switch between Groq and Gemini and does not use the free daily Ask limiter.'}
        </Text>
        <View style={styles.providerRow}>
          <TouchableOpacity
            style={[styles.providerBtn, (onlineAiPlan === 'free' || onlineAiProvider === 'groq') && styles.providerBtnActive]}
            onPress={() => handleProviderChange('groq')}
          >
            <Text style={styles.providerBtnText}>Groq</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.providerBtn, onlineAiPlan === 'premium' && onlineAiProvider === 'gemini' && styles.providerBtnActive, onlineAiPlan === 'free' && styles.providerBtnDisabled]}
            onPress={() => onlineAiPlan === 'premium' && handleProviderChange('gemini')}
          >
            <Text style={styles.providerBtnText}>Gemini</Text>
          </TouchableOpacity>
        </View>
      </View>

      <Text style={styles.section}>USAGE</Text>
      <View style={styles.modeCard}>
        <View style={styles.modeCopy}>
          <Text style={styles.cardLabel}>App mode</Text>
          <Text style={styles.modeText}>
            {connectivityMode === 'online'
              ? 'Online mode allows network-backed AI features when provider access is ready.'
              : 'Offline mode keeps Ask and Notebook on local content only.'}
          </Text>
        </View>
        <View style={styles.modeControl}>
          <Text style={styles.modeBadge}>{connectivityMode === 'online' ? 'Online' : 'Offline'}</Text>
          <Switch
            value={connectivityMode === 'online'}
            onValueChange={handleConnectivityToggle}
            trackColor={{ false: '#223156', true: '#e94560' }}
            thumbColor="#ffffff"
          />
        </View>
      </View>
      <View style={styles.card}>
        <Text style={styles.cardLabel}>Chat AI messages left</Text>
        <Text style={styles.cardValue}>{usage ? `${usage.chatRemaining}/${usage.chatLimit}` : '...'}</Text>
      </View>
      <View style={styles.card}>
        <Text style={styles.cardLabel}>Quiz questions left</Text>
        <Text style={styles.cardValue}>{usage ? `${usage.quizRemaining}/${usage.quizLimit}` : '...'}</Text>
      </View>
      <Text style={styles.section}>ON-DEVICE AI</Text>
      <View style={styles.cardColumn}>
        <Text style={styles.cardValue}>Mini Lite local model</Text>
        <Text style={styles.modeText}>
          {localMiniStatus?.detail || 'Checking local Mini Lite status...'}
        </Text>
        <Text style={styles.modeText}>
          Use a GGUF model around 1GB and run the app in a development build to unlock real on-device generation.
        </Text>
        <View style={styles.modeRow}>
          <Text style={styles.cardLabel}>Model enabled</Text>
          <Switch
            value={localMiniStatus?.ready || localMiniStatus?.reason === 'native_unavailable'}
            onValueChange={handleToggleLocalMini}
            disabled={!localMiniStatus?.config}
            trackColor={{ false: '#223156', true: '#e94560' }}
            thumbColor="#ffffff"
          />
        </View>
        <View style={styles.providerRow}>
          <TouchableOpacity style={styles.providerBtn} onPress={handleImportLocalMiniModel}>
            <Text style={styles.providerBtnText}>Import GGUF</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.providerBtn, !localMiniStatus?.config && styles.providerBtnDisabled]}
            onPress={handleRemoveLocalMiniModel}
            disabled={!localMiniStatus?.config}
          >
            <Text style={styles.providerBtnText}>Remove Model</Text>
          </TouchableOpacity>
        </View>
      </View>
      {/* Storage */}
      <Text style={styles.section}>STORAGE</Text>
      <View style={styles.card}>
        <Text style={styles.cardLabel}>Local storage used</Text>
        <Text style={styles.cardValue}>{storageUsed}</Text>
      </View>
      <View style={styles.card}>
        <Text style={styles.cardLabel}>Saved generated texts</Text>
        <Text style={styles.cardValue}>{generatedTexts.length}</Text>
      </View>

      <Text style={styles.section}>GENERATED TEXTS</Text>
      {generatedTexts.length === 0 ? (
        <View style={styles.cardColumn}>
          <Text style={styles.cardLabel}>No saved generations yet.</Text>
          <Text style={styles.modeText}>Offline essays, paragraphs and poems you create in Ask will appear here.</Text>
        </View>
      ) : (
        generatedTexts.slice(0, 5).map((item) => (
          <View key={item.generationId} style={styles.cardColumn}>
            <Text style={styles.cardValue}>{item.topic}</Text>
            <Text style={styles.modeText}>
              {item.type} • {item.wordCount} words • {new Date(item.savedAt).toLocaleDateString()}
            </Text>
            <Text style={styles.previewText} numberOfLines={5}>
              {item.text}
            </Text>
          </View>
        ))
      )}

      {/* Clear options */}
      <Text style={styles.section}>CLEAR DATA</Text>
      <TouchableOpacity style={styles.clearBtn} onPress={() => clearData('Saved Articles', 'explore_saved_pages')}>
        <Text style={styles.clearBtnText}>Clear Saved Articles</Text>
      </TouchableOpacity>
      <TouchableOpacity style={styles.clearBtn} onPress={() => clearData('Quiz Library', 'quiz_library')}>
        <Text style={styles.clearBtnText}>Clear Quiz Library</Text>
      </TouchableOpacity>
      <TouchableOpacity style={styles.clearBtn} onPress={() => clearData('Offline Packs', 'offline_packs')}>
        <Text style={styles.clearBtnText}>Clear Offline Packs</Text>
      </TouchableOpacity>
      <TouchableOpacity style={styles.clearBtn} onPress={() => clearData('Ask Chat History', getStoredMessageKey('ask'))}>
        <Text style={styles.clearBtnText}>Clear Ask Chat History</Text>
      </TouchableOpacity>
      <TouchableOpacity style={styles.clearBtn} onPress={() => clearData('Notebook Chat History', getStoredMessageKey('notebook'))}>
        <Text style={styles.clearBtnText}>Clear Notebook Chat History</Text>
      </TouchableOpacity>
      <TouchableOpacity style={styles.clearBtn} onPress={clearDailyUsage}>
        <Text style={styles.clearBtnText}>Reset Daily Usage</Text>
      </TouchableOpacity>
      <TouchableOpacity style={styles.clearBtn} onPress={clearMemory}>
        <Text style={styles.clearBtnText}>Clear AI Memory</Text>
      </TouchableOpacity>
      <TouchableOpacity style={styles.clearBtn} onPress={clearGeneratedTextLibrary}>
        <Text style={styles.clearBtnText}>Clear Generated Texts</Text>
      </TouchableOpacity>
      <TouchableOpacity style={[styles.clearBtn, styles.clearAllBtn]} onPress={clearAll}>
        <Text style={[styles.clearBtnText, { color: '#e94560' }]}>Clear All Data</Text>
      </TouchableOpacity>

      {/* Sign out */}
      <TouchableOpacity style={styles.signOutBtn} onPress={signOut}>
        <Text style={styles.signOutText}>Sign Out</Text>
      </TouchableOpacity>

      <Text style={styles.version}>PocketScholar v2.0</Text>
      {dialogNode}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container:    { flex: 1, backgroundColor: '#0d0d1a' },
  section:      { color: '#a0a0b0', fontSize: 10, fontWeight: '700', letterSpacing: 2, marginBottom: 10, marginTop: 24 },
  card:         { backgroundColor: '#16213e', borderRadius: 12, padding: 16, marginBottom: 8, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderWidth: 1, borderColor: '#1e1e3a' },
  cardColumn:   { backgroundColor: '#16213e', borderRadius: 12, padding: 16, marginBottom: 8, borderWidth: 1, borderColor: '#1e1e3a' },
  modeCard:     { backgroundColor: '#16213e', borderRadius: 12, padding: 16, marginBottom: 8, borderWidth: 1, borderColor: '#1e1e3a', flexDirection: 'row', gap: 12, alignItems: 'center' },
  modeCopy:     { flex: 1 },
  modeControl:  { alignItems: 'flex-end', gap: 8 },
  modeRow:      { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 14 },
  modeBadge:    { color: '#fda4af', fontSize: 12, fontWeight: '700' },
  modeText:     { color: '#a0a0b0', fontSize: 12, lineHeight: 18, marginTop: 4 },
  cardLabel:    { color: '#a0a0b0', fontSize: 14 },
  cardValue:    { color: '#ffffff', fontSize: 14, fontWeight: '700' },
  previewText:  { color: '#dbe3ff', fontSize: 13, lineHeight: 20, marginTop: 10 },
  premiumBtn:   { backgroundColor: '#2b1020', borderRadius: 12, padding: 16, marginBottom: 8, borderWidth: 1, borderColor: '#4c1d2f', alignItems: 'center' },
  premiumBtnText:{ color: '#fda4af', fontSize: 14, fontWeight: '700' },
  providerRow:  { flexDirection: 'row', gap: 10, marginTop: 12 },
  providerBtn:  { flex: 1, backgroundColor: '#10192f', borderRadius: 10, paddingVertical: 12, alignItems: 'center', borderWidth: 1, borderColor: '#223156' },
  providerBtnActive: { borderColor: '#e94560', backgroundColor: '#2b1020' },
  providerBtnDisabled: { opacity: 0.45 },
  providerBtnText: { color: '#ffffff', fontSize: 13, fontWeight: '700' },
  clearBtn:     { backgroundColor: '#16213e', borderRadius: 12, padding: 16, marginBottom: 8, borderWidth: 1, borderColor: '#1e1e3a' },
  clearAllBtn:  { borderColor: '#e94560' },
  clearBtnText: { color: '#ffffff', fontSize: 14, fontWeight: '600' },
  signOutBtn:   { backgroundColor: '#e94560', borderRadius: 12, padding: 16, alignItems: 'center', marginTop: 24 },
  signOutText:  { color: '#ffffff', fontSize: 16, fontWeight: '800' },
  version:      { color: '#3a3a5a', fontSize: 12, textAlign: 'center', marginTop: 24 },
});
