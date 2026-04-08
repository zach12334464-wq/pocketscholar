import AsyncStorage from '@react-native-async-storage/async-storage';
import { router } from 'expo-router';
import * as Updates from 'expo-updates';
import React, { useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { getAppConnectivityMode, setAppConnectivityMode, subscribeToAppConnectivityMode, type AppConnectivityMode } from '../lib/appMode';
import { getStoredMessageKey } from '../lib/chatHistory';
import { ENCYCLOPEDIA_KEY, LEGACY_LIBRARY_KEY, USER_LIBRARY_KEY } from '../lib/offlineContent';
import {
  clearLastOfflineRuntimeBreadcrumb,
  clearOnDeviceMiniModel,
  ensureOnDeviceMiniModelReady,
  ensureAutomaticOnDeviceMiniModelDownload,
  exportOnDeviceMiniModelToFiles,
  getAndroidOfflineRuntimeEmergencyDetail,
  getLastOfflineRuntimeBreadcrumb,
  getOnDeviceMiniModelStatus,
  isAndroidOfflineRuntimeEmergencyDisabled,
    getOnDeviceMiniModelStorageDiagnostics,
    importOnDeviceMiniModel,
    resetOnDeviceMiniModelDownloadState,
    setOnDeviceMiniModelEnabled,
    type OnDeviceMiniModelRuntimeBreadcrumb,
    type OnDeviceMiniModelStatus,
} from '../lib/onDeviceMiniModel';
import { getOnlineAiPlan, getPreferredOnlineAiProvider, setOnlineAiPlan, setPreferredOnlineAiProvider, type OnlineAiPlan, type OnlineAiProvider } from '../lib/onlineAiConfig';
import { supabase } from '../lib/supabase';
import { deleteUserMemoryFact, getUserMemoryFacts, setUserMemoryFact, type UserMemoryFact } from '../lib/chatMemory';
import { clearStoredGeneratedTexts, getStoredGeneratedTexts, type StoredGeneratedText } from '../lib/textGenerationEngine';
import { getThemeMode, setThemeMode, type ThemeMode, useAppTheme } from '../lib/themeEngine';
import { CHAT_LIMIT_DISABLED, UsageSnapshot, clearUsageState, getUsageSnapshot } from '../lib/usage';
import { useAppDialog } from '../lib/useAppDialog';
import { useOfflineAiStatus } from '../lib/useOfflineAiStatus';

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
  const { colors } = useAppTheme();
  const themeStyles = useMemo(() => createStyles(colors), [colors]);
  const styles = themeStyles;
  const [userEmail, setUserEmail] = useState('');
  const [pendingEmail, setPendingEmail] = useState('');
  const [emailUpdating, setEmailUpdating] = useState(false);
  const [storageUsed, setStorageUsed] = useState('Calculating...');
  const [usage, setUsage] = useState<UsageSnapshot | null>(null);
  const [generatedTexts, setGeneratedTexts] = useState<StoredGeneratedText[]>([]);
  const [themeMode, setThemeModeState] = useState<ThemeMode>('dark');
  const [onlineAiPlan, setOnlineAiPlanState] = useState<OnlineAiPlan>('free');
  const [onlineAiProvider, setOnlineAiProviderState] = useState<OnlineAiProvider>('groq');
  const [connectivityMode, setConnectivityModeState] = useState<AppConnectivityMode>('online');
  const [localMiniStatus, setLocalMiniStatus] = useState<OnDeviceMiniModelStatus | null>(null);
  const [offlineRuntimeBreadcrumb, setOfflineRuntimeBreadcrumb] = useState<OnDeviceMiniModelRuntimeBreadcrumb | null>(null);
  const [modelStorageDetail, setModelStorageDetail] = useState('Checking device storage...');
  const [modelBusy, setModelBusy] = useState(false);
  const [memoryFacts, setMemoryFacts] = useState<UserMemoryFact[]>([]);
  const [memoryKeyInput, setMemoryKeyInput] = useState('');
  const [memoryValueInput, setMemoryValueInput] = useState('');
  const [memoryBusy, setMemoryBusy] = useState(false);
  const { showDialog, dialogNode } = useAppDialog();
  const offlineAi = useOfflineAiStatus();

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      const email = session?.user?.email ?? '';
      setUserEmail(email);
      setPendingEmail(email);
    });
    getThemeMode().then(setThemeModeState);
    calcStorage();
    refreshUsage();
    loadGeneratedTexts();
    getOnlineAiPlan().then(setOnlineAiPlanState);
    getPreferredOnlineAiProvider().then(setOnlineAiProviderState);
    getAppConnectivityMode().then(setConnectivityModeState);
    refreshLocalMiniStatus();
    refreshMemoryFacts();

    const unsubscribeMode = subscribeToAppConnectivityMode((mode) => {
      setConnectivityModeState(mode);
    });

    return () => {
      unsubscribeMode();
    };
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

  const refreshMemoryFacts = async () => {
    const facts = await getUserMemoryFacts();
    setMemoryFacts(facts);
  };

  const refreshLocalMiniStatus = async () => {
    const [status, diagnostics, breadcrumb] = await Promise.all([
      getOnDeviceMiniModelStatus(),
      getOnDeviceMiniModelStorageDiagnostics(),
      getLastOfflineRuntimeBreadcrumb(),
    ]);
    setLocalMiniStatus(status);
    setModelStorageDetail(diagnostics.detail);
    setOfflineRuntimeBreadcrumb(breadcrumb);
  };

  useEffect(() => {
    if (connectivityMode !== 'offline' || localMiniStatus?.ready) {
      return;
    }

    setAppConnectivityMode('online').catch(() => {});
    setConnectivityModeState('online');
  }, [connectivityMode, localMiniStatus?.ready]);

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
            const keys = await AsyncStorage.getAllKeys();
            const scopedMemoryKeys = keys.filter(
              (key) => key === 'chat_memory_v1' || key.startsWith('chat_memory_v1:') || key === 'mastery_memory' || key.startsWith('mastery_memory:')
            );
            await AsyncStorage.multiRemove([...MEMORY_KEYS, ...scopedMemoryKeys]);
            await calcStorage();
            await refreshMemoryFacts();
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

  const handlePremiumPress = () => {
    showDialog({
      title: onlineAiPlan === 'premium' ? 'Switch back to Free?' : 'Enable Premium mode?',
      message:
        onlineAiPlan === 'premium'
          ? CHAT_LIMIT_DISABLED
            ? 'Free mode uses the default online AI without a daily chat cap.'
            : 'Free mode uses the default online AI and follows the daily limiter.'
          : 'Premium mode unlocks provider switching and stronger provider controls on this device.',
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

  const handleConnectivityModeChange = async (mode: AppConnectivityMode) => {
    if (mode === 'offline' && offlineAi.repairing) {
      showDialog({
        title: 'Offline AI unavailable',
        message: offlineAi.detail || 'Offline AI is temporarily unavailable on Android while a crash fix rolls out.',
      });
      return;
    }

    if (mode === 'offline') {
      const readiness = await ensureOnDeviceMiniModelReady({ forceHealthCheck: true, repairIfNeeded: true });
      if (!readiness.runtimeReady) {
        await setAppConnectivityMode('online');
        setConnectivityModeState('online');
        await refreshLocalMiniStatus();
        showDialog({
          title: isAndroidOfflineRuntimeEmergencyDisabled() ? 'Offline AI unavailable' : 'Offline AI not ready',
          message: readiness.detail || 'Install and verify Offline AI first, then switch chat mode to offline.',
        });
        return;
      }
    }

    if (mode === 'offline' && !localMiniStatus?.ready) {
      showDialog({
        title: isAndroidOfflineRuntimeEmergencyDisabled() ? 'Offline AI unavailable' : 'Offline AI not ready',
        message: localMiniStatus?.detail || 'Install and verify Offline AI first, then switch chat mode to offline.',
      });
      return;
    }

    await setAppConnectivityMode(mode);
    setConnectivityModeState(mode);
  };

  const handleToggleLocalMini = async (enabled: boolean) => {
    await setOnDeviceMiniModelEnabled(enabled);
    await refreshLocalMiniStatus();
  };

  const handleDownloadLocalMiniModel = async () => {
    setModelBusy(true);
    try {
      const diagnostics = await getOnDeviceMiniModelStorageDiagnostics();
      setModelStorageDetail(diagnostics.detail);
      if (!diagnostics.enoughSpace) {
        showDialog({ title: 'Not enough storage', message: diagnostics.detail });
        return;
      }

      await ensureAutomaticOnDeviceMiniModelDownload({ force: true });
      await refreshLocalMiniStatus();
      showDialog({
        title: isAndroidOfflineRuntimeEmergencyDisabled() ? 'Offline AI downloaded' : 'Offline AI installed',
        message: isAndroidOfflineRuntimeEmergencyDisabled()
          ? getAndroidOfflineRuntimeEmergencyDetail()
          : 'The GGUF model is ready in private device storage.',
      });
    } catch (error) {
      showDialog({
        title: 'Offline AI download failed',
        message: error instanceof Error ? error.message : 'The offline AI model could not be downloaded.',
      });
    } finally {
      setModelBusy(false);
    }
  };

  const handleImportLocalMiniModel = async () => {
    setModelBusy(true);
    try {
      const imported = await importOnDeviceMiniModel();
      if (!imported) {
        return;
      }

      await refreshLocalMiniStatus();
      showDialog({
        title: 'Offline AI imported',
        message: isAndroidOfflineRuntimeEmergencyDisabled()
          ? getAndroidOfflineRuntimeEmergencyDetail()
          : `${imported.fileName} was copied into private device storage.`,
      });
    } catch (error) {
      showDialog({
        title: 'Import failed',
        message: error instanceof Error ? error.message : 'The GGUF file could not be imported.',
      });
    } finally {
      setModelBusy(false);
    }
  };

  const handleExportLocalMiniModel = async () => {
    setModelBusy(true);
    try {
      const result = await exportOnDeviceMiniModelToFiles();
      showDialog({ title: 'Saved to Files', message: result.detail });
    } catch (error) {
      showDialog({
        title: 'Save to Files failed',
        message: error instanceof Error ? error.message : 'The model could not be copied to Files.',
      });
    } finally {
      setModelBusy(false);
    }
  };

  const handleRemoveLocalMiniModel = () => {
    showDialog({
      title: 'Remove offline AI model?',
      message: 'This deletes the stored GGUF model from the app and turns off on-device AI.',
      actions: [
        { label: 'Cancel' },
        {
          label: 'Remove',
          variant: 'danger',
          onPress: async () => {
            await clearOnDeviceMiniModel();
            await refreshLocalMiniStatus();
            showDialog({ title: 'Removed', message: 'The offline AI model was removed from this device.' });
          },
        },
      ],
    });
  };

  const resetModelDownloadState = async () => {
    await resetOnDeviceMiniModelDownloadState();
    await refreshLocalMiniStatus();
    await Updates.reloadAsync();
  };

  const clearSavedArticles = () => {
    showDialog({
      title: 'Clear Saved Articles?',
      message: 'This removes saved encyclopedia articles and uploaded reading from Library.',
      actions: [
        { label: 'Cancel' },
        {
          label: 'Clear',
          variant: 'danger',
          onPress: async () => {
            await AsyncStorage.multiRemove([ENCYCLOPEDIA_KEY, USER_LIBRARY_KEY, LEGACY_LIBRARY_KEY]);
            await calcStorage();
            showDialog({ title: 'Done', message: 'Saved articles cleared.' });
          },
        },
      ],
    });
  };

  const handleChangeEmail = async () => {
    const nextEmail = pendingEmail.trim().toLowerCase();

    if (!nextEmail) {
      showDialog({ title: 'Email required', message: 'Enter the new email address you want to use.' });
      return;
    }

    setEmailUpdating(true);
    try {
      const { data, error } = await supabase.auth.updateUser({ email: nextEmail });
      if (error) {
        throw error;
      }

      const updatedEmail = data.user?.email ?? nextEmail;
      setUserEmail(updatedEmail);
      setPendingEmail(updatedEmail);
      showDialog({
        title: 'Email updated',
        message: 'Your email change request was submitted successfully.',
      });
    } catch (error) {
      console.error('[settings] Email update failed', error);
      showDialog({
        title: 'Email update failed',
        message: error instanceof Error ? error.message : 'The email address could not be updated.',
      });
    } finally {
      setEmailUpdating(false);
    }
  };

  const signOut = async () => {
    await supabase.auth.signOut();
    router.replace('/auth' as never);
  };

  const handleSaveMemoryFact = async () => {
    const key = memoryKeyInput.trim();
    const value = memoryValueInput.trim();

    if (!key || !value) {
      showDialog({
        title: 'Profile info needed',
        message: 'Enter both a profile label and the detail you want offline AI to remember.',
      });
      return;
    }

    setMemoryBusy(true);
    try {
      await setUserMemoryFact({
        key,
        value,
        sourceText: `Manual profile update from settings: ${key} = ${value}`,
      });
      setMemoryKeyInput('');
      setMemoryValueInput('');
      await refreshMemoryFacts();
      await calcStorage();
      showDialog({
        title: 'Profile saved',
        message: 'Offline AI can now use this detail as part of your private profile.',
      });
    } finally {
      setMemoryBusy(false);
    }
  };

  const handleDeleteMemoryFact = (key: string) => {
    showDialog({
      title: 'Remove profile detail?',
      message: 'This deletes the saved detail from your offline AI profile on this device.',
      actions: [
        { label: 'Cancel' },
        {
          label: 'Remove',
          variant: 'danger',
          onPress: async () => {
            await deleteUserMemoryFact(key);
            await refreshMemoryFacts();
            await calcStorage();
            showDialog({ title: 'Removed', message: 'That profile detail was deleted.' });
          },
        },
      ],
    });
  };

  const handleThemeToggle = async (newMode: ThemeMode) => {
    await setThemeMode(newMode);
    setThemeModeState(newMode);
    // Will need to refresh the app to apply theme changes globally
    showDialog({
      title: 'Theme Updated',
      message: 'The app theme has been changed. Restart the app to see the changes applied everywhere.',
    });
  };

  return (
    <ScrollView style={themeStyles.container} contentContainerStyle={{ padding: 20 }}>
      {/* Account */}
      <Text style={themeStyles.section}>ACCOUNT</Text>
      <View style={themeStyles.card}>
        <Text style={themeStyles.cardLabel}>Signed in as</Text>
        <Text style={themeStyles.cardValue}>{userEmail}</Text>
      </View>
      <View style={themeStyles.cardColumn}>
        <Text style={themeStyles.cardValue}>Change Email</Text>
        <TextInput
          style={themeStyles.input}
          value={pendingEmail}
          onChangeText={setPendingEmail}
          placeholder="new@email.com"
          placeholderTextColor="#7f8aa8"
          autoCapitalize="none"
          keyboardType="email-address"
        />
        <TouchableOpacity style={[themeStyles.providerBtn, emailUpdating && themeStyles.providerBtnDisabled]} onPress={handleChangeEmail} disabled={emailUpdating}>
          <Text style={themeStyles.providerBtnText}>{emailUpdating ? 'Updating...' : 'Update Email'}</Text>
        </TouchableOpacity>
      </View>
      <View style={themeStyles.card}>
        <Text style={themeStyles.cardLabel}>Plan</Text>
        <Text style={[themeStyles.cardValue, { color: onlineAiPlan === 'premium' ? colors.statusSuccess : colors.accentPrimary }]}>
          {onlineAiPlan === 'premium' ? 'Premium' : 'Free'}
        </Text>
      </View>
      <TouchableOpacity style={themeStyles.premiumBtn} onPress={handlePremiumPress}>
        <Text style={themeStyles.premiumBtnText}>{onlineAiPlan === 'premium' ? 'Switch to Free Mode' : 'Enable Premium Mode'}</Text>
      </TouchableOpacity>

      <Text style={styles.section}>APPEARANCE</Text>
      <View style={styles.cardColumn}>
        <Text style={styles.cardLabel}>Theme</Text>
        <Text style={styles.modeText}>{themeMode === 'light' ? 'Light mode' : 'Dark mode'}</Text>
        <View style={styles.modeRow}>
          <TouchableOpacity
            style={[styles.providerBtn, themeMode === 'dark' && styles.providerBtnActive]}
            onPress={() => handleThemeToggle('dark')}
          >
            <Text style={styles.providerBtnText}>Dark</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.providerBtn, themeMode === 'light' && styles.providerBtnActive]}
            onPress={() => handleThemeToggle('light')}
          >
            <Text style={styles.providerBtnText}>Light</Text>
          </TouchableOpacity>
        </View>
      </View>

      <Text style={styles.section}>ONLINE AI</Text>
      <View style={styles.cardColumn}>
        <Text style={styles.cardLabel}>Chat mode</Text>
        <Text style={styles.modeText}>
          {connectivityMode === 'online'
            ? 'Messages prefer internet AI when available.'
            : 'Messages stay on-device when offline AI is installed.'}
        </Text>
        <View style={styles.providerRow}>
          <TouchableOpacity
            style={[styles.providerBtn, connectivityMode === 'online' && styles.providerBtnActive]}
            onPress={() => handleConnectivityModeChange('online')}
          >
            <Text style={styles.providerBtnText}>Online</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.providerBtn, connectivityMode === 'offline' && styles.providerBtnActive]}
            onPress={() => handleConnectivityModeChange('offline')}
          >
            <Text style={styles.providerBtnText}>Offline</Text>
          </TouchableOpacity>
        </View>
      </View>
      <View style={styles.cardColumn}>
        <Text style={styles.cardLabel}>Provider</Text>
        <Text style={styles.modeText}>
          {onlineAiPlan === 'free'
            ? CHAT_LIMIT_DISABLED
              ? 'Free mode uses the default online AI with no daily chat cap.'
              : 'Free mode uses the default online AI and follows the daily online chat limiter.'
            : 'Premium mode uses the best available online AI.'}
        </Text>
        <View style={styles.providerRow}>
          <TouchableOpacity
            style={[styles.providerBtn, (onlineAiPlan === 'free' || onlineAiProvider === 'groq') && styles.providerBtnActive]}
            onPress={() => handleProviderChange('groq')}
          >
            <Text style={styles.providerBtnText}>Default</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.providerBtn, onlineAiPlan === 'premium' && onlineAiProvider === 'gemini' && styles.providerBtnActive, onlineAiPlan === 'free' && styles.providerBtnDisabled]}
            onPress={() => onlineAiPlan === 'premium' && handleProviderChange('gemini')}
          >
            <Text style={styles.providerBtnText}>Backup</Text>
          </TouchableOpacity>
        </View>
      </View>

      <Text style={styles.section}>PRIVATE PROFILE</Text>
      <View style={styles.cardColumn}>
        <Text style={styles.cardLabel}>What offline AI knows about you</Text>
        <Text style={styles.modeText}>
          Edit the private profile used for long offline conversations. Keep it short and personal, like your name, goals, preferences, personality, or writing style.
        </Text>
        {memoryFacts.length === 0 ? (
          <View style={styles.memoryEmptyCard}>
            <Text style={styles.modeText}>No private profile details saved yet.</Text>
          </View>
        ) : (
          memoryFacts.slice(0, 12).map((fact) => (
            <View key={fact.key} style={styles.memoryFactCard}>
              <View style={styles.memoryFactCopy}>
                <Text style={styles.memoryFactKey}>{fact.key.replace(/_/g, ' ')}</Text>
                <Text style={styles.memoryFactValue}>{fact.value}</Text>
                <Text style={styles.memoryFactMeta}>
                  {fact.category.replace(/_/g, ' ')} • {new Date(fact.updatedAt).toLocaleDateString()}
                </Text>
              </View>
              <TouchableOpacity style={styles.memoryRemoveBtn} onPress={() => handleDeleteMemoryFact(fact.key)}>
                <Text style={styles.memoryRemoveBtnText}>Remove</Text>
              </TouchableOpacity>
            </View>
          ))
        )}
        <TextInput
          style={styles.input}
          value={memoryKeyInput}
          onChangeText={setMemoryKeyInput}
          placeholder="Profile label, like name or personality"
          placeholderTextColor="#7f8aa8"
          autoCapitalize="none"
        />
        <TextInput
          style={[styles.input, styles.memoryValueInput]}
          value={memoryValueInput}
          onChangeText={setMemoryValueInput}
          placeholder="What should offline AI remember about you?"
          placeholderTextColor="#7f8aa8"
          multiline
        />
        <TouchableOpacity style={[styles.providerBtn, memoryBusy && styles.providerBtnDisabled]} onPress={handleSaveMemoryFact} disabled={memoryBusy}>
          <Text style={styles.providerBtnText}>{memoryBusy ? 'Saving...' : 'Save Private Profile Detail'}</Text>
        </TouchableOpacity>
      </View>

      <Text style={styles.section}>USAGE</Text>
      <View style={styles.card}>
        <Text style={styles.cardLabel}>{CHAT_LIMIT_DISABLED ? 'Chat AI messages' : 'Chat AI messages left'}</Text>
        <Text style={styles.cardValue}>{CHAT_LIMIT_DISABLED ? 'Unlimited' : usage ? `${usage.chatRemaining}/${usage.chatLimit}` : '...'}</Text>
      </View>
      <View style={styles.card}>
        <Text style={styles.cardLabel}>Quiz questions left</Text>
        <Text style={styles.cardValue}>{usage ? `${usage.quizRemaining}/${usage.quizLimit}` : '...'}</Text>
      </View>
      <Text style={styles.section}>ON-DEVICE AI</Text>
      <View style={styles.cardColumn}>
        <Text style={styles.cardLabel}>Model status</Text>
        <Text style={styles.modeText}>{localMiniStatus?.detail || 'No offline model installed yet.'}</Text>
        <Text style={styles.modeText}>{modelStorageDetail}</Text>
        <Text style={styles.cardLabel}>Last offline runtime step</Text>
        <Text style={styles.modeText}>
          {offlineRuntimeBreadcrumb
            ? `${offlineRuntimeBreadcrumb.step} • ${new Date(offlineRuntimeBreadcrumb.at).toLocaleString()}`
            : 'No offline runtime step recorded yet.'}
        </Text>
        <Text style={styles.modeText}>
          {offlineRuntimeBreadcrumb?.detail || 'After a crash and reopen, this will show the last offline AI step PocketScholar reached.'}
        </Text>
        <View style={styles.modeRow}>
          <Text style={styles.cardValue}>Offline AI enabled</Text>
          <Switch
            value={Boolean(localMiniStatus?.config) && localMiniStatus?.config?.enabled !== false}
            onValueChange={handleToggleLocalMini}
            disabled={!localMiniStatus?.config || offlineAi.repairing || modelBusy}
            trackColor={{ false: '#223156', true: '#e94560' }}
            thumbColor="#ffffff"
          />
        </View>
        <TouchableOpacity
          style={[styles.providerBtn, !localMiniStatus?.config && styles.providerBtnDisabled]}
          onPress={handleRemoveLocalMiniModel}
          disabled={!localMiniStatus?.config || modelBusy}
        >
          <Text style={styles.providerBtnText}>Delete Model</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.providerBtn, modelBusy && styles.providerBtnDisabled]}
          onPress={handleDownloadLocalMiniModel}
          disabled={modelBusy}
        >
          <Text style={styles.providerBtnText}>{modelBusy ? 'Working...' : 'Download / Reinstall Model'}</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.providerBtn, modelBusy && styles.providerBtnDisabled]}
          onPress={handleImportLocalMiniModel}
          disabled={modelBusy}
        >
          <Text style={styles.providerBtnText}>Import GGUF File</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.providerBtn, (!localMiniStatus?.config || modelBusy) && styles.providerBtnDisabled]}
          onPress={handleExportLocalMiniModel}
          disabled={!localMiniStatus?.config || modelBusy}
        >
          <Text style={styles.providerBtnText}>Save Copy To Files</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.providerBtn, modelBusy && styles.providerBtnDisabled]}
          onPress={resetModelDownloadState}
          disabled={modelBusy}
        >
          <Text style={styles.providerBtnText}>Reset model download state</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.providerBtn}
          onPress={() => router.push('/offline-ai-debug' as never)}
        >
          <Text style={styles.providerBtnText}>Open offline AI debug log</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.providerBtn, modelBusy && styles.providerBtnDisabled]}
          onPress={async () => {
            await clearLastOfflineRuntimeBreadcrumb();
            setOfflineRuntimeBreadcrumb(null);
          }}
          disabled={modelBusy}
        >
          <Text style={styles.providerBtnText}>Clear last offline runtime step</Text>
        </TouchableOpacity>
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
      <TouchableOpacity style={styles.clearBtn} onPress={clearSavedArticles}>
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

const createStyles = (colors: ReturnType<typeof useAppTheme>['colors']) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.bgPrimary },
    section: { color: colors.textTertiary, fontSize: 10, fontWeight: '700', letterSpacing: 2, marginBottom: 10, marginTop: 24 },
    card: { backgroundColor: colors.cardBgAlt, borderRadius: 12, padding: 16, marginBottom: 8, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderWidth: 1, borderColor: colors.borderLight },
    cardColumn: { backgroundColor: colors.cardBgAlt, borderRadius: 12, padding: 16, marginBottom: 8, borderWidth: 1, borderColor: colors.borderLight },
    modeRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 14 },
    modeText: { color: colors.textTertiary, fontSize: 12, lineHeight: 18, marginTop: 4 },
    cardLabel: { color: colors.textTertiary, fontSize: 14 },
    cardValue: { color: colors.textPrimary, fontSize: 14, fontWeight: '700' },
    input: { marginTop: 12, marginBottom: 12, backgroundColor: colors.inputBg, color: colors.textPrimary, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 12, borderWidth: 1, borderColor: colors.borderDefault, fontSize: 14 },
    previewText: { color: colors.textSecondary, fontSize: 13, lineHeight: 20, marginTop: 10 },
    premiumBtn: { backgroundColor: colors.statusErrorBg, borderRadius: 12, padding: 16, marginBottom: 8, borderWidth: 1, borderColor: colors.statusErrorBorder, alignItems: 'center' },
    premiumBtnText: { color: colors.statusErrorText, fontSize: 14, fontWeight: '700' },
    providerRow: { flexDirection: 'row', gap: 10, marginTop: 12 },
    providerBtn: { flex: 1, backgroundColor: colors.inputBg, borderRadius: 10, paddingVertical: 12, alignItems: 'center', borderWidth: 1, borderColor: colors.borderDefault },
    providerBtnActive: { borderColor: colors.accentPrimary, backgroundColor: colors.statusErrorBg },
    providerBtnDisabled: { opacity: 0.45 },
    providerBtnText: { color: colors.textPrimary, fontSize: 13, fontWeight: '700' },
    memoryEmptyCard: { marginTop: 12, backgroundColor: colors.inputBg, borderRadius: 10, padding: 14, borderWidth: 1, borderColor: colors.borderDefault },
    memoryFactCard: { marginTop: 12, backgroundColor: colors.inputBg, borderRadius: 12, padding: 14, borderWidth: 1, borderColor: colors.borderDefault, flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
    memoryFactCopy: { flex: 1 },
    memoryFactKey: { color: colors.textPrimary, fontSize: 13, fontWeight: '700', textTransform: 'capitalize' },
    memoryFactValue: { color: colors.textSecondary, fontSize: 13, lineHeight: 19, marginTop: 6 },
    memoryFactMeta: { color: colors.textTertiary, fontSize: 11, marginTop: 8, textTransform: 'capitalize' },
    memoryRemoveBtn: { backgroundColor: colors.cardBgAlt, borderRadius: 999, borderWidth: 1, borderColor: colors.borderDefault, paddingHorizontal: 12, paddingVertical: 8 },
    memoryRemoveBtnText: { color: colors.textPrimary, fontSize: 12, fontWeight: '700' },
    memoryValueInput: { minHeight: 96, textAlignVertical: 'top' },
    clearBtn: { backgroundColor: colors.cardBgAlt, borderRadius: 12, padding: 16, marginBottom: 8, borderWidth: 1, borderColor: colors.borderLight },
    clearAllBtn: { borderColor: colors.accentPrimary },
    clearBtnText: { color: colors.textPrimary, fontSize: 14, fontWeight: '600' },
    signOutBtn: { backgroundColor: colors.accentPrimary, borderRadius: 12, padding: 16, alignItems: 'center', marginTop: 24 },
    signOutText: { color: colors.buttonText, fontSize: 16, fontWeight: '800' },
    version: { color: colors.textTertiary, fontSize: 12, textAlign: 'center', marginTop: 24 },
  });
