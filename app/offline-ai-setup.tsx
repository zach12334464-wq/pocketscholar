import { router } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, SafeAreaView, StatusBar, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  downloadModel,
  ensureOnDeviceMiniModelReady,
  getAndroidOfflineRuntimeEmergencyDetail,
  importOnDeviceMiniModel,
  isAndroidOfflineRuntimeEmergencyDisabled,
} from '../lib/onDeviceMiniModel';
import { getPostAuthRoute } from '../lib/startupRouting';
import { supabase } from '../lib/supabase';

type Step = 'storage' | 'permissions' | 'downloading' | 'verifying' | 'ready';

const STEPS: { id: Step; label: string }[] = [
  { id: 'storage', label: 'Preparing private app storage' },
  { id: 'permissions', label: 'Checking storage access' },
  { id: 'downloading', label: 'Downloading model' },
  { id: 'verifying', label: 'Verifying file' },
  { id: 'ready', label: 'Ready to use offline' },
];
const READY_HOLD_MS = 1200;
const MINI_MODEL_URL_CONFIGURED = Boolean((process.env.EXPO_PUBLIC_MINI_MODEL_URL || '').trim());

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function augmentOfflineDownloadErrorMessage(message: string): string {
  const lower = message.toLowerCase();
  if (
    /network|internet|connection|unreachable|resolve host|wifi|wi-fi|cellular|timeout|timed out|waiting for network|reconnect/.test(
      lower
    )
  ) {
    return `${message}\n\nTip: Download progress is saved on this device. Connect to Wi‑Fi or cellular, keep the app open when possible, then tap Retry. You can also reopen PocketScholar later and the download should resume automatically.`;
  }
  if (/storage|free space|could not verify free/i.test(lower)) {
    return `${message}\n\nFree up internal storage on this phone or tablet, then try again.`;
  }
  return message;
}

function getStepStatus(stepId: Step, activeStep: Step, failed: boolean) {
  const order: Step[] = ['storage', 'downloading', 'verifying', 'ready'];
  const activeIndex = order.indexOf(activeStep);
  const stepIndex = order.indexOf(stepId);
  if (failed && stepId === activeStep) return 'failed';
  if (stepIndex < activeIndex) return 'done';
  if (stepIndex === activeIndex) return 'active';
  return 'pending';
}

export default function OfflineAiSetupScreen() {
  console.log('OfflineAiSetup rendered');
  const [progress, setProgress] = useState(0);
  const [bytesDownloaded, setBytesDownloaded] = useState(0);
  const [activeStep, setActiveStep] = useState<Step>('storage');
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [storageDetail, setStorageDetail] = useState('');
  const insets = useSafeAreaInsets();

  const totalBytes = 1.6;
  const failed = Boolean(error);
  const statusMessage = failed
    ? error
    : busy
      ? activeStep === 'storage'
        ? storageDetail || 'PocketScholar is preparing private device storage for the offline model.'
        : activeStep === 'permissions'
          ? 'Checking storage access permissions...'
          : activeStep === 'downloading'
            ? `Downloading offline AI model... ${progress}% complete`
            : activeStep === 'verifying'
              ? 'Verifying downloaded file...'
              : 'Preparing offline AI setup...'
      : 'Offline AI is ready. The model is stored in PocketScholar private device storage on this phone.';

  useEffect(() => {
    let active = true;
    try {
      const navigateForward = async () => {
        const {
          data: { session },
        } = await supabase.auth.getSession();
        if (!active) return;
        if (!session) {
          router.replace('/auth' as never);
          return;
        }
        const nextRoute = await getPostAuthRoute();
        if (!active) return;
        router.replace(nextRoute as never);
      };

      const runDownloadFlow = async () => {
        console.log('Offline AI Setup: Starting download flow');
        setBusy(true);
        setError('');
        setActiveStep('storage');

        try {
          if (!MINI_MODEL_URL_CONFIGURED) {
            throw new Error(
              'This build is missing the offline model download link (EXPO_PUBLIC_MINI_MODEL_URL). The developer must set that environment variable before building the app, or you can use Settings to import a model file if that option is available.'
            );
          }
          setActiveStep('downloading');
          console.log('Offline AI Setup: Checking if model already downloaded');
          const initialReadiness = await ensureOnDeviceMiniModelReady({ forceHealthCheck: true, repairIfNeeded: true });
          if (!active) return;
          console.log('Offline AI Setup: Initial readiness:', initialReadiness);
          if (initialReadiness.runtimeReady) {
            setProgress(100);
            setActiveStep('ready');
            await sleep(READY_HOLD_MS);
            if (!active) return;
            await navigateForward();
            return;
          }

          setActiveStep('downloading');
          console.log('Offline AI Setup: Starting model download');

          await downloadModel((percent) => {
            if (!active) return;
            setProgress(percent);
            setBytesDownloaded(parseFloat(((percent / 100) * totalBytes).toFixed(2)));
            if (percent >= 99) setActiveStep('verifying');
          });

          if (!active) return;
          setActiveStep('verifying');
          console.log('Offline AI Setup: Download completed, verifying');

          if (isAndroidOfflineRuntimeEmergencyDisabled()) {
            console.log('Offline AI Setup: Android emergency stopgap active, skipping runtime verification');
            setStorageDetail(getAndroidOfflineRuntimeEmergencyDetail());
            setActiveStep('ready');
            setProgress(100);
            await sleep(READY_HOLD_MS);
            if (!active) return;
            await navigateForward();
            return;
          }

          const completed = await ensureOnDeviceMiniModelReady({ forceHealthCheck: true, repairIfNeeded: true });
          if (!active) return;
          console.log('Offline AI Setup: Verification result:', completed);

          if (completed.runtimeReady) {
            setActiveStep('ready');
            setProgress(100);
            await sleep(READY_HOLD_MS);
            if (!active) return;
            await navigateForward();
            return;
          }

          throw new Error(completed.detail || 'Offline AI download did not finish correctly.');
        } catch (downloadError) {
          if (active) {
            const raw = downloadError instanceof Error ? downloadError.message : 'Offline AI download failed.';
            setError(augmentOfflineDownloadErrorMessage(raw));
          }
        } finally {
          if (active) setBusy(false);
        }
      };

      runDownloadFlow().catch(() => {
        if (active) {
          setBusy(false);
          setError('Offline AI download failed.');
        }
      });
    } catch (error) {
      console.error('Error in OfflineAiSetup useEffect:', error);
    }

    return () => {
      active = false;
    };
  }, []);

  const handleRetry = async () => {
    setBusy(true);
    setError('');
    setProgress(0);
    setBytesDownloaded(0);
    setActiveStep('storage');

    try {
      if (!MINI_MODEL_URL_CONFIGURED) {
        throw new Error(
          'This build is missing the offline model download link (EXPO_PUBLIC_MINI_MODEL_URL). The developer must set that environment variable before building the app.'
        );
      }
      setActiveStep('downloading');

      await downloadModel((percent) => {
        setProgress(percent);
        setBytesDownloaded(parseFloat(((percent / 100) * totalBytes).toFixed(2)));
        if (percent >= 99) setActiveStep('verifying');
      });

      if (isAndroidOfflineRuntimeEmergencyDisabled()) {
        setStorageDetail(getAndroidOfflineRuntimeEmergencyDetail());
        setActiveStep('ready');
        setProgress(100);
        await sleep(READY_HOLD_MS);
        const {
          data: { session },
        } = await supabase.auth.getSession();
        if (!session) {
          router.replace('/auth' as never);
          return;
        }
        const nextRoute = await getPostAuthRoute();
        router.replace(nextRoute as never);
        return;
      }

      const completed = await ensureOnDeviceMiniModelReady({ forceHealthCheck: true, repairIfNeeded: true });
      if (!completed.runtimeReady) throw new Error(completed.detail || 'Offline AI download did not finish correctly.');

      setActiveStep('ready');
      setProgress(100);
      await sleep(READY_HOLD_MS);
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session) {
        router.replace('/auth' as never);
        return;
      }
      const nextRoute = await getPostAuthRoute();
      router.replace(nextRoute as never);
    } catch (retryError) {
      const raw = retryError instanceof Error ? retryError.message : 'Offline AI download failed.';
      setError(augmentOfflineDownloadErrorMessage(raw));
    } finally {
      setBusy(false);
    }
  };

  const handleImport = async () => {
    setBusy(true);
    setError('');

    try {
      const imported = await importOnDeviceMiniModel();
      if (!imported) {
        setBusy(false);
        return;
      }

      setActiveStep('ready');
      setProgress(100);
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session) {
        router.replace('/auth' as never);
        return;
      }
      const nextRoute = await getPostAuthRoute();
      router.replace(nextRoute as never);
    } catch (importError) {
      setError(importError instanceof Error ? importError.message : 'Offline AI import failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleSkip = async () => {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session) {
      router.replace('/auth' as never);
        return;
    }
    router.replace('/' as never);
  };

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#0d0d1a" />
      <View style={[styles.content, { paddingTop: Math.max(insets.top, 24), paddingBottom: Math.max(insets.bottom, 24) }]}>
        <View style={styles.card}>
          <View style={styles.circle}>
            <Text style={styles.pctText}>{failed ? '!' : `${progress}%`}</Text>
          </View>

          <Text style={styles.title}>{failed ? 'Download failed' : 'Setting up Offline AI'}</Text>
          <Text style={styles.subtitle}>{failed ? error : 'Answer questions without internet once installed'}</Text>

          <View style={styles.infoBanner}>
            <Text style={styles.infoBannerText}>{statusMessage}</Text>
          </View>

          <View style={styles.steps}>
            {STEPS.map((step) => {
              const status = getStepStatus(step.id, activeStep, failed);
              const isDownloading = step.id === 'downloading' && status === 'active';
              return (
                <View key={step.id} style={styles.stepRow}>
                  <View
                    style={[
                      styles.dot,
                      status === 'done' && styles.dotDone,
                      status === 'active' && styles.dotActive,
                      status === 'failed' && styles.dotFailed,
                      status === 'pending' && styles.dotPending,
                    ]}
                  />
                  <Text
                    style={[
                      styles.stepLabel,
                      status === 'active' && styles.stepLabelActive,
                      status === 'done' && styles.stepLabelDone,
                    ]}
                  >
                    {isDownloading ? `Downloading model - ${bytesDownloaded}/${totalBytes} GB` : step.label}
                  </Text>
                </View>
              );
            })}
          </View>

          {busy && !failed ? (
            <View style={styles.progressRow}>
              <ActivityIndicator color="#e94560" />
              <Text style={styles.progressText}>{progress > 0 ? `${progress}% complete` : 'Starting download...'}</Text>
            </View>
          ) : null}

          {failed ? (
            <View style={styles.actionStack}>
              <TouchableOpacity style={styles.primaryBtn} onPress={handleRetry} disabled={busy}>
                <Text style={styles.primaryBtnText}>{busy ? 'Retrying...' : 'Retry Download'}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.secondaryBtn} onPress={handleImport} disabled={busy}>
                <Text style={styles.secondaryBtnText}>Import GGUF Instead</Text>
              </TouchableOpacity>
            </View>
          ) : null}

          {!busy && !failed ? (
            <TouchableOpacity style={styles.skipBtn} onPress={handleSkip}>
              <Text style={styles.skipBtnText}>Continue</Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity style={styles.skipBtn} onPress={handleSkip} disabled={busy && !failed}>
              <Text style={styles.skipBtnText}>Skip for now</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0d0d1a' },
  content: { flex: 1, paddingHorizontal: 24, justifyContent: 'center' },
  card: {
    backgroundColor: '#16213e',
    borderRadius: 28,
    borderWidth: 1,
    borderColor: '#1e1e3a',
    paddingHorizontal: 24,
    paddingVertical: 32,
    alignItems: 'center',
    gap: 20,
  },
  circle: {
    width: 90,
    height: 90,
    borderRadius: 45,
    backgroundColor: '#0d0d1a',
    borderWidth: 2,
    borderColor: '#e94560',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pctText: { color: '#e94560', fontSize: 22, fontWeight: '800' },
  title: { color: '#ffffff', fontSize: 20, fontWeight: '800', textAlign: 'center' },
  subtitle: { color: '#a0a0b0', fontSize: 13, textAlign: 'center', lineHeight: 20 },
  infoBanner: {
    width: '100%',
    borderRadius: 16,
    backgroundColor: '#10192f',
    borderWidth: 1,
    borderColor: '#223156',
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  infoBannerText: { color: '#dbe3ff', fontSize: 12, lineHeight: 18, textAlign: 'center' },
  steps: { width: '100%', gap: 12 },
  stepRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  dot: { width: 10, height: 10, borderRadius: 5, flexShrink: 0 },
  dotDone: { backgroundColor: '#e94560' },
  dotActive: {
    backgroundColor: '#e94560',
    shadowColor: '#e94560',
    shadowOpacity: 0.5,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 0 },
    elevation: 4,
  },
  dotFailed: { backgroundColor: '#ef4444' },
  dotPending: { backgroundColor: '#1e1e3a', borderWidth: 1, borderColor: '#333355' },
  stepLabel: { color: '#a0a0b0', fontSize: 13 },
  stepLabelActive: { color: '#ffffff', fontWeight: '700' },
  stepLabelDone: { color: '#6b7280', textDecorationLine: 'line-through' },
  progressRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  progressText: { color: '#dbe3ff', fontSize: 12, fontWeight: '600' },
  actionStack: { width: '100%', gap: 10 },
  primaryBtn: {
    width: '100%',
    backgroundColor: '#e94560',
    borderRadius: 16,
    paddingVertical: 14,
    alignItems: 'center',
  },
  primaryBtnText: { color: '#ffffff', fontSize: 15, fontWeight: '800' },
  secondaryBtn: {
    width: '100%',
    backgroundColor: '#10192f',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#223156',
    paddingVertical: 14,
    alignItems: 'center',
  },
  secondaryBtnText: { color: '#dbe3ff', fontSize: 14, fontWeight: '700' },
  skipBtn: {
    paddingVertical: 8,
    paddingHorizontal: 16,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#2a2a3a',
  },
  skipBtnText: { color: '#6b7280', fontSize: 12 }
});
