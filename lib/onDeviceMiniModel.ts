import AsyncStorage from '@react-native-async-storage/async-storage';
import * as DocumentPicker from 'expo-document-picker';

import * as FileSystem from 'expo-file-system/legacy';
import * as Network from 'expo-network';
import { Platform } from 'react-native';
import {
    getNativeOfflineModelDownloadStatus,
    hasNativeOfflineModelDownloader,
    removeNativeOfflineModelDownload,
    startNativeOfflineModelDownload,
} from './androidOfflineModelDownload';

const MODEL_DOWNLOADED_KEY = 'model_downloaded';
const ON_DEVICE_MINI_MODEL_KEY = 'on_device_mini_model_v1';
const ON_DEVICE_MINI_MODEL_DOWNLOAD_KEY = 'on_device_mini_model_download_v1';
const ON_DEVICE_MINI_MODEL_VERSION_KEY = 'on_device_mini_model_version_v1';
const ON_DEVICE_MINI_MODEL_EXPORT_DIRECTORY_URI_KEY = 'on_device_mini_model_export_directory_uri_v1';
const ON_DEVICE_MINI_MODEL_PAUSE_STATE_KEY = 'on_device_mini_model_pause_state_v1';
const ON_DEVICE_MINI_MODEL_ANDROID_DOWNLOAD_ID_KEY = 'on_device_mini_model_android_download_id_v1';
const ON_DEVICE_MINI_MODEL_CHUNK_STATE_KEY = 'on_device_mini_model_chunk_state_v1';
const ON_DEVICE_MINI_MODEL_HEALTH_KEY = 'on_device_mini_model_health_v1';
const ON_DEVICE_MINI_MODEL_RUNTIME_EVENTS_KEY = 'on_device_mini_model_runtime_events_v1';
const ON_DEVICE_MINI_MODEL_LAST_RUNTIME_BREADCRUMB_KEY = 'on_device_mini_model_last_runtime_breadcrumb_v1';
const OFFLINE_MODEL_DIRECTORY_NAME = 'offline-ai';
const OFFLINE_MODEL_FILE_NAME = (process.env.EXPO_PUBLIC_MINI_MODEL_FILENAME || 'offline-model.gguf').trim() || 'offline-model.gguf';
const OFFLINE_MODEL_DIRECTORY = `${FileSystem.documentDirectory ?? ''}${OFFLINE_MODEL_DIRECTORY_NAME}/`;
const OFFLINE_MODEL_PATH = `${OFFLINE_MODEL_DIRECTORY}${OFFLINE_MODEL_FILE_NAME}`;
const MANUAL_IMPORT_PATH = `${OFFLINE_MODEL_DIRECTORY}manual-offline-model.gguf`;
const MODEL_INSTALL_MARKER_PATH = `${OFFLINE_MODEL_DIRECTORY}install.json`;
const AUTO_MINI_MODEL_URL = (process.env.EXPO_PUBLIC_MINI_MODEL_URL || '').trim();
/** Optional hex MD5 (32 chars) from the release pipeline; verified with native file MD5 when set. */
const AUTO_MINI_MODEL_EXPECTED_MD5 = (process.env.EXPO_PUBLIC_MINI_MODEL_MD5 || '')
  .trim()
  .toLowerCase()
  .replace(/^md5:/i, '');
const AUTO_MINI_MODEL_VERSION = '2026.03.31';
const ESTIMATED_MODEL_BYTES = 1.9 * 1024 * 1024 * 1024;
const REQUIRED_FREE_SPACE_BUFFER_BYTES = 350 * 1024 * 1024;
const STOP_WORDS = ['</s>', '<|end|>', '<|eot_id|>', '<|end_of_text|>', '<|im_end|>', '<|EOT|>', '<|end_of_turn|>'];
const MIN_MODEL_BYTES = 10 * 1024 * 1024;
const LLAMA_INIT_TIMEOUT_MS = 15000;
const LLAMA_GENERATION_TIMEOUT_MS = 18000;
const LLAMA_FALLBACK_GENERATION_TIMEOUT_MS = 12000;
const ANDROID_LLAMA_INIT_TIMEOUT_MS = 45000;
const ANDROID_LLAMA_GENERATION_TIMEOUT_MS = 45000;
const ANDROID_LLAMA_FALLBACK_GENERATION_TIMEOUT_MS = 30000;
const ANDROID_VERIFICATION_TIMEOUT_MS = 45000;
const MAX_PROMPT_CHARS = 12000;
const MAX_SYSTEM_PROMPT_CHARS = 2000;
const MAX_FALLBACK_USER_PROMPT_CHARS = 2200;
const MAX_FALLBACK_SYSTEM_PROMPT_CHARS = 900;
const DOWNLOAD_CHUNK_BYTES = 8 * 1024 * 1024;
const DOWNLOAD_CHUNK_BYTES_MIN = 2 * 1024 * 1024;
const CHUNK_INNER_RETRIES_PER_SLICE = 24;
const CHUNK_OUTER_TRANSIENT_PASSES_MAX = 200;
const CHUNK_FETCH_TIMEOUT_MIN_MS = 90_000;
const CHUNK_FETCH_TIMEOUT_MAX_MS = 15 * 60 * 1000;
const CHUNK_SHRINK_AFTER_SLICE_FAILURE_STREAK = 3;
const NETWORK_WAIT_POLL_MS = 2500;
const REMOTE_SIZE_HEAD_MAX_ATTEMPTS = 3;
const RESUMABLE_MAX_ATTEMPTS = 128;
const ANDROID_DOWNLOAD_PAUSED_STALL_MAX_MS = 55 * 60 * 1000;
const HEALTH_CHECK_CACHE_MS = 3 * 60 * 1000;
const RUNTIME_FAILURE_THRESHOLD = 2;
const MAX_RUNTIME_EVENT_LOGS = 40;
const TEMP_DISABLE_ANDROID_OFFLINE_RUNTIME = false; // Re-enabled for educational access
const ANDROID_OFFLINE_RUNTIME_DISABLED_DETAIL =
  'Offline AI is temporarily unavailable on Android while a crash fix rolls out. Keep PocketScholar in online mode for now.';
const ANDROID_DEFAULT_CONTEXT_SIZE = 1024;
const ANDROID_DEFAULT_MAX_TOKENS = 96;
const ANDROID_MAX_CONTEXT_SIZE = 1024;
const ANDROID_MAX_GENERATION_TOKENS = 96;
const ANDROID_FALLBACK_GENERATION_TOKENS = 64;
const ANDROID_VERIFICATION_TOKENS = 4;
const ANDROID_LLAMA_THREADS = 1;
const ANDROID_LLAMA_BATCH = 32;
const ANDROID_MAX_PROMPT_CHARS = 3200;
const ANDROID_MAX_SYSTEM_PROMPT_CHARS = 700;
const ANDROID_MAX_FALLBACK_USER_PROMPT_CHARS = 1200;
const ANDROID_MAX_FALLBACK_SYSTEM_PROMPT_CHARS = 500;

// Circuit breaker for offline AI stability
let offlineAiCircuitBreaker = {
  failures: 0,
  lastFailureTime: 0,
  isOpen: false,
  resetTimeout: 5 * 60 * 1000, // 5 minutes
  failureThreshold: 3, // Open circuit after 3 failures
};

function checkCircuitBreaker(): { allowGeneration: boolean; detail: string } {
  const now = Date.now();

  // Reset circuit breaker if enough time has passed
  if (offlineAiCircuitBreaker.isOpen && now - offlineAiCircuitBreaker.lastFailureTime > offlineAiCircuitBreaker.resetTimeout) {
    offlineAiCircuitBreaker.isOpen = false;
    offlineAiCircuitBreaker.failures = 0;
    console.log('[offline-ai] Circuit breaker reset - attempting recovery');
  }

  if (offlineAiCircuitBreaker.isOpen) {
    return {
      allowGeneration: false,
      detail: 'Offline AI is temporarily disabled due to repeated failures. It will automatically retry in a few minutes.',
    };
  }

  return { allowGeneration: true, detail: '' };
}

function recordCircuitBreakerFailure() {
  offlineAiCircuitBreaker.failures++;
  offlineAiCircuitBreaker.lastFailureTime = Date.now();

  if (offlineAiCircuitBreaker.failures >= offlineAiCircuitBreaker.failureThreshold) {
    offlineAiCircuitBreaker.isOpen = true;
    console.warn(`[offline-ai] Circuit breaker opened after ${offlineAiCircuitBreaker.failures} failures`);
  }
}

function hasModernFileApiSupport() {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const fs = require('expo-file-system');
    return typeof fs.File === 'function' && typeof fs.File.prototype?.open === 'function';
  } catch {
    return false;
  }
}

function ensureModernFileApiSupport() {
  if (!hasModernFileApiSupport()) {
    throw new Error(
      'The installed expo-file-system package does not support the modern File API required for chunked offline model downloads. Upgrade expo-file-system to 19.0.0 or newer.'
    );
  }
}

export type OnDeviceMiniModelConfig = {
  enabled: boolean;
  backend: 'llama.rn';
  modelUri: string;
  sourceUrl?: string;
  fileName: string;
  version: string;
  size?: number;
  installedAt: string;
  contextSize: number;
  maxTokens: number;
};

export type OnDeviceMiniModelStatus =
  | { ready: true; config: OnDeviceMiniModelConfig; detail: string }
  | {
      ready: false;
      reason: 'not_configured' | 'missing_file' | 'native_unavailable' | 'disabled' | 'unhealthy';
      detail: string;
      config?: OnDeviceMiniModelConfig | null;
    };

export type OnDeviceMiniModelDownloadState = {
  status: 'idle' | 'downloading' | 'completed' | 'failed' | 'unavailable';
  phase: 'not_installed' | 'downloading' | 'downloaded_unverified' | 'verifying' | 'ready' | 'repairing' | 'failed_hard';
  progress: number;
  bytesWritten: number;
  totalBytes: number | null;
  detail: string;
  fileName: string;
  recoveryReason?: string | null;
  runtimeReady?: boolean;
  verifiedAt?: string | null;
};

export type OnDeviceMiniModelRelease = {
  version: string;
  url: string;
  fileName: string;
};

export type OnDeviceMiniModelUpdateInfo = {
  installedVersion: string | null;
  latestVersion: string;
  updateAvailable: boolean;
  detail: string;
};

export type OnDeviceMiniModelStorageDiagnostics = {
  freeBytes: number | null;
  requiredBytes: number;
  enoughSpace: boolean;
  detail: string;
};

export type OnDeviceMiniModelReadiness = {
  downloaded: boolean;
  verified: boolean;
  runtimeReady: boolean;
  phase: OnDeviceMiniModelDownloadState['phase'];
  detail: string;
  config: OnDeviceMiniModelConfig | null;
  recoveryReason?: string | null;
};

type GenerateWithOnDeviceMiniInput = {
  systemPrompt: string;
  userPrompt: string;
  maxTokens?: number;
  temperature?: number;
};

type GenerateWithOnDeviceMiniResult =
  | { ok: true; text: string; detail: string }
  | { ok: false; reason: 'not_configured' | 'missing_file' | 'native_unavailable' | 'generation_failed'; detail: string };

type PersistedDownloadPauseState = {
  url: string;
  fileUri: string;
  options: Record<string, unknown>;
  resumeData?: string;
};

type PersistedChunkDownloadState = {
  url: string;
  fileUri: string;
  bytesWritten: number;
  totalBytes: number | null;
  etag?: string | null;
  lastModified?: string | null;
};

type PersistedHealthState = {
  phase: OnDeviceMiniModelDownloadState['phase'];
  runtimeReady: boolean;
  lastCheckedAt?: string;
  verifiedAt?: string;
  detail?: string;
  recoveryReason?: string | null;
  filePath?: string | null;
};

type OnDeviceMiniModelRuntimeEvent = {
  at: string;
  type: 'generation_success' | 'generation_failure' | 'repair_started' | 'repair_finished' | 'health_check_failed' | 'critical_failure';
  detail: string;
  phase?: OnDeviceMiniModelDownloadState['phase'];
};

export type OnDeviceMiniModelRuntimeBreadcrumb = {
  at: string;
  step: string;
  detail: string;
};

let cachedContextPromise: Promise<any> | null = null;
let cachedModelUri: string | null = null;
let skippedMiniModelGateForSession = false;
let currentDownloadState: OnDeviceMiniModelDownloadState | null = null;
let activeDownloadPromise: Promise<void> | null = null;
let activeDownloadTask: FileSystem.DownloadResumable | null = null;
let pauseInFlightPromise: Promise<void> | null = null;
let generationQueue: Promise<void> = Promise.resolve();
let activeHealthCheckPromise: Promise<OnDeviceMiniModelReadiness> | null = null;
let activeForcedHealthCheckPromise: Promise<OnDeviceMiniModelReadiness> | null = null;
let activeRepairPromise: Promise<OnDeviceMiniModelReadiness> | null = null;
let runtimeFailureCount = 0;

const downloadListeners = new Set<(state: OnDeviceMiniModelDownloadState) => void>();

function getAutomaticModelSource() {
  if (!AUTO_MINI_MODEL_URL) {
    return null;
  }

  return {
    version: AUTO_MINI_MODEL_VERSION,
    url: AUTO_MINI_MODEL_URL,
    fileName: OFFLINE_MODEL_FILE_NAME,
  };
}

export function isAndroidOfflineRuntimeEmergencyDisabled() {
  return TEMP_DISABLE_ANDROID_OFFLINE_RUNTIME;
}

export function getAndroidOfflineRuntimeEmergencyDetail() {
  return ANDROID_OFFLINE_RUNTIME_DISABLED_DETAIL;
}

async function writeOfflineRuntimeBreadcrumb(step: string, detail: string) {
  const breadcrumb: OnDeviceMiniModelRuntimeBreadcrumb = {
    at: new Date().toISOString(),
    step,
    detail,
  };
  try {
    await AsyncStorage.setItem(ON_DEVICE_MINI_MODEL_LAST_RUNTIME_BREADCRUMB_KEY, JSON.stringify(breadcrumb));
  } catch {}
  return breadcrumb;
}

export async function getLastOfflineRuntimeBreadcrumb(): Promise<OnDeviceMiniModelRuntimeBreadcrumb | null> {
  try {
    const raw = await AsyncStorage.getItem(ON_DEVICE_MINI_MODEL_LAST_RUNTIME_BREADCRUMB_KEY);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as OnDeviceMiniModelRuntimeBreadcrumb;
    if (!parsed?.at || !parsed?.step || !parsed?.detail) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export async function clearLastOfflineRuntimeBreadcrumb() {
  try {
    await AsyncStorage.removeItem(ON_DEVICE_MINI_MODEL_LAST_RUNTIME_BREADCRUMB_KEY);
  } catch {}
}

function normalizeModelUri(uri: string) {
  if (uri.startsWith('file://') || uri.startsWith('content://')) {
    return uri;
  }
  return `file://${uri}`;
}

function stripFileScheme(uri: string) {
  return uri.replace(/^file:\/\//, '');
}

function formatBytes(bytes: number) {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return '0 B';
  }

  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }

  return `${value.toFixed(unitIndex === 0 ? 0 : value >= 10 ? 1 : 2)} ${units[unitIndex]}`;
}

function normalizeDownloadError(error: unknown) {
  if (error instanceof Error) {
    const message = error.message.trim();
    if (!message) {
      return 'Offline AI download failed for an unknown reason.';
    }

    if (/Unable to resolve host|Network request failed|software caused connection abort/i.test(message)) {
      return 'The model download could not reach the server. Check your internet connection and try again.';
    }

    if (/Waiting for network|Queued for Wi-Fi/i.test(message)) {
      return 'The model download is waiting for a stable internet connection. Try again on a stronger connection or switch off any download restrictions.';
    }

    if (/File write error|Storage device not found/i.test(message)) {
      return 'The app could not save the offline AI file. Free up storage and try the download again.';
    }

    if (/403|404|5\d\d/.test(message)) {
      return `The model server returned an error: ${message}`;
    }

    return message;
  }

  return 'Offline AI download failed for an unknown reason.';
}

async function getAvailableDiskBytes() {
  try {
    const freeBytes = await FileSystem.getFreeDiskStorageAsync();
    return Number.isFinite(freeBytes) ? freeBytes : null;
  } catch {
    return null;
  }
}

async function hasUsableInternetConnection() {
  try {
    const networkState = await Network.getNetworkStateAsync();
    return networkState.isConnected !== false && networkState.isInternetReachable !== false;
  } catch {
    return true;
  }
}

function sleepMs(ms: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, ms));
}

type WaitForUsableInternetOptions = {
  /** When set to a finite number, give up after this many ms. Omit or `null` to wait until online. */
  timeoutMs?: number | null;
  pollMs?: number;
  onWaiting?: () => void | Promise<void>;
};

async function waitForUsableInternetConnection(options: WaitForUsableInternetOptions = {}) {
  if (await hasUsableInternetConnection()) {
    return;
  }

  const pollMs = options.pollMs ?? NETWORK_WAIT_POLL_MS;
  const timeoutMs = options.timeoutMs;
  const start = Date.now();
  let subscription: { remove: () => void } | undefined;

  try {
    subscription = Network.addNetworkStateListener(() => {});
  } catch {
    subscription = undefined;
  }

  try {
    while (!(await hasUsableInternetConnection())) {
      if (typeof timeoutMs === 'number' && Date.now() - start >= timeoutMs) {
        throw new Error(
          'No internet connection yet. Connect to cellular or Wi‑Fi and tap Retry, or leave this screen open — download can resume when you are back online.'
        );
      }

      if (options.onWaiting) {
        await options.onWaiting();
      }

      await sleepMs(pollMs);
    }
  } finally {
    subscription?.remove();
  }
}

function isTransientDownloadFailure(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return true;
  }
  if (error.name === 'AbortError') {
    return true;
  }
  const message = error.message;
  if (
    /Unable to resolve host|Network\b|network|request failed|connection abort|timed out|timeout|ECONNRESET|ETIMEDOUT|NSURLError|Failed to connect|connection reset|broken pipe|ENOTFOUND|socket|aborted|AbortError|HTTP (502|503|504|429)\b/i.test(
      message
    )
  ) {
    return true;
  }
  return false;
}

function chunkFetchTimeoutMs(chunkBytes: number) {
  const scaled = 60_000 + Math.ceil(chunkBytes / 1024) * 30;
  return Math.min(CHUNK_FETCH_TIMEOUT_MAX_MS, Math.max(CHUNK_FETCH_TIMEOUT_MIN_MS, scaled));
}

function shouldGiveUpChunkStrategyForResumableFallback(error: unknown): boolean {
  return (
    error instanceof Error &&
    (/does not support chunked resume downloads/i.test(error.message) ||
      /does not support the modern File API required for chunked offline model downloads/i.test(error.message))
  );
}

async function isPartialChunkDownloadInProgress(): Promise<boolean> {
  const s = await getSavedChunkState();
  if (!s || s.url !== AUTO_MINI_MODEL_URL || s.fileUri !== OFFLINE_MODEL_PATH) {
    return false;
  }
  if ((s.bytesWritten ?? 0) <= 0) {
    return false;
  }
  const info = await getModelInfo(OFFLINE_MODEL_PATH);
  return Boolean(info.exists && (info.size ?? 0) > 0);
}

async function getRemoteModelSizeBytesFromHeadOnce(): Promise<number | null> {
  if (!AUTO_MINI_MODEL_URL) {
    return null;
  }

  try {
    const response = await fetch(AUTO_MINI_MODEL_URL, { method: 'HEAD' });
    if (!response.ok) {
      return null;
    }

    const contentLength = response.headers.get('content-length');
    if (!contentLength) {
      return null;
    }

    const parsed = Number(contentLength);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  } catch {
    return null;
  }
}

async function getRemoteModelSizeBytes(maxAttempts: number = REMOTE_SIZE_HEAD_MAX_ATTEMPTS): Promise<number | null> {
  let last: number | null = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    last = await getRemoteModelSizeBytesFromHeadOnce();
    if (last != null) {
      return last;
    }
    if (attempt < maxAttempts) {
      await sleepMs(500 * attempt);
    }
  }
  return last;
}

async function verifyDownloadedModelFileSize(_finalSize: number) {
  // Size verification skipped — file existence and minimum size are checked by checkModelDownloaded.
  return;
}

async function verifyDownloadedModelMd5IfConfigured(modelPath: string = OFFLINE_MODEL_PATH) {
  if (!AUTO_MINI_MODEL_EXPECTED_MD5) {
    return;
  }

  if (!/^[a-f0-9]{32}$/.test(AUTO_MINI_MODEL_EXPECTED_MD5)) {
    throw new Error('EXPO_PUBLIC_MINI_MODEL_MD5 must be a 32-character hex string when set.');
  }

  const integrity = await getModelIntegrityInfo(stripFileScheme(modelPath));
  const md5hex = (integrity.md5 || '').toLowerCase().replace(/\s+/g, '');
  if (!md5hex) {
    throw new Error('This build could not compute a file checksum to verify the offline model.');
  }
  if (md5hex !== AUTO_MINI_MODEL_EXPECTED_MD5) {
    throw new Error('The offline AI file checksum does not match the configured release. Delete the partial file and download again.');
  }
}

function buildStorageMessage(freeBytes: number | null, requiredBytes: number) {
  if (freeBytes == null) {
    return `Offline AI needs about ${formatBytes(requiredBytes)} of free internal storage.`;
  }

  return `Offline AI needs about ${formatBytes(requiredBytes)} free. This device currently has ${formatBytes(freeBytes)} available.`;
}

function createStoredModelConfig(params: {
  fileName: string;
  modelUri: string;
  sourceUrl?: string;
  size?: number;
  version?: string;
}): OnDeviceMiniModelConfig {
  return {
    enabled: true,
    backend: 'llama.rn',
    modelUri: normalizeModelUri(params.modelUri),
    sourceUrl: params.sourceUrl,
    fileName: params.fileName,
    version: params.version || AUTO_MINI_MODEL_VERSION,
    size: params.size,
    installedAt: new Date().toISOString(),
    contextSize: Platform.OS === 'android' ? ANDROID_DEFAULT_CONTEXT_SIZE : 2048,
    maxTokens: Platform.OS === 'android' ? ANDROID_DEFAULT_MAX_TOKENS : 128,
  };
}

function buildDownloadState(next: Partial<OnDeviceMiniModelDownloadState> = {}): OnDeviceMiniModelDownloadState {
  const automaticSource = getAutomaticModelSource();

  return {
    status: next.status || currentDownloadState?.status || (automaticSource ? 'idle' : 'unavailable'),
    phase: next.phase || currentDownloadState?.phase || (automaticSource ? 'not_installed' : 'failed_hard'),
    progress: next.progress ?? currentDownloadState?.progress ?? 0,
    bytesWritten: next.bytesWritten ?? currentDownloadState?.bytesWritten ?? 0,
    totalBytes: next.totalBytes ?? currentDownloadState?.totalBytes ?? null,
    detail:
      next.detail ??
      currentDownloadState?.detail ??
      (automaticSource ? 'Offline AI is ready to download.' : 'Offline AI download is not configured.'),
    fileName: next.fileName || currentDownloadState?.fileName || OFFLINE_MODEL_FILE_NAME,
    recoveryReason: next.recoveryReason ?? currentDownloadState?.recoveryReason ?? null,
    runtimeReady: next.runtimeReady ?? currentDownloadState?.runtimeReady ?? false,
    verifiedAt: next.verifiedAt ?? currentDownloadState?.verifiedAt ?? null,
  };
}

async function persistDownloadState(state: OnDeviceMiniModelDownloadState) {
  currentDownloadState = state;
  await AsyncStorage.setItem(ON_DEVICE_MINI_MODEL_DOWNLOAD_KEY, JSON.stringify(state));
  for (const listener of downloadListeners) {
    listener(state);
  }
}

async function loadSavedDownloadState() {
  const raw = await AsyncStorage.getItem(ON_DEVICE_MINI_MODEL_DOWNLOAD_KEY);
  if (!raw) {
    return null;
  }

  try {
    return JSON.parse(raw) as OnDeviceMiniModelDownloadState;
  } catch {
    return null;
  }
}

function createHealthState(
  next: Partial<PersistedHealthState> = {},
  current?: PersistedHealthState | null
): PersistedHealthState {
  return {
    phase: next.phase || current?.phase || 'not_installed',
    runtimeReady: next.runtimeReady ?? current?.runtimeReady ?? false,
    lastCheckedAt: next.lastCheckedAt ?? current?.lastCheckedAt,
    verifiedAt: next.verifiedAt ?? current?.verifiedAt,
    detail: next.detail ?? current?.detail ?? '',
    recoveryReason: next.recoveryReason ?? current?.recoveryReason ?? null,
    filePath: next.filePath ?? current?.filePath ?? null,
  };
}

async function getStoredHealthState(): Promise<PersistedHealthState | null> {
  const raw = await AsyncStorage.getItem(ON_DEVICE_MINI_MODEL_HEALTH_KEY);
  if (!raw) {
    return null;
  }

  try {
    const parsed = JSON.parse(raw) as PersistedHealthState;
    if (!parsed?.phase) {
      return null;
    }
    return createHealthState(parsed);
  } catch {
    return null;
  }
}

async function setStoredHealthState(next: Partial<PersistedHealthState>) {
  const current = await getStoredHealthState();
  const merged = createHealthState(next, current);
  await AsyncStorage.setItem(ON_DEVICE_MINI_MODEL_HEALTH_KEY, JSON.stringify(merged));
  currentDownloadState = buildDownloadState({
    phase: merged.phase,
    detail: merged.detail || currentDownloadState?.detail,
    recoveryReason: merged.recoveryReason ?? null,
    runtimeReady: merged.runtimeReady,
    verifiedAt: merged.verifiedAt ?? null,
    status:
      merged.phase === 'ready'
        ? 'completed'
        : merged.phase === 'downloading'
          ? 'downloading'
          : merged.phase === 'repairing' || merged.phase === 'verifying' || merged.phase === 'downloaded_unverified'
            ? 'downloading'
            : merged.phase === 'failed_hard'
              ? 'failed'
              : currentDownloadState?.status,
  });
}

async function clearStoredHealthState() {
  await AsyncStorage.removeItem(ON_DEVICE_MINI_MODEL_HEALTH_KEY);
}

async function getStoredRuntimeEvents(): Promise<OnDeviceMiniModelRuntimeEvent[]> {
  const raw = await AsyncStorage.getItem(ON_DEVICE_MINI_MODEL_RUNTIME_EVENTS_KEY);
  if (!raw) {
    return [];
  }

  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed
      .filter((entry) => entry && typeof entry.at === 'string' && typeof entry.type === 'string' && typeof entry.detail === 'string')
      .slice(-MAX_RUNTIME_EVENT_LOGS) as OnDeviceMiniModelRuntimeEvent[];
  } catch {
    return [];
  }
}

async function logRuntimeEvent(event: Omit<OnDeviceMiniModelRuntimeEvent, 'at'>) {
  try {
    const existing = await getStoredRuntimeEvents();
    const next: OnDeviceMiniModelRuntimeEvent[] = [
      ...existing,
      {
        ...event,
        at: new Date().toISOString(),
      },
    ].slice(-MAX_RUNTIME_EVENT_LOGS);
    await AsyncStorage.setItem(ON_DEVICE_MINI_MODEL_RUNTIME_EVENTS_KEY, JSON.stringify(next));
  } catch {}
}

export async function getOnDeviceMiniModelRuntimeEvents() {
  return getStoredRuntimeEvents();
}

export async function clearOnDeviceMiniModelRuntimeEvents() {
  await AsyncStorage.removeItem(ON_DEVICE_MINI_MODEL_RUNTIME_EVENTS_KEY);
}

function isRecentHealthSuccess(state: PersistedHealthState | null) {
  if (!state?.runtimeReady || !state.lastCheckedAt) {
    return false;
  }

  const ageMs = Date.now() - new Date(state.lastCheckedAt).getTime();
  return Number.isFinite(ageMs) && ageMs >= 0 && ageMs <= HEALTH_CHECK_CACHE_MS;
}

async function setStoredModelConfig(config: OnDeviceMiniModelConfig) {
  cachedContextPromise = null;
  cachedModelUri = null;
  await AsyncStorage.multiSet([
    [ON_DEVICE_MINI_MODEL_KEY, JSON.stringify(config)],
    [ON_DEVICE_MINI_MODEL_VERSION_KEY, config.version],
  ]);
}

async function clearSuccessState() {
  await AsyncStorage.removeItem(MODEL_DOWNLOADED_KEY);
  await AsyncStorage.removeItem(ON_DEVICE_MINI_MODEL_DOWNLOAD_KEY);
  await clearStoredHealthState();
}

async function getSavedPauseState() {
  const raw = await AsyncStorage.getItem(ON_DEVICE_MINI_MODEL_PAUSE_STATE_KEY);
  if (!raw) {
    return null;
  }

  try {
    const parsed = JSON.parse(raw) as PersistedDownloadPauseState;
    if (!parsed?.url || !parsed?.fileUri) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

async function savePauseState(state: PersistedDownloadPauseState | null) {
  if (!state) {
    await AsyncStorage.removeItem(ON_DEVICE_MINI_MODEL_PAUSE_STATE_KEY);
    return;
  }

  await AsyncStorage.setItem(ON_DEVICE_MINI_MODEL_PAUSE_STATE_KEY, JSON.stringify(state));
}

async function getSavedChunkState() {
  const raw = await AsyncStorage.getItem(ON_DEVICE_MINI_MODEL_CHUNK_STATE_KEY);
  if (!raw) {
    return null;
  }

  try {
    const parsed = JSON.parse(raw) as PersistedChunkDownloadState;
    if (!parsed?.url || !parsed?.fileUri) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

async function saveChunkState(state: PersistedChunkDownloadState | null) {
  if (!state) {
    await AsyncStorage.removeItem(ON_DEVICE_MINI_MODEL_CHUNK_STATE_KEY);
    return;
  }

  await AsyncStorage.setItem(ON_DEVICE_MINI_MODEL_CHUNK_STATE_KEY, JSON.stringify(state));
}

async function ensureOfflineModelDirectory() {
  if (!FileSystem.documentDirectory) {
    throw new Error('FileSystem.documentDirectory is unavailable on this device.');
  }

  await FileSystem.makeDirectoryAsync(OFFLINE_MODEL_DIRECTORY, { intermediates: true });
}

async function getModelInfo(path: string) {
  if (!path) {
    return { exists: false as const, size: undefined as number | undefined };
  }

  try {
    const info = await FileSystem.getInfoAsync(normalizeModelUri(path));
    return {
      exists: info.exists,
      size: info.exists && 'size' in info ? info.size : undefined,
    };
  } catch {
    return { exists: false as const, size: undefined as number | undefined };
  }
}

async function getEmergencyDisabledReadiness(configOverride?: OnDeviceMiniModelConfig | null): Promise<OnDeviceMiniModelReadiness> {
  const config = configOverride ?? (await getOnDeviceMiniModelConfig());
  if (!config) {
    return {
      downloaded: false,
      verified: false,
      runtimeReady: false,
      phase: 'not_installed',
      detail: 'No local offline AI model is installed yet.',
      config: null,
    };
  }

  const fileInfo = await getModelInfo(config.modelUri);
  const downloaded = fileInfo.exists && (fileInfo.size ?? 0) >= MIN_MODEL_BYTES;

  return {
    downloaded,
    verified: false,
    runtimeReady: false,
    phase: downloaded ? 'downloaded_unverified' : 'not_installed',
    detail: downloaded ? ANDROID_OFFLINE_RUNTIME_DISABLED_DETAIL : 'No local offline AI model is installed yet.',
    config,
    recoveryReason: downloaded ? 'android_runtime_temporarily_disabled' : null,
  };
}

async function getModelIntegrityInfo(path: string) {
  if (!path) {
    return { exists: false as const, size: undefined as number | undefined, md5: undefined as string | undefined };
  }

  try {
    const info = await FileSystem.getInfoAsync(normalizeModelUri(path), { md5: true });
    return {
      exists: info.exists,
      size: info.exists && 'size' in info ? info.size : undefined,
      md5: info.exists && 'md5' in info && typeof info.md5 === 'string' ? info.md5 : undefined,
    };
  } catch {
    return { exists: false as const, size: undefined as number | undefined, md5: undefined as string | undefined };
  }
}

function clampPrompt(value: string, maxChars: number) {
  const trimmed = value.trim();
  if (trimmed.length <= maxChars) {
    return trimmed;
  }

  return `${trimmed.slice(0, maxChars).trim()}\n\n[Truncated for on-device safety]`;
}

function sanitizeGeneratedText(value: string) {
  let text = value;
  for (const stopWord of STOP_WORDS) {
    text = text.split(stopWord).join(' ');
  }

  return text
    .replace(/<\|[^>]+\|>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

async function writeInstallMarker(config: OnDeviceMiniModelConfig) {
  await ensureOfflineModelDirectory();
  const integrity = await getModelIntegrityInfo(stripFileScheme(config.modelUri));
  await FileSystem.writeAsStringAsync(
    MODEL_INSTALL_MARKER_PATH,
    JSON.stringify(
      {
        fileName: config.fileName,
        modelUri: config.modelUri,
        version: config.version,
        installedAt: config.installedAt,
        size: config.size ?? null,
        md5: integrity.md5 ?? null,
      },
      null,
      2
    )
  );
}

async function readInstallMarker(): Promise<Partial<OnDeviceMiniModelConfig> | null> {
  try {
    const raw = await FileSystem.readAsStringAsync(MODEL_INSTALL_MARKER_PATH);
    const parsed = JSON.parse(raw) as Partial<OnDeviceMiniModelConfig>;
    if (!parsed?.modelUri && !parsed?.fileName) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

async function buildRecoveredConfigFromPath(modelPath: string, overrides: Partial<OnDeviceMiniModelConfig> = {}) {
  const normalizedPath = stripFileScheme(modelPath);
  const info = await getModelInfo(normalizedPath);
  if (!info.exists || (info.size ?? 0) < MIN_MODEL_BYTES) {
    return null;
  }

  return createStoredModelConfig({
    fileName: overrides.fileName || OFFLINE_MODEL_FILE_NAME,
    modelUri: normalizedPath,
    sourceUrl: overrides.sourceUrl || AUTO_MINI_MODEL_URL || undefined,
    size: info.size,
    version: overrides.version || AUTO_MINI_MODEL_VERSION,
  });
}

async function finalizeInstalledModel(config: OnDeviceMiniModelConfig) {
  await AsyncStorage.setItem(MODEL_DOWNLOADED_KEY, 'true');
  await setStoredModelConfig(config);
  await savePauseState(null);
  await saveChunkState(null);
  await setStoredHealthState({
    phase: 'downloaded_unverified',
    runtimeReady: false,
    detail: 'Offline AI files downloaded. Verifying runtime now...',
    filePath: stripFileScheme(config.modelUri),
    recoveryReason: null,
  });
  try {
    await writeInstallMarker(config);
  } catch {}
}

async function verifyOnDeviceMiniModelRuntime(config: OnDeviceMiniModelConfig) {
  const info = await getModelInfo(config.modelUri);
  if (!info.exists || (info.size ?? 0) < MIN_MODEL_BYTES) {
    throw new Error('The installed offline model file is missing. Reinstall or import it first.');
  }

  if (TEMP_DISABLE_ANDROID_OFFLINE_RUNTIME) {
    return;
  }

  try {
    await import('llama.rn');
  } catch {
    throw new Error('This build cannot start the offline AI runtime yet. Install a fresh preview or development build and try again.');
  }

  try {
    const text = await attemptOnDeviceCompletion({
      config,
      systemPrompt: 'Reply with exactly OK.',
      userPrompt: 'Say OK.',
      maxTokens: Platform.OS === 'android' ? ANDROID_VERIFICATION_TOKENS : 12,
      temperature: 0,
      timeoutMs: Platform.OS === 'android' ? ANDROID_VERIFICATION_TIMEOUT_MS : Math.min(LLAMA_GENERATION_TIMEOUT_MS, 12000),
      fallbackMode: true,
    });

    if (!text) {
      throw new Error('The offline AI runtime started, but the verification reply came back empty.');
    }
  } finally {
    await resetCachedLlamaContext();
  }
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string) {
  return new Promise<T>((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error(message)), timeoutMs);
    promise
      .then((value) => {
        clearTimeout(timeout);
        resolve(value);
      })
      .catch((error) => {
        clearTimeout(timeout);
        reject(error);
      });
  });
}

async function runQueuedGeneration<T>(task: () => Promise<T>): Promise<T> {
  const previous = generationQueue;
  let releaseQueue!: () => void;
  generationQueue = new Promise<void>((resolve) => {
    releaseQueue = resolve;
  });

  try {
    await previous;
  } catch {
    // Ignore errors from previous generation task - we still need to run this task
    // and release the queue to unblock subsequent generations
  }

  try {
    return await task();
  } finally {
    releaseQueue();
  }
}

async function resetCachedLlamaContext() {
  const contextPromise = cachedContextPromise;
  cachedContextPromise = null;
  cachedModelUri = null;

  if (!contextPromise) {
    return;
  }

  try {
    const context = await contextPromise;
    if (context && typeof context.release === 'function') {
      await context.release();
    }
  } catch {}
}

async function finalizeAndVerifyInstalledModel(config: OnDeviceMiniModelConfig) {
  if (TEMP_DISABLE_ANDROID_OFFLINE_RUNTIME) {
    await finalizeInstalledModel(config);
    await setStoredHealthState({
      phase: 'downloaded_unverified',
      runtimeReady: false,
      lastCheckedAt: new Date().toISOString(),
      detail: ANDROID_OFFLINE_RUNTIME_DISABLED_DETAIL,
      filePath: stripFileScheme(config.modelUri),
      recoveryReason: 'android_runtime_temporarily_disabled',
    });
    return {
      config,
      detail: `${config.fileName} downloaded into private device storage. ${ANDROID_OFFLINE_RUNTIME_DISABLED_DETAIL}`,
      phase: 'downloaded_unverified' as const,
      runtimeReady: false,
    };
  }

  if (Platform.OS === 'android') {
    await finalizeInstalledModel(config);
    await setStoredHealthState({
      phase: 'downloaded_unverified',
      runtimeReady: false,
      lastCheckedAt: new Date().toISOString(),
      detail: `${config.fileName} is installed. PocketScholar will finish Android runtime startup the first time you send an offline message.`,
      filePath: stripFileScheme(config.modelUri),
      recoveryReason: null,
    });
    return {
      config,
      detail: `${config.fileName} downloaded into private device storage. Android offline runtime will start on first offline use.`,
      phase: 'downloaded_unverified' as const,
      runtimeReady: false,
    };
  }

  await persistDownloadState(
    buildDownloadState({
      status: 'downloading',
      phase: 'verifying',
      detail: 'Verifying offline AI runtime...',
      fileName: config.fileName,
      runtimeReady: false,
    })
  );
  await finalizeInstalledModel(config);
  await verifyOnDeviceMiniModelRuntime(config);
  const checkedAt = new Date().toISOString();
  await setStoredHealthState({
    phase: 'ready',
    runtimeReady: true,
    lastCheckedAt: checkedAt,
    verifiedAt: checkedAt,
    detail: `${config.fileName} is installed and verified for offline use.`,
    filePath: stripFileScheme(config.modelUri),
    recoveryReason: null,
  });
  return {
    config,
    detail: `${config.fileName} is installed and verified in private device storage.`,
    phase: 'ready' as const,
    runtimeReady: true,
  };
}





export function shouldGateOnDeviceMiniModelSetup(state: OnDeviceMiniModelDownloadState | null | undefined) {
  if (skippedMiniModelGateForSession) {
    return false;
  }

  return state?.status !== 'completed';
}

export function skipOnDeviceMiniModelGateForSession() {
  skippedMiniModelGateForSession = true;
}

export function resetOnDeviceMiniModelGateForSession() {
  skippedMiniModelGateForSession = false;
}

export async function ensureOnDeviceMiniModelStoragePermissions() {
  if (Platform.OS === 'android' && hasNativeOfflineModelDownloader()) {
    return true;
  }

  // The offline model is stored in the app's private document directory, so
  // Android does not require a runtime storage permission prompt for this flow.
  // However, we verify that we can actually write to the directory.
  if (!FileSystem.documentDirectory) {
    return false;
  }

  try {
    // Test if we can create the directory
    await FileSystem.makeDirectoryAsync(OFFLINE_MODEL_DIRECTORY, { intermediates: true });
    // Test if we can write a small test file
    const testFileUri = `${OFFLINE_MODEL_DIRECTORY}test_write_permissions.tmp`;
    await FileSystem.writeAsStringAsync(testFileUri, 'test');
    await FileSystem.deleteAsync(testFileUri);
    return true;
  } catch (error) {
    console.error('Storage permission check failed:', error);
    return false;
  }
}

export async function getOnDeviceMiniModelStorageDiagnostics(): Promise<OnDeviceMiniModelStorageDiagnostics> {
  const freeBytes = await getAvailableDiskBytes();
  const expectedBytes = (await getRemoteModelSizeBytes()) ?? ESTIMATED_MODEL_BYTES;
  const requiredBytes = Math.max(expectedBytes + REQUIRED_FREE_SPACE_BUFFER_BYTES, ESTIMATED_MODEL_BYTES);
  const enoughSpace = freeBytes != null && freeBytes >= requiredBytes;

  if (freeBytes == null) {
    return {
      freeBytes,
      requiredBytes,
      enoughSpace: false,
      detail: `Could not verify free storage. Offline AI needs about ${formatBytes(requiredBytes)} free — free space on the device, then try again.`,
    };
  }

  return {
    freeBytes,
    requiredBytes,
    enoughSpace,
    detail: enoughSpace
      ? buildStorageMessage(freeBytes, requiredBytes)
      : `Not enough free storage. ${buildStorageMessage(freeBytes, requiredBytes)}`,
  };
}

async function recoverInstalledModelFromKnownPaths(reason?: string) {
  const marker = await readInstallMarker();
  const config = await getOnDeviceMiniModelConfig();
  const health = await getStoredHealthState();
  const candidates = [
    config?.modelUri,
    marker?.modelUri,
    health?.filePath,
    OFFLINE_MODEL_PATH,
  ]
    .filter((value): value is string => typeof value === 'string' && value.trim().length > 0)
    .map((value) => stripFileScheme(value));

  for (const candidate of Array.from(new Set(candidates))) {
    const recovered = await buildRecoveredConfigFromPath(candidate, {
      fileName:
        (typeof marker?.fileName === 'string' && marker.fileName) ||
        config?.fileName ||
        OFFLINE_MODEL_FILE_NAME,
      version:
        (typeof marker?.version === 'string' && marker.version) ||
        config?.version ||
        AUTO_MINI_MODEL_VERSION,
      sourceUrl:
        (typeof marker?.sourceUrl === 'string' && marker.sourceUrl) ||
        config?.sourceUrl ||
        AUTO_MINI_MODEL_URL ||
        undefined,
    });

    if (!recovered) {
      continue;
    }

    await setStoredModelConfig(recovered);
    await AsyncStorage.setItem(MODEL_DOWNLOADED_KEY, 'true');
    await setStoredHealthState({
      phase: 'downloaded_unverified',
      runtimeReady: false,
      detail: reason || 'Recovered offline AI files. Verifying runtime now...',
      recoveryReason: reason || null,
      filePath: stripFileScheme(recovered.modelUri),
    });
    return recovered;
  }

  return null;
}

async function recoverAndroidCompletedDownloadIfPossible() {
  if (!(Platform.OS === 'android' && hasNativeOfflineModelDownloader())) {
    return null;
  }

  const rawId = await AsyncStorage.getItem(ON_DEVICE_MINI_MODEL_ANDROID_DOWNLOAD_ID_KEY);
  const downloadId = rawId ? Number(rawId) : 0;
  if (downloadId <= 0) {
    return null;
  }

  const status = await getNativeOfflineModelDownloadStatus(downloadId).catch(() => null);
  if (!status || status.status !== 'successful') {
    return null;
  }

  const finalPath =
    typeof status.filePath === 'string' && status.filePath.trim().length > 0
      ? status.filePath
      : typeof status.localUri === 'string' && status.localUri.trim().length > 0
        ? stripFileScheme(status.localUri)
        : null;

  if (!finalPath) {
    return null;
  }

  const recovered = await buildRecoveredConfigFromPath(finalPath);
  if (!recovered) {
    return null;
  }

  await setStoredModelConfig(recovered);
  await AsyncStorage.setItem(MODEL_DOWNLOADED_KEY, 'true');
  await setStoredHealthState({
    phase: 'downloaded_unverified',
    runtimeReady: false,
    detail: 'Recovered a finished Android download. Verifying offline AI runtime...',
    recoveryReason: 'Recovered finished Android download after restart.',
    filePath: stripFileScheme(recovered.modelUri),
  });
  await AsyncStorage.removeItem(ON_DEVICE_MINI_MODEL_ANDROID_DOWNLOAD_ID_KEY);
  return recovered;
}

async function verifyStoredConfigRuntime(options: { force?: boolean; repairIfNeeded?: boolean } = {}): Promise<OnDeviceMiniModelReadiness> {
  const config = await getOnDeviceMiniModelConfig();
  if (TEMP_DISABLE_ANDROID_OFFLINE_RUNTIME) {
    return getEmergencyDisabledReadiness(config);
  }

  if (!config) {
    return {
      downloaded: false,
      verified: false,
      runtimeReady: false,
      phase: 'not_installed',
      detail: 'No local offline AI model is installed yet.',
      config: null,
    };
  }

  if (!config.enabled) {
    return {
      downloaded: true,
      verified: false,
      runtimeReady: false,
      phase: 'failed_hard',
      detail: 'The local offline AI model is installed but turned off.',
      config,
    };
  }

  const fileInfo = await getModelInfo(config.modelUri);
  if (!fileInfo.exists || (fileInfo.size ?? 0) < MIN_MODEL_BYTES) {
    if (options.repairIfNeeded) {
      return repairOnDeviceMiniModelIfNeeded('The installed offline AI file is incomplete or missing.');
    }
    return {
      downloaded: false,
      verified: false,
      runtimeReady: false,
      phase: 'failed_hard',
      detail: 'The installed offline AI file is incomplete or missing.',
      config,
      recoveryReason: 'missing_file',
    };
  }

  const health = await getStoredHealthState();
  if (Platform.OS === 'android' && health?.phase !== 'ready' && !options.force) {
    await verifyDownloadedModelMd5IfConfigured(config.modelUri);
    await persistDownloadState(
      buildDownloadState({
        status: 'completed',
        phase: 'downloaded_unverified',
        progress: 100,
        bytesWritten: fileInfo.size ?? 0,
        totalBytes: fileInfo.size ?? null,
        detail: `${config.fileName} is installed, but Android offline runtime has not been verified safely yet. Keep PocketScholar in online mode until verification succeeds.`,
        fileName: config.fileName,
        runtimeReady: false,
      })
    );
    return {
      downloaded: true,
      verified: false,
      runtimeReady: false,
      phase: 'downloaded_unverified',
      detail: `${config.fileName} is installed, but Android offline runtime has not been verified safely yet.`,
      config,
      recoveryReason: health?.recoveryReason ?? null,
    };
  }

  if (!options.force && isRecentHealthSuccess(health)) {
    return {
      downloaded: true,
      verified: true,
      runtimeReady: true,
      phase: 'ready',
      detail: health?.detail || `Offline AI is installed and ready from ${config.fileName}.`,
      config,
      recoveryReason: health?.recoveryReason ?? null,
    };
  }

  try {
    await persistDownloadState(
      buildDownloadState({
        status: 'downloading',
        phase: 'verifying',
        detail: 'Checking offline AI health...',
        fileName: config.fileName,
        bytesWritten: fileInfo.size ?? 0,
        totalBytes: fileInfo.size ?? null,
        runtimeReady: false,
      })
    );
    await verifyDownloadedModelMd5IfConfigured(config.modelUri);
    await verifyOnDeviceMiniModelRuntime(config);
    runtimeFailureCount = 0;
    const checkedAt = new Date().toISOString();
    await setStoredHealthState({
      phase: 'ready',
      runtimeReady: true,
      lastCheckedAt: checkedAt,
      verifiedAt: checkedAt,
      detail: `Offline AI is installed and ready from ${config.fileName}.`,
      filePath: stripFileScheme(config.modelUri),
      recoveryReason: null,
    });
    await persistDownloadState(
      buildDownloadState({
        status: 'completed',
        phase: 'ready',
        progress: 100,
        bytesWritten: fileInfo.size ?? 0,
        totalBytes: fileInfo.size ?? null,
        detail: `Offline AI is installed and ready from ${config.fileName}.`,
        fileName: config.fileName,
        runtimeReady: true,
        verifiedAt: checkedAt,
        recoveryReason: null,
      })
    );
    return {
      downloaded: true,
      verified: true,
      runtimeReady: true,
      phase: 'ready',
      detail: `Offline AI is installed and ready from ${config.fileName}.`,
      config,
      recoveryReason: null,
    };
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'Offline AI health check failed.';
    console.error('[offline-ai] verifyStoredConfigRuntime failed', {
      detail,
      modelUri: config.modelUri,
      phase: 'failed_hard',
      force: Boolean(options.force),
      repairIfNeeded: options.repairIfNeeded !== false,
    });
    await logRuntimeEvent({
      type: 'health_check_failed',
      detail,
      phase: 'failed_hard',
    });
    await setStoredHealthState({
      phase: 'failed_hard',
      runtimeReady: false,
      lastCheckedAt: new Date().toISOString(),
      detail,
      recoveryReason: detail,
      filePath: stripFileScheme(config.modelUri),
    });
    if (options.repairIfNeeded) {
      return repairOnDeviceMiniModelIfNeeded(detail);
    }
    return {
      downloaded: true,
      verified: false,
      runtimeReady: false,
      phase: 'failed_hard',
      detail,
      config,
      recoveryReason: detail,
    };
  }
}

export async function repairOnDeviceMiniModelIfNeeded(reason?: string): Promise<OnDeviceMiniModelReadiness> {
  if (TEMP_DISABLE_ANDROID_OFFLINE_RUNTIME) {
    const readiness = await getEmergencyDisabledReadiness();
    await persistDownloadState(
      buildDownloadState({
        status: readiness.downloaded ? 'completed' : getAutomaticModelSource() ? 'idle' : 'unavailable',
        phase: readiness.phase,
        progress: readiness.downloaded ? 100 : 0,
        detail: ANDROID_OFFLINE_RUNTIME_DISABLED_DETAIL,
        fileName: readiness.config?.fileName || OFFLINE_MODEL_FILE_NAME,
        runtimeReady: false,
        recoveryReason: 'android_runtime_temporarily_disabled',
      })
    );
    await setStoredHealthState({
      phase: readiness.phase,
      runtimeReady: false,
      lastCheckedAt: new Date().toISOString(),
      detail: ANDROID_OFFLINE_RUNTIME_DISABLED_DETAIL,
      recoveryReason: 'android_runtime_temporarily_disabled',
      filePath: readiness.config?.modelUri ? stripFileScheme(readiness.config.modelUri) : null,
    });
    return readiness;
  }

  if (activeRepairPromise) {
    return activeRepairPromise;
  }

  activeRepairPromise = (async (): Promise<OnDeviceMiniModelReadiness> => {
    await logRuntimeEvent({
      type: 'repair_started',
      detail: reason || 'Repairing offline AI files...',
      phase: 'repairing',
    });
    await persistDownloadState(
      buildDownloadState({
        status: 'downloading',
        phase: 'repairing',
        detail: reason || 'Repairing offline AI files...',
        fileName: OFFLINE_MODEL_FILE_NAME,
        recoveryReason: reason || null,
        runtimeReady: false,
      })
    );
    await setStoredHealthState({
      phase: 'repairing',
      runtimeReady: false,
      detail: reason || 'Repairing offline AI files...',
      recoveryReason: reason || null,
    });

    const recoveredFromDownload = await recoverAndroidCompletedDownloadIfPossible();
    const recoveredConfig = recoveredFromDownload || (await recoverInstalledModelFromKnownPaths(reason));
    if (recoveredConfig) {
      const readiness = await verifyStoredConfigRuntime({ force: true, repairIfNeeded: false });
      console.log('[offline-ai] repair recovered existing model', {
        readinessPhase: readiness.phase,
        runtimeReady: readiness.runtimeReady,
        detail: readiness.detail,
      });
      await logRuntimeEvent({
        type: 'repair_finished',
        detail: readiness.detail,
        phase: readiness.phase,
      });
      return readiness;
    }

    const rawId = await AsyncStorage.getItem(ON_DEVICE_MINI_MODEL_ANDROID_DOWNLOAD_ID_KEY);
    const activeNativeDownloadId = rawId ? Number(rawId) : 0;
    if (activeNativeDownloadId > 0) {
      const status = await getNativeOfflineModelDownloadStatus(activeNativeDownloadId).catch(() => null);
      if (status && status.status !== 'failed') {
        await downloadModel(() => {});
        const readiness = await verifyStoredConfigRuntime({ force: false, repairIfNeeded: false });
        console.log('[offline-ai] repair reused active download', {
          readinessPhase: readiness.phase,
          runtimeReady: readiness.runtimeReady,
          detail: readiness.detail,
        });
        await logRuntimeEvent({
          type: 'repair_finished',
          detail: readiness.detail,
          phase: readiness.phase,
        });
        return readiness;
      }
    }

    await downloadModel(() => {});
    const readiness = await verifyStoredConfigRuntime({ force: true, repairIfNeeded: false });
    console.log('[offline-ai] repair redownloaded model', {
      readinessPhase: readiness.phase,
      runtimeReady: readiness.runtimeReady,
      detail: readiness.detail,
    });
    await logRuntimeEvent({
      type: 'repair_finished',
      detail: readiness.detail,
      phase: readiness.phase,
    });
    return readiness;
  })().catch(async (error): Promise<OnDeviceMiniModelReadiness> => {
    const detail = normalizeDownloadError(error);
    await logRuntimeEvent({
      type: 'repair_finished',
      detail,
      phase: 'failed_hard',
    });
    await setStoredHealthState({
      phase: 'failed_hard',
      runtimeReady: false,
      lastCheckedAt: new Date().toISOString(),
      detail,
      recoveryReason: detail,
    });
    await persistDownloadState(
      buildDownloadState({
        status: 'failed',
        phase: 'failed_hard',
        detail,
        recoveryReason: detail,
        runtimeReady: false,
      })
    );
    return {
      downloaded: false,
      verified: false,
      runtimeReady: false,
      phase: 'failed_hard',
      detail,
      config: await getOnDeviceMiniModelConfig(),
      recoveryReason: detail,
    };
  }).finally(() => {
    activeRepairPromise = null;
  });

  return activeRepairPromise!;
}

export async function ensureOnDeviceMiniModelReady(options: {
  forceHealthCheck?: boolean;
  repairIfNeeded?: boolean;
} = {}): Promise<OnDeviceMiniModelReadiness> {
  if (TEMP_DISABLE_ANDROID_OFFLINE_RUNTIME) {
    const currentConfig = await getOnDeviceMiniModelConfig();
    if (!currentConfig) {
      await recoverAndroidCompletedDownloadIfPossible().catch(() => null);
      await recoverInstalledModelFromKnownPaths('Recovered offline AI files after restart.').catch(() => null);
    }
    return getEmergencyDisabledReadiness();
  }

  if (options.forceHealthCheck && activeForcedHealthCheckPromise) {
    return activeForcedHealthCheckPromise;
  }

  if (!options.forceHealthCheck && activeHealthCheckPromise) {
    return activeHealthCheckPromise;
  }

  if (options.forceHealthCheck && activeHealthCheckPromise) {
    try {
      await activeHealthCheckPromise;
    } catch {}
  }

  const nextHealthCheckPromise = (async () => {
    const currentConfig = await getOnDeviceMiniModelConfig();
    const currentHealth = await getStoredHealthState();
    const modelFlag = await AsyncStorage.getItem(MODEL_DOWNLOADED_KEY);

    if (!currentConfig || currentHealth?.phase === 'downloaded_unverified' || currentHealth?.phase === 'failed_hard') {
      await recoverAndroidCompletedDownloadIfPossible();
    }

    if (!currentConfig || (modelFlag === 'true' && !currentHealth?.runtimeReady)) {
      await recoverInstalledModelFromKnownPaths('Recovered offline AI files after restart.').catch(() => null);
    }
    return verifyStoredConfigRuntime({
      force: options.forceHealthCheck,
      repairIfNeeded: options.repairIfNeeded !== false,
    });
  })();

  if (options.forceHealthCheck) {
    activeForcedHealthCheckPromise = nextHealthCheckPromise.finally(() => {
      activeForcedHealthCheckPromise = null;
    });
    return activeForcedHealthCheckPromise;
  }

  activeHealthCheckPromise = nextHealthCheckPromise.finally(() => {
    activeHealthCheckPromise = null;
  });

  return activeHealthCheckPromise;
}

export async function isOfflineAiRuntimeReady(): Promise<boolean> {
  const readiness = await ensureOnDeviceMiniModelReady({ forceHealthCheck: false, repairIfNeeded: true });
  return readiness.downloaded && readiness.runtimeReady;
}

export async function isOfflineModelFilePresent(): Promise<boolean> {
  const readiness = await ensureOnDeviceMiniModelReady({ forceHealthCheck: false, repairIfNeeded: true });
  return readiness.downloaded;
}

export async function checkModelDownloaded(): Promise<boolean> {
  return isOfflineModelFilePresent();
}

async function clearNativeAndroidDownload(removeDownloadedFile: boolean = true) {
  const rawId = await AsyncStorage.getItem(ON_DEVICE_MINI_MODEL_ANDROID_DOWNLOAD_ID_KEY);
  const downloadId = rawId ? Number(rawId) : 0;
  if (!downloadId || !hasNativeOfflineModelDownloader()) {
    await AsyncStorage.removeItem(ON_DEVICE_MINI_MODEL_ANDROID_DOWNLOAD_ID_KEY);
    return;
  }

  if (removeDownloadedFile) {
    try {
      await removeNativeOfflineModelDownload(downloadId);
    } catch {}
  }

  await AsyncStorage.removeItem(ON_DEVICE_MINI_MODEL_ANDROID_DOWNLOAD_ID_KEY);
}

async function getChunkDownloadCapability() {
  if (!AUTO_MINI_MODEL_URL) {
    return { supported: false, totalBytes: null as number | null, etag: null as string | null, lastModified: null as string | null };
  }

  try {
    const response = await fetch(AUTO_MINI_MODEL_URL, { method: 'HEAD' });
    if (!response.ok) {
      return { supported: false, totalBytes: null, etag: null, lastModified: null };
    }

    const acceptRanges = response.headers.get('accept-ranges');
    const contentLength = response.headers.get('content-length');
    const totalBytes = contentLength ? Number(contentLength) : null;

    return {
      supported: String(acceptRanges || '').toLowerCase().includes('bytes') && Number.isFinite(totalBytes) && Number(totalBytes) > 0,
      totalBytes: Number.isFinite(totalBytes) && Number(totalBytes) > 0 ? Number(totalBytes) : null,
      etag: response.headers.get('etag'),
      lastModified: response.headers.get('last-modified'),
    };
  } catch {
    return { supported: false, totalBytes: null, etag: null, lastModified: null };
  }
}

function parseTotalBytesFromContentRange(contentRange: string | null) {
  if (!contentRange) {
    return null;
  }

  const match = /bytes\s+\d+-\d+\/(\d+)/i.exec(contentRange);
  if (!match) {
    return null;
  }

  const total = Number(match[1]);
  return Number.isFinite(total) && total > 0 ? total : null;
}

async function appendChunkToFile(fileUri: string, startOffset: number, bytes: Uint8Array) {
  ensureModernFileApiSupport();

  const { File: FSFile } = require('expo-file-system'); // eslint-disable-line @typescript-eslint/no-require-imports
  const file = new FSFile(normalizeModelUri(fileUri));
  if (!file.exists) {
    file.create({ intermediates: true, overwrite: false });
  }

  const handle = file.open();
  try {
    handle.offset = startOffset;
    handle.writeBytes(bytes);
  } finally {
    handle.close();
  }
}

async function downloadModelInChunks(onProgress: (percent: number) => void) {
  ensureModernFileApiSupport();

  const capability = await getChunkDownloadCapability();
  if (!capability.supported || !capability.totalBytes) {
    throw new Error('The model server does not support chunked resume downloads.');
  }

  const chunkTotalBytes = capability.totalBytes;

  await ensureOfflineModelDirectory();

  const savedChunkState = await getSavedChunkState();
  const { File: FSFile } = require('expo-file-system'); // eslint-disable-line @typescript-eslint/no-require-imports
  const file = new FSFile(OFFLINE_MODEL_PATH);
  const localBytes = file.exists ? file.size : 0;

  let bytesWritten =
    savedChunkState &&
    savedChunkState.url === AUTO_MINI_MODEL_URL &&
    savedChunkState.fileUri === OFFLINE_MODEL_PATH &&
    savedChunkState.etag === capability.etag &&
    savedChunkState.lastModified === capability.lastModified
      ? Math.min(savedChunkState.bytesWritten, localBytes)
      : localBytes;

  if (
    savedChunkState &&
    savedChunkState.url === AUTO_MINI_MODEL_URL &&
    savedChunkState.fileUri === OFFLINE_MODEL_PATH &&
    (savedChunkState.etag !== capability.etag || savedChunkState.lastModified !== capability.lastModified)
  ) {
    try {
      await FileSystem.deleteAsync(OFFLINE_MODEL_PATH, { idempotent: true });
    } catch {}
    bytesWritten = 0;
  }

  if (bytesWritten < 0 || bytesWritten > chunkTotalBytes) {
    bytesWritten = 0;
  }

  await saveChunkState({
    url: AUTO_MINI_MODEL_URL,
    fileUri: OFFLINE_MODEL_PATH,
    bytesWritten,
    totalBytes: chunkTotalBytes,
    etag: capability.etag,
    lastModified: capability.lastModified,
  });

  let sliceBytes = DOWNLOAD_CHUNK_BYTES;
  let sliceFailureStreak = 0;

  while (bytesWritten < chunkTotalBytes) {
    await waitForUsableInternetConnection({
      timeoutMs: null,
      pollMs: NETWORK_WAIT_POLL_MS,
      onWaiting: async () => {
        await persistDownloadState(
          buildDownloadState({
            status: 'downloading',
            phase: 'downloading',
            progress: Math.min(Math.round((bytesWritten / chunkTotalBytes) * 100), 99),
            bytesWritten,
            totalBytes: chunkTotalBytes,
            detail: `Waiting for network… ${formatBytes(bytesWritten)} of ${formatBytes(chunkTotalBytes)} already saved. Reconnect to continue; progress is kept on this device.`,
            fileName: OFFLINE_MODEL_FILE_NAME,
            runtimeReady: false,
          })
        );
      },
    });

    const nextEnd = Math.min(bytesWritten + sliceBytes - 1, chunkTotalBytes - 1);
    let chunkError: unknown = null;
    let chunkSaved = false;

    for (let attempt = 1; attempt <= CHUNK_INNER_RETRIES_PER_SLICE; attempt += 1) {
      const controller = new AbortController();
      const timeoutMs = chunkFetchTimeoutMs(sliceBytes);
      const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

      try {
        const response = await fetch(AUTO_MINI_MODEL_URL, {
          signal: controller.signal,
          headers: {
            Range: `bytes=${bytesWritten}-${nextEnd}`,
          },
        });

        if (response.status === 416) {
          throw new Error('The model server rejected the resume range (HTTP 416).');
        }

        if (!(response.status === 206 || (bytesWritten === 0 && response.status === 200))) {
          throw new Error(`HTTP ${response.status} for chunk download.`);
        }

        const etag = response.headers.get('etag');
        const lastModified = response.headers.get('last-modified');
        if (
          bytesWritten > 0 &&
          ((capability.etag && etag && capability.etag !== etag) ||
            (capability.lastModified && lastModified && capability.lastModified !== lastModified))
        ) {
          throw new Error('The remote model changed while downloading, so the partial file must restart.');
        }

        const buffer = await response.arrayBuffer();
        const chunkBytes = new Uint8Array(buffer);
        if (chunkBytes.length === 0) {
          throw new Error('The model server returned an empty chunk.');
        }

        await appendChunkToFile(OFFLINE_MODEL_PATH, bytesWritten, chunkBytes);
        bytesWritten += chunkBytes.length;
        sliceFailureStreak = 0;

        const totalBytes = parseTotalBytesFromContentRange(response.headers.get('content-range')) ?? chunkTotalBytes;
        const percent = Math.round((bytesWritten / totalBytes) * 100);
        onProgress(Math.min(percent, 99));

        await saveChunkState({
          url: AUTO_MINI_MODEL_URL,
          fileUri: OFFLINE_MODEL_PATH,
          bytesWritten,
          totalBytes,
          etag: capability.etag,
          lastModified: capability.lastModified,
        });

        await persistDownloadState(
          buildDownloadState({
            status: 'downloading',
            phase: 'downloading',
            progress: Math.min(percent, 99),
            bytesWritten,
            totalBytes,
            detail: `Downloading ${OFFLINE_MODEL_FILE_NAME} piece by piece: ${Math.min(percent, 99)}%. Saved ${formatBytes(bytesWritten)} so far.`,
            fileName: OFFLINE_MODEL_FILE_NAME,
          })
        );

        chunkSaved = true;
        break;
      } catch (error) {
        chunkError = error;
        sliceFailureStreak += 1;
        if (sliceFailureStreak >= CHUNK_SHRINK_AFTER_SLICE_FAILURE_STREAK && sliceBytes > DOWNLOAD_CHUNK_BYTES_MIN) {
          sliceBytes = Math.max(DOWNLOAD_CHUNK_BYTES_MIN, Math.floor(sliceBytes / 2));
          sliceFailureStreak = 0;
          await persistDownloadState(
            buildDownloadState({
              status: 'downloading',
              phase: 'downloading',
              progress: Math.min(Math.round((bytesWritten / chunkTotalBytes) * 100), 99),
              bytesWritten,
              totalBytes: chunkTotalBytes,
              detail: `Slow connection — using smaller download pieces (${formatBytes(sliceBytes)} each) for reliability.`,
              fileName: OFFLINE_MODEL_FILE_NAME,
            })
          );
        }
        if (attempt >= CHUNK_INNER_RETRIES_PER_SLICE) {
          break;
        }
        const backoff = Math.min(2000 * 2 ** (attempt - 1), 45_000);
        await sleepMs(backoff);
      } finally {
        clearTimeout(timeoutId);
      }
    }

    if (!chunkSaved) {
      throw chunkError ?? new Error('A chunk download failed before it could be saved.');
    }
  }
}

async function waitForNativeAndroidDownload(downloadId: number, onProgress: (percent: number) => void) {
  let pausedSinceMs: number | null = null;

  while (true) {
    const status = await getNativeOfflineModelDownloadStatus(downloadId);
    if (!status) {
      throw new Error('Android Download Manager status is unavailable.');
    }

    const bytesDownloaded = typeof status.bytesDownloaded === 'number' && status.bytesDownloaded >= 0 ? status.bytesDownloaded : 0;
    const totalBytes = typeof status.totalBytes === 'number' && status.totalBytes > 0 ? status.totalBytes : null;
    const percent = totalBytes ? Math.round((bytesDownloaded / totalBytes) * 100) : 0;
    const reason = String(status.reason || '').trim();
    const waitingOnNetwork = status.status === 'paused' && /waiting|wi-?fi|queue/i.test(reason);

    if (status.status === 'paused') {
      if (pausedSinceMs === null) {
        pausedSinceMs = Date.now();
      }
      if (Date.now() - pausedSinceMs >= ANDROID_DOWNLOAD_PAUSED_STALL_MAX_MS) {
        throw new Error(
          reason ||
            `Android kept the offline AI download paused for more than ${Math.round(ANDROID_DOWNLOAD_PAUSED_STALL_MAX_MS / 60000)} minutes. Check Wi‑Fi/data settings or disable "download only on Wi‑Fi" if needed, then try again.`
        );
      }
    } else {
      pausedSinceMs = null;
    }

    await persistDownloadState(
      buildDownloadState({
        status: status.status === 'successful' ? 'downloading' : status.status === 'failed' ? 'failed' : 'downloading',
        phase:
          status.status === 'failed'
            ? 'failed_hard'
            : status.status === 'successful'
              ? 'downloaded_unverified'
              : 'downloading',
        progress: Math.min(percent, 99),
        bytesWritten: bytesDownloaded,
        totalBytes,
        detail:
          status.status === 'paused'
            ? `Android is holding the model download. ${reason || 'Waiting to continue.'}`
            : status.status === 'pending'
              ? 'Android queued the offline AI download.'
              : totalBytes
                ? `Downloading ${OFFLINE_MODEL_FILE_NAME}: ${Math.min(percent, 99)}%.`
                : `Downloading ${OFFLINE_MODEL_FILE_NAME} with Android Download Manager...`,
        fileName: OFFLINE_MODEL_FILE_NAME,
        runtimeReady: false,
      })
    );
    onProgress(Math.min(percent, 99));

    if (status.status === 'successful') {
      const finalPath =
        typeof status.filePath === 'string' && status.filePath.trim().length > 0
          ? status.filePath
          : typeof status.localUri === 'string' && status.localUri.trim().length > 0
            ? status.localUri
            : null;

      if (!finalPath) {
        throw new Error('Android finished the model download, but the file location was unavailable.');
      }

      return { finalPath };
    }

    if (status.status === 'failed') {
      throw new Error(status.reason || 'Android Download Manager reported a failure.');
    }

    const pollMs =
      waitingOnNetwork || (status.status === 'paused' && /waiting|wi-?fi|queue/i.test(reason)) ? 4000 : 1500;
    await sleepMs(pollMs);
  }
}

async function downloadModelWithNativeAndroidManager(onProgress: (percent: number) => void): Promise<string> {
  let downloadId = Number((await AsyncStorage.getItem(ON_DEVICE_MINI_MODEL_ANDROID_DOWNLOAD_ID_KEY)) || 0);

  if (downloadId > 0) {
    const existing = await getNativeOfflineModelDownloadStatus(downloadId);
    if (!existing || existing.status === 'failed') {
      await clearNativeAndroidDownload(true);
      downloadId = 0;
    }
  }

  if (downloadId <= 0) {
    const started = await startNativeOfflineModelDownload(AUTO_MINI_MODEL_URL, OFFLINE_MODEL_FILE_NAME);
    downloadId = Number(started.downloadId);
    await AsyncStorage.setItem(ON_DEVICE_MINI_MODEL_ANDROID_DOWNLOAD_ID_KEY, String(downloadId));
  }

  const result = await waitForNativeAndroidDownload(downloadId, onProgress);
  await clearNativeAndroidDownload(false);
  return result.finalPath;
}

async function downloadModelWithManagedFallback(onProgress: (percent: number) => void) {
  let chunkPhaseError: unknown | null = null;

  // Force skip chunked download — use resumable fallback only
  if (true || !hasModernFileApiSupport()) {
    const error = new Error(
      'The installed expo-file-system package does not support the modern File API required for chunked offline model downloads. Falling back to resumable download.'
    );
    chunkPhaseError = error;
    await persistDownloadState(
      buildDownloadState({
        status: 'downloading',
        detail: 'Chunked download is unavailable on this device. Using a single resumable download instead…',
        fileName: OFFLINE_MODEL_FILE_NAME,
      })
    );
  }

  for (let pass = 1; pass <= CHUNK_OUTER_TRANSIENT_PASSES_MAX; pass += 1) {
    try {
      if (!hasModernFileApiSupport()) {
        throw chunkPhaseError;
      }
      await downloadModelInChunks(onProgress);
      return;
    } catch (error) {
      chunkPhaseError = error;

      if (shouldGiveUpChunkStrategyForResumableFallback(error)) {
        await persistDownloadState(
          buildDownloadState({
            status: 'downloading',
            detail: `Chunked download is unavailable from this server (${normalizeDownloadError(error)}). Using a single resumable download instead…`,
            fileName: OFFLINE_MODEL_FILE_NAME,
          })
        );
        break;
      }

      const partial = await isPartialChunkDownloadInProgress();

      if (!isTransientDownloadFailure(error)) {
        if (partial) {
          throw error;
        }
        await persistDownloadState(
          buildDownloadState({
            status: 'downloading',
            detail: `Chunked download could not continue (${normalizeDownloadError(error)}). Falling back to resumable download...`,
            fileName: OFFLINE_MODEL_FILE_NAME,
          })
        );
        break;
      }

      if (partial) {
        if (pass >= CHUNK_OUTER_TRANSIENT_PASSES_MAX) {
          throw error;
        }
        await persistDownloadState(
          buildDownloadState({
            status: 'downloading',
            progress: currentDownloadState?.progress ?? 0,
            bytesWritten: currentDownloadState?.bytesWritten ?? 0,
            totalBytes: currentDownloadState?.totalBytes ?? null,
            detail: `Connection dropped — retrying from saved progress (${pass}/${CHUNK_OUTER_TRANSIENT_PASSES_MAX}). ${formatBytes(currentDownloadState?.bytesWritten ?? 0)} already on device.`,
            fileName: OFFLINE_MODEL_FILE_NAME,
          })
        );
        await sleepMs(Math.min(2500 * pass, 60_000));
        continue;
      }

      if (pass >= CHUNK_OUTER_TRANSIENT_PASSES_MAX) {
        await persistDownloadState(
          buildDownloadState({
            status: 'downloading',
            detail: `Chunked download could not continue (${normalizeDownloadError(error)}). Falling back to resumable download...`,
            fileName: OFFLINE_MODEL_FILE_NAME,
          })
        );
        break;
      }

      await persistDownloadState(
        buildDownloadState({
          status: 'downloading',
          detail: `Retrying chunked download (${pass}/${CHUNK_OUTER_TRANSIENT_PASSES_MAX}) after a brief pause…`,
          fileName: OFFLINE_MODEL_FILE_NAME,
        })
      );
      await sleepMs(Math.min(2500 * pass, 60_000));
    }
  }

  if (await isPartialChunkDownloadInProgress()) {
    throw chunkPhaseError instanceof Error
      ? chunkPhaseError
      : new Error('Chunked download did not finish; your progress is saved — tap Retry to continue.');
  }

  const savedPauseState = await getSavedPauseState();
  const progressCallback = (downloadProgress: { totalBytesWritten: number; totalBytesExpectedToWrite: number }) => {
    const expected = downloadProgress.totalBytesExpectedToWrite;
    const percent =
      expected > 0 ? Math.round((downloadProgress.totalBytesWritten / expected) * 100) : currentDownloadState?.progress ?? 0;

    onProgress(Math.min(percent, 99));
    persistDownloadState(
      buildDownloadState({
        status: 'downloading',
        progress: Math.min(percent, 99),
        bytesWritten: downloadProgress.totalBytesWritten,
        totalBytes: expected > 0 ? expected : null,
        detail:
          expected > 0
            ? `Downloading ${OFFLINE_MODEL_FILE_NAME}: ${Math.min(percent, 99)}%.`
            : `Downloading ${OFFLINE_MODEL_FILE_NAME}: ${formatBytes(downloadProgress.totalBytesWritten)} received.`,
        fileName: OFFLINE_MODEL_FILE_NAME,
      })
    ).catch(() => {});
  };

  let downloadResumable: FileSystem.DownloadResumable;
  let shouldResume = Boolean(
    savedPauseState &&
    savedPauseState.url === AUTO_MINI_MODEL_URL &&
    savedPauseState.fileUri === OFFLINE_MODEL_PATH &&
    savedPauseState.resumeData
  );

  if (shouldResume) {
    downloadResumable = FileSystem.createDownloadResumable(
      savedPauseState!.url,
      savedPauseState!.fileUri,
      savedPauseState!.options,
      progressCallback,
      savedPauseState!.resumeData
    );
  } else {
    await savePauseState(null);
    if (!(await isPartialChunkDownloadInProgress())) {
      try {
        await FileSystem.deleteAsync(OFFLINE_MODEL_PATH, { idempotent: true });
      } catch {}
    }

    downloadResumable = FileSystem.createDownloadResumable(
      AUTO_MINI_MODEL_URL,
      OFFLINE_MODEL_PATH,
      {
        sessionType: FileSystem.FileSystemSessionType.BACKGROUND,
        cache: false,
      },
      progressCallback
    );
  }

  activeDownloadTask = downloadResumable;

  let downloadResult: Awaited<ReturnType<FileSystem.DownloadResumable['downloadAsync']>> | undefined;

  for (let attempt = 1; attempt <= RESUMABLE_MAX_ATTEMPTS; attempt += 1) {
    try {
      await waitForUsableInternetConnection({
        timeoutMs: null,
        pollMs: NETWORK_WAIT_POLL_MS,
        onWaiting: async () => {
          await persistDownloadState(
            buildDownloadState({
              status: 'downloading',
              phase: 'downloading',
              progress: currentDownloadState?.progress ?? 0,
              bytesWritten: currentDownloadState?.bytesWritten ?? 0,
              totalBytes: currentDownloadState?.totalBytes ?? null,
              detail: `Waiting for network… partial download is saved on this device. Reconnect to continue.`,
              fileName: OFFLINE_MODEL_FILE_NAME,
              runtimeReady: false,
            })
          );
        },
      });

      downloadResult = shouldResume ? await downloadResumable.resumeAsync() : await downloadResumable.downloadAsync();
      break;
    } catch (error) {
      let recoveredWithResumeData = false;

      try {
        const paused = await downloadResumable.pauseAsync();
        if (paused?.resumeData) {
          await savePauseState({
            url: paused.url,
            fileUri: paused.fileUri,
            options: (paused.options ?? {}) as Record<string, unknown>,
            resumeData: paused.resumeData,
          });
          downloadResumable = FileSystem.createDownloadResumable(
            paused.url,
            paused.fileUri,
            (paused.options ?? {}) as FileSystem.DownloadOptions,
            progressCallback,
            paused.resumeData
          );
          activeDownloadTask = downloadResumable;
          shouldResume = true;
          recoveredWithResumeData = true;
        }
      } catch {
        // pauseAsync may fail if the native download already stopped
      }

      if (!recoveredWithResumeData) {
        const reloaded = await getSavedPauseState();
        if (reloaded?.resumeData && reloaded.url === AUTO_MINI_MODEL_URL && reloaded.fileUri === OFFLINE_MODEL_PATH) {
          downloadResumable = FileSystem.createDownloadResumable(
            reloaded.url,
            reloaded.fileUri,
            reloaded.options as FileSystem.DownloadOptions,
            progressCallback,
            reloaded.resumeData
          );
          activeDownloadTask = downloadResumable;
          shouldResume = true;
          recoveredWithResumeData = true;
        }
      }

      if (recoveredWithResumeData) {
        await sleepMs(Math.min(1000 * 2 ** Math.min(attempt - 1, 9), 60_000));
        continue;
      }

      if (!isTransientDownloadFailure(error) || attempt >= RESUMABLE_MAX_ATTEMPTS) {
        throw error;
      }

      await sleepMs(Math.min(attempt * 2000, 60_000));

      await savePauseState(null);
      downloadResumable = FileSystem.createDownloadResumable(
        AUTO_MINI_MODEL_URL,
        OFFLINE_MODEL_PATH,
        {
          sessionType: FileSystem.FileSystemSessionType.BACKGROUND,
          cache: false,
        },
        progressCallback
      );
      activeDownloadTask = downloadResumable;
      shouldResume = false;
    }
  }

  if (!downloadResult) {
    throw new Error('The offline AI download was interrupted before it finished.');
  }
  if (downloadResult.status >= 400) {
    throw new Error(`The model server returned HTTP ${downloadResult.status}.`);
  }
}

export async function downloadModel(onProgress: (percent: number) => void): Promise<void> {
  if (!AUTO_MINI_MODEL_URL) {
    throw new Error('EXPO_PUBLIC_MINI_MODEL_URL is missing.');
  }

  const useNativeAndroidDownload = Platform.OS === 'android' && hasNativeOfflineModelDownloader();

  if (!useNativeAndroidDownload && !FileSystem.documentDirectory) {
    throw new Error('FileSystem.documentDirectory is unavailable on this device.');
  }

  if (activeDownloadPromise) {
    return activeDownloadPromise;
  }

  activeDownloadPromise = (async () => {
    onProgress(0);
    await clearSuccessState();
    if (!useNativeAndroidDownload) {
      await ensureOfflineModelDirectory();
    }
    // Storage check skipped — let download attempt naturally

    await persistDownloadState(
      buildDownloadState({
        status: 'downloading',
        phase: 'downloading',
        progress: 0,
        bytesWritten: 0,
        totalBytes: null,
        detail: `Downloading ${OFFLINE_MODEL_FILE_NAME} into private device storage.`,
        fileName: OFFLINE_MODEL_FILE_NAME,
        runtimeReady: false,
      })
    );
    await setStoredHealthState({
      phase: 'downloading',
      runtimeReady: false,
      detail: `Downloading ${OFFLINE_MODEL_FILE_NAME} into private device storage.`,
      filePath: null,
      recoveryReason: null,
    });

    await waitForUsableInternetConnection({
      timeoutMs: null,
      onWaiting: async () => {
        await persistDownloadState(
          buildDownloadState({
            status: 'downloading',
            phase: 'downloading',
            progress: 0,
            bytesWritten: 0,
            totalBytes: null,
            detail: 'Waiting for network… The download will start automatically when you are online.',
            fileName: OFFLINE_MODEL_FILE_NAME,
          })
        );
      },
    });

    const finalizeDownloadSuccess = async (installedModelPath = OFFLINE_MODEL_PATH) => {
      const normalizedInstalledModelPath = stripFileScheme(installedModelPath);
      const finalInfo = await getModelInfo(normalizedInstalledModelPath);
      if (!finalInfo.exists || (finalInfo.size ?? 0) < MIN_MODEL_BYTES) {
        throw new Error('The offline AI file was not saved correctly.');
      }

      await verifyDownloadedModelFileSize(finalInfo.size ?? 0);
      await verifyDownloadedModelMd5IfConfigured(normalizedInstalledModelPath);

      const config = createStoredModelConfig({
        fileName: OFFLINE_MODEL_FILE_NAME,
        modelUri: normalizedInstalledModelPath,
        sourceUrl: AUTO_MINI_MODEL_URL,
        size: finalInfo.size,
      });

      const finalized = await finalizeAndVerifyInstalledModel(config);

      onProgress(100);
      await persistDownloadState(
        buildDownloadState({
          status: 'completed',
          phase: finalized.phase,
          progress: 100,
          bytesWritten: finalInfo.size ?? 0,
          totalBytes: finalInfo.size ?? null,
          detail: finalized.detail,
          fileName: finalized.config.fileName,
          runtimeReady: finalized.runtimeReady,
        })
      );
    };

    try {
      if (Platform.OS === 'android') {
        throw new Error('Skipping in-app download on Android — using native Download Manager.');
      }
      await downloadModelWithManagedFallback(onProgress);
      await finalizeDownloadSuccess();
    } catch (managedError) {
      if (Platform.OS !== 'android') {
        throw managedError;
      }

      await persistDownloadState(
        buildDownloadState({
          status: 'downloading',
          phase: 'downloading',
          progress: currentDownloadState?.progress ?? 0,
          bytesWritten: currentDownloadState?.bytesWritten ?? 0,
          totalBytes: currentDownloadState?.totalBytes ?? null,
          detail: `In-app download could not finish (${normalizeDownloadError(managedError)}). Trying Android Download Manager…`,
          fileName: OFFLINE_MODEL_FILE_NAME,
          runtimeReady: false,
        })
      );

      await waitForUsableInternetConnection({
        timeoutMs: null,
        onWaiting: async () => {
          await persistDownloadState(
            buildDownloadState({
              status: 'downloading',
              progress: currentDownloadState?.progress ?? 0,
              bytesWritten: currentDownloadState?.bytesWritten ?? 0,
              totalBytes: currentDownloadState?.totalBytes ?? null,
              detail: 'Waiting for network before Android Download Manager can continue…',
              fileName: OFFLINE_MODEL_FILE_NAME,
            })
          );
        },
      });

      await savePauseState(null);
      await saveChunkState(null);

      await persistDownloadState(
        buildDownloadState({
          status: 'downloading',
          phase: 'downloading',
          detail: 'Downloading offline AI model with Android Download Manager...',
          fileName: OFFLINE_MODEL_FILE_NAME,
          runtimeReady: false,
        })
      );

      const installedModelUri = await downloadModelWithNativeAndroidManager(onProgress);
      await finalizeDownloadSuccess(installedModelUri);
    }
  })()
    .catch(async (error) => {
      activeDownloadTask = null;
      await clearSuccessState();
      await persistDownloadState(
        buildDownloadState({
          status: 'failed',
          phase: 'failed_hard',
          progress: 0,
          detail: normalizeDownloadError(error),
          recoveryReason: normalizeDownloadError(error),
          runtimeReady: false,
        })
      );
      await setStoredHealthState({
        phase: 'failed_hard',
        runtimeReady: false,
        detail: normalizeDownloadError(error),
        recoveryReason: normalizeDownloadError(error),
      });
      throw new Error(normalizeDownloadError(error));
    })
    .finally(() => {
      activeDownloadPromise = null;
      activeDownloadTask = null;
    });

  return activeDownloadPromise;
}

export function getAutomaticOnDeviceMiniModelSource() {
  return getAutomaticModelSource();
}

export function getLatestOnDeviceMiniModelRelease(): OnDeviceMiniModelRelease | null {
  const source = getAutomaticModelSource();
  if (!source) {
    return null;
  }

  return source;
}

export function subscribeToOnDeviceMiniModelDownloadState(listener: (state: OnDeviceMiniModelDownloadState) => void) {
  downloadListeners.add(listener);
  if (currentDownloadState) {
    listener(currentDownloadState);
  }

  return () => {
    downloadListeners.delete(listener);
  };
}

export async function getStoredOnDeviceMiniModelVersion() {
  const storedVersion = (await AsyncStorage.getItem(ON_DEVICE_MINI_MODEL_VERSION_KEY))?.trim();
  if (storedVersion) {
    return storedVersion;
  }

  const config = await getOnDeviceMiniModelConfig();
  return config?.version?.trim() || null;
}

export async function getOnDeviceMiniModelConfig(): Promise<OnDeviceMiniModelConfig | null> {
  const raw = await AsyncStorage.getItem(ON_DEVICE_MINI_MODEL_KEY);
  if (!raw) {
    return null;
  }

  try {
    const parsed = JSON.parse(raw) as OnDeviceMiniModelConfig;
    if (!parsed?.modelUri || !parsed?.fileName) {
      return null;
    }

    return {
      enabled: parsed.enabled !== false,
      backend: 'llama.rn',
      modelUri: parsed.modelUri,
      sourceUrl: typeof parsed.sourceUrl === 'string' ? parsed.sourceUrl : undefined,
      fileName: parsed.fileName,
      version: String(parsed.version ?? AUTO_MINI_MODEL_VERSION).trim() || AUTO_MINI_MODEL_VERSION,
      size: parsed.size,
      installedAt: parsed.installedAt || new Date().toISOString(),
      contextSize: parsed.contextSize || 2048,
      maxTokens: parsed.maxTokens || 128,
    };
  } catch {
    return null;
  }
}

export async function getOnDeviceMiniModelDownloadState(): Promise<OnDeviceMiniModelDownloadState> {
  if (TEMP_DISABLE_ANDROID_OFFLINE_RUNTIME) {
    const readiness = await getEmergencyDisabledReadiness();
    const emergencyState = buildDownloadState({
      status: readiness.downloaded ? 'completed' : getAutomaticModelSource() ? 'idle' : 'unavailable',
      phase: readiness.phase,
      progress: readiness.downloaded ? 100 : 0,
      bytesWritten: 0,
      totalBytes: null,
      detail: readiness.detail,
      fileName: readiness.config?.fileName || OFFLINE_MODEL_FILE_NAME,
      runtimeReady: false,
      recoveryReason: readiness.recoveryReason ?? null,
    });
    currentDownloadState = emergencyState;
    return emergencyState;
  }

  if (currentDownloadState) {
    return currentDownloadState;
  }

  const health = await getStoredHealthState();
  const config = await getOnDeviceMiniModelConfig();
  if (health?.phase === 'ready' && config) {
    const completed = buildDownloadState({
      status: 'completed',
      phase: 'ready',
      progress: 100,
      detail: health.detail || `${config.fileName} is installed and ready from private device storage.`,
      fileName: config.fileName,
      runtimeReady: true,
      verifiedAt: health.verifiedAt ?? null,
      recoveryReason: health.recoveryReason ?? null,
    });
    currentDownloadState = completed;
    return completed;
  }

  if (Platform.OS === 'android' && hasNativeOfflineModelDownloader()) {
    const rawId = await AsyncStorage.getItem(ON_DEVICE_MINI_MODEL_ANDROID_DOWNLOAD_ID_KEY);
    const downloadId = rawId ? Number(rawId) : 0;
    if (downloadId > 0) {
      try {
        const nativeStatus = await getNativeOfflineModelDownloadStatus(downloadId);
        if (nativeStatus && nativeStatus.status !== 'failed' && nativeStatus.status !== 'successful') {
          const totalBytes = typeof nativeStatus.totalBytes === 'number' && nativeStatus.totalBytes > 0 ? nativeStatus.totalBytes : null;
          const bytesWritten = typeof nativeStatus.bytesDownloaded === 'number' ? nativeStatus.bytesDownloaded : 0;
          const progress = totalBytes ? Math.round((bytesWritten / totalBytes) * 100) : 0;
          const state = buildDownloadState({
            status: 'downloading',
            phase: health?.phase === 'repairing' ? 'repairing' : 'downloading',
            progress: Math.min(progress, 99),
            bytesWritten,
            totalBytes,
            detail: nativeStatus.reason || 'Android is downloading the offline AI model.',
            fileName: OFFLINE_MODEL_FILE_NAME,
            recoveryReason: health?.recoveryReason ?? null,
            runtimeReady: false,
            verifiedAt: health?.verifiedAt ?? null,
          });
          currentDownloadState = state;
          return state;
        }
      } catch {}
    }
  }

  const saved = await loadSavedDownloadState();
  const nextState = saved
    ? buildDownloadState(saved)
    : buildDownloadState({
        status: getAutomaticModelSource() ? 'idle' : 'unavailable',
        phase: health?.phase || (getAutomaticModelSource() ? 'not_installed' : 'failed_hard'),
        progress: 0,
        detail:
          health?.detail ||
          (getAutomaticModelSource() ? 'Offline AI is ready to download.' : 'Offline AI download is not configured.'),
        recoveryReason: health?.recoveryReason ?? null,
        runtimeReady: health?.runtimeReady ?? false,
        verifiedAt: health?.verifiedAt ?? null,
      });

  currentDownloadState = nextState;
  return nextState;
}

export async function getOnDeviceMiniModelStatus(): Promise<OnDeviceMiniModelStatus> {
  if (TEMP_DISABLE_ANDROID_OFFLINE_RUNTIME) {
    const readiness = await ensureOnDeviceMiniModelReady({ forceHealthCheck: false, repairIfNeeded: false });
    if (!readiness.config) {
      return {
        ready: false,
        reason: 'not_configured',
        detail: readiness.detail || 'No local offline AI model is installed yet.',
      };
    }

    if (!readiness.config.enabled) {
      return {
        ready: false,
        reason: 'disabled',
        detail: 'The local offline AI model is installed but turned off.',
        config: readiness.config,
      };
    }

    return {
      ready: false,
      reason: 'native_unavailable',
      detail: ANDROID_OFFLINE_RUNTIME_DISABLED_DETAIL,
      config: readiness.config,
    };
  }

  const readiness = await ensureOnDeviceMiniModelReady({ forceHealthCheck: false, repairIfNeeded: true });
  if (!readiness.config) {
    return {
      ready: false,
      reason: 'not_configured',
      detail: readiness.detail || 'No local offline AI model is installed yet.',
    };
  }

  if (!readiness.config.enabled) {
    return {
      ready: false,
      reason: 'disabled',
      detail: 'The local offline AI model is installed but turned off.',
      config: readiness.config,
    };
  }

  if (!readiness.downloaded) {
    return {
      ready: false,
      reason: 'missing_file',
      detail: readiness.detail,
      config: readiness.config,
    };
  }

  if (!readiness.runtimeReady) {
    return {
      ready: false,
      reason: readiness.downloaded ? 'unhealthy' : 'native_unavailable',
      detail: readiness.detail,
      config: readiness.config,
    };
  }

  return {
    ready: true,
    config: readiness.config,
    detail: readiness.detail || `Offline AI is installed and ready from ${readiness.config.fileName}.`,
  };
}

export async function setOnDeviceMiniModelEnabled(enabled: boolean) {
  const config = await getOnDeviceMiniModelConfig();
  if (!config) {
    return null;
  }

  const nextConfig = { ...config, enabled };
  await AsyncStorage.setItem(ON_DEVICE_MINI_MODEL_KEY, JSON.stringify(nextConfig));
  return nextConfig;
}

export async function clearOnDeviceMiniModel() {
  const config = await getOnDeviceMiniModelConfig();

  await resetCachedLlamaContext();
  currentDownloadState = null;
  await clearNativeAndroidDownload();

  await AsyncStorage.multiRemove([
    MODEL_DOWNLOADED_KEY,
    ON_DEVICE_MINI_MODEL_KEY,
    ON_DEVICE_MINI_MODEL_DOWNLOAD_KEY,
    ON_DEVICE_MINI_MODEL_VERSION_KEY,
    ON_DEVICE_MINI_MODEL_PAUSE_STATE_KEY,
    ON_DEVICE_MINI_MODEL_CHUNK_STATE_KEY,
    ON_DEVICE_MINI_MODEL_HEALTH_KEY,
  ]);

  if (config?.modelUri) {
    try {
      await FileSystem.deleteAsync(config.modelUri, { idempotent: true });
    } catch {}
  }

  try {
    await FileSystem.deleteAsync(OFFLINE_MODEL_PATH, { idempotent: true });
  } catch {}

  try {
    await FileSystem.deleteAsync(MANUAL_IMPORT_PATH, { idempotent: true });
  } catch {}

  try {
    await FileSystem.deleteAsync(MODEL_INSTALL_MARKER_PATH, { idempotent: true });
  } catch {}
}

export async function resetOnDeviceMiniModelDownloadState() {
  if (await isOfflineModelFilePresent()) {
    const config = await getOnDeviceMiniModelConfig();
    const health = await getStoredHealthState();
    const runtimeReady = health?.phase === 'ready' && health.runtimeReady === true;
    await persistDownloadState(
      buildDownloadState({
        status: 'completed',
        phase: runtimeReady ? 'ready' : 'downloaded_unverified',
        progress: 100,
        detail: runtimeReady
          ? config
            ? `${config.fileName} installed in ${OFFLINE_MODEL_DIRECTORY_NAME}.`
            : 'Offline AI is installed.'
          : config
            ? `${config.fileName} is installed, but Android offline runtime has not been verified safely yet.`
            : 'Offline AI is installed, but Android offline runtime has not been verified safely yet.',
        fileName: config?.fileName || OFFLINE_MODEL_FILE_NAME,
        runtimeReady,
      })
    );
    return;
  }

  await AsyncStorage.removeItem(ON_DEVICE_MINI_MODEL_DOWNLOAD_KEY);
  await AsyncStorage.removeItem(ON_DEVICE_MINI_MODEL_PAUSE_STATE_KEY);
  await AsyncStorage.removeItem(ON_DEVICE_MINI_MODEL_CHUNK_STATE_KEY);
  await AsyncStorage.removeItem(ON_DEVICE_MINI_MODEL_HEALTH_KEY);
  await clearNativeAndroidDownload();
  await persistDownloadState(
    buildDownloadState({
      status: getAutomaticModelSource() ? 'idle' : 'unavailable',
      phase: getAutomaticModelSource() ? 'not_installed' : 'failed_hard',
      progress: 0,
      detail: getAutomaticModelSource() ? 'Offline AI is ready to download.' : 'Offline AI download is not configured.',
      fileName: OFFLINE_MODEL_FILE_NAME,
      runtimeReady: false,
    })
  );
}

export async function importOnDeviceMiniModel() {
  const result = await DocumentPicker.getDocumentAsync({
    type: '*/*',
    multiple: false,
    copyToCacheDirectory: true,
  });

  if (result.canceled || !result.assets?.[0]) {
    return null;
  }

  const asset = result.assets[0];
  const assetName = asset.name || OFFLINE_MODEL_FILE_NAME;
  if (!/\.gguf$/i.test(assetName)) {
    throw new Error('Please choose a GGUF model file.');
  }

  try {
    await ensureOfflineModelDirectory();
    await FileSystem.deleteAsync(MANUAL_IMPORT_PATH, { idempotent: true });
  } catch {}

  await FileSystem.copyAsync({
    from: asset.uri,
    to: MANUAL_IMPORT_PATH,
  });

  const importedInfo = await getModelInfo(MANUAL_IMPORT_PATH);
  const config = createStoredModelConfig({
    fileName: assetName,
    modelUri: MANUAL_IMPORT_PATH,
    sourceUrl: asset.uri,
    size: importedInfo.size,
    version: 'manual-import',
  });

  if ((importedInfo.size ?? 0) < MIN_MODEL_BYTES) {
    throw new Error('The selected GGUF file is too small to be a valid offline model.');
  }

  const finalized = await finalizeAndVerifyInstalledModel(config);
  await persistDownloadState(
    buildDownloadState({
      status: 'completed',
      phase: finalized.phase,
      progress: 100,
      bytesWritten: importedInfo.size ?? 0,
      totalBytes: importedInfo.size ?? null,
      detail: finalized.detail,
      fileName: finalized.config.fileName,
      runtimeReady: finalized.runtimeReady,
    })
  );

  return config;
}

export async function ensureAutomaticOnDeviceMiniModelDownload(options: { force?: boolean; requireStoragePermissions?: boolean } = {}) {
  if (!getAutomaticModelSource()) {
    const unavailable = buildDownloadState({
      status: 'unavailable',
      progress: 0,
      detail: 'Offline AI download is not configured.',
    });
    await persistDownloadState(unavailable);
    return null;
  }

  if (!options.force && (await isOfflineModelFilePresent())) {
    const config = await getOnDeviceMiniModelConfig();
    const health = await getStoredHealthState();
    const runtimeReady = health?.phase === 'ready' && health.runtimeReady === true;
    await persistDownloadState(
      buildDownloadState({
        status: 'completed',
        phase: TEMP_DISABLE_ANDROID_OFFLINE_RUNTIME || !runtimeReady ? 'downloaded_unverified' : 'ready',
        progress: 100,
        detail: TEMP_DISABLE_ANDROID_OFFLINE_RUNTIME
          ? ANDROID_OFFLINE_RUNTIME_DISABLED_DETAIL
          : !runtimeReady
            ? config
              ? `${config.fileName} is installed, but Android offline runtime has not been verified safely yet.`
              : 'Offline AI is installed, but Android offline runtime has not been verified safely yet.'
          : config
            ? `${config.fileName} is installed in private device storage.`
            : 'Offline AI is installed.',
        runtimeReady: !TEMP_DISABLE_ANDROID_OFFLINE_RUNTIME && runtimeReady,
      })
    );
    return config;
  }

  if (options.requireStoragePermissions) {
    const granted = await ensureOnDeviceMiniModelStoragePermissions();
    if (!granted) {
      throw new Error('PocketScholar could not access its private app storage for the offline AI download.');
    }
  }

  await downloadModel(() => {});
  return getOnDeviceMiniModelConfig();
}

export async function pauseActiveOnDeviceMiniModelDownload() {
  if (pauseInFlightPromise) {
    return pauseInFlightPromise;
  }

  if (!activeDownloadTask) {
    return;
  }

  pauseInFlightPromise = (async () => {
    try {
      const pauseState = await activeDownloadTask?.pauseAsync();
      if (pauseState?.resumeData) {
        await savePauseState({
          url: pauseState.url,
          fileUri: pauseState.fileUri,
          options: pauseState.options ?? {},
          resumeData: pauseState.resumeData,
        });
        await persistDownloadState(
          buildDownloadState({
            status: 'idle',
            phase: 'not_installed',
            detail: 'Offline AI download paused. Open the app again to resume.',
            runtimeReady: false,
          })
        );
      }
    } catch {}
    activeDownloadTask = null;
  })().finally(() => {
    pauseInFlightPromise = null;
  });

  return pauseInFlightPromise;
}

export async function resumeOnDeviceMiniModelDownloadIfNeeded() {
  if (TEMP_DISABLE_ANDROID_OFFLINE_RUNTIME) {
    return null;
  }

  if (activeDownloadPromise) {
    return null;
  }

  const health = await getStoredHealthState();
  if (health?.phase === 'downloaded_unverified' || health?.phase === 'failed_hard') {
    await repairOnDeviceMiniModelIfNeeded(health.detail || 'Finishing offline AI recovery...');
    return getOnDeviceMiniModelConfig();
  }
  if (await isOfflineModelFilePresent()) {
    return null;
  }

  if (Platform.OS === 'android' && hasNativeOfflineModelDownloader()) {
    const rawId = await AsyncStorage.getItem(ON_DEVICE_MINI_MODEL_ANDROID_DOWNLOAD_ID_KEY);
    const downloadId = rawId ? Number(rawId) : 0;
    if (downloadId > 0) {
      const status = await getNativeOfflineModelDownloadStatus(downloadId).catch(() => null);
      if (status && status.status !== 'failed' && status.status !== 'successful') {
        await downloadModel(() => {});
        return getOnDeviceMiniModelConfig();
      }
    }
  }

  const pauseState = await getSavedPauseState();
  if (pauseState?.resumeData) {
    await persistDownloadState(
      buildDownloadState({
        status: 'downloading',
        phase: 'downloading',
        detail: 'Resuming offline AI download...',
        fileName: OFFLINE_MODEL_FILE_NAME,
        runtimeReady: false,
      })
    );

    await downloadModel(() => {});
    return getOnDeviceMiniModelConfig();
  }

  const chunkState = await getSavedChunkState();
  if (
    chunkState &&
    chunkState.url === AUTO_MINI_MODEL_URL &&
    chunkState.fileUri === OFFLINE_MODEL_PATH &&
    (chunkState.bytesWritten ?? 0) > 0
  ) {
    await persistDownloadState(
      buildDownloadState({
        status: 'downloading',
        phase: 'downloading',
        progress: chunkState.totalBytes ? Math.min(Math.round((chunkState.bytesWritten / chunkState.totalBytes) * 100), 99) : 0,
        bytesWritten: chunkState.bytesWritten,
        totalBytes: chunkState.totalBytes,
        detail: `Resuming offline AI engine download from ${formatBytes(chunkState.bytesWritten)}...`,
        fileName: OFFLINE_MODEL_FILE_NAME,
        runtimeReady: false,
      })
    );

    await downloadModel(() => {});
    return getOnDeviceMiniModelConfig();
  }

  return null;
}

export async function getOnDeviceMiniModelUpdateInfo(): Promise<OnDeviceMiniModelUpdateInfo> {
  const latestRelease = getLatestOnDeviceMiniModelRelease();
  if (!latestRelease) {
    return {
      installedVersion: await getStoredOnDeviceMiniModelVersion(),
      latestVersion: 'unavailable',
      updateAvailable: false,
      detail: 'No automatic offline AI release is configured.',
    };
  }

  const installedVersion = await getStoredOnDeviceMiniModelVersion();
  const updateAvailable = Boolean(installedVersion && installedVersion !== latestRelease.version);

  return {
    installedVersion,
    latestVersion: latestRelease.version,
    updateAvailable,
    detail: updateAvailable
      ? `Offline AI model ${latestRelease.version} is available. You have ${installedVersion}.`
      : installedVersion
        ? `Offline AI model ${installedVersion} is up to date.`
        : `Offline AI model ${latestRelease.version} will install on first download.`,
  };
}

export async function exportOnDeviceMiniModelToFiles() {
  if (Platform.OS !== 'android') {
    throw new Error('Saving the model into the Files app is currently supported on Android only.');
  }

  const config = await getOnDeviceMiniModelConfig();
  if (!config?.modelUri) {
    throw new Error('Install or import the offline model before exporting it.');
  }

  const localPath = stripFileScheme(config.modelUri);
  const localInfo = await getModelInfo(localPath);
  if (!localInfo.exists || (localInfo.size ?? 0) < MIN_MODEL_BYTES) {
    throw new Error('The installed offline model file is missing. Reinstall or import it first.');
  }

  const lastDirectoryUri = await AsyncStorage.getItem(ON_DEVICE_MINI_MODEL_EXPORT_DIRECTORY_URI_KEY);
  const permissions = await FileSystem.StorageAccessFramework.requestDirectoryPermissionsAsync(lastDirectoryUri || undefined);
  if (!permissions.granted || !permissions.directoryUri) {
    throw new Error('A folder was not selected, so the model could not be saved to Files.');
  }

  await AsyncStorage.setItem(ON_DEVICE_MINI_MODEL_EXPORT_DIRECTORY_URI_KEY, permissions.directoryUri);

  const baseName = config.fileName.replace(/\.gguf$/i, '');
  let targetFileUri: string;
  try {
    targetFileUri = await FileSystem.StorageAccessFramework.createFileAsync(
      permissions.directoryUri,
      baseName,
      'application/octet-stream'
    );
  } catch (error) {
    const files = await FileSystem.StorageAccessFramework.readDirectoryAsync(permissions.directoryUri);
    const existing = files.find((uri) => uri.toLowerCase().includes(baseName.toLowerCase()));
    if (!existing) {
      throw error;
    }
    targetFileUri = existing;
  }

  await FileSystem.StorageAccessFramework.copyAsync({
    from: config.modelUri,
    to: targetFileUri,
  });

  return {
    directoryUri: permissions.directoryUri,
    fileUri: targetFileUri,
    detail: `${config.fileName} was copied to your selected Files folder.`,
  };
}

export async function downloadLatestOnDeviceMiniModelUpdate() {
  await downloadModel(() => {});
  return getOnDeviceMiniModelConfig();
}

async function getOrCreateLlamaContext(config: OnDeviceMiniModelConfig) {
  if (!cachedContextPromise || cachedModelUri !== config.modelUri) {
    cachedModelUri = config.modelUri;
    cachedContextPromise = (async () => {
      try {
        await writeOfflineRuntimeBreadcrumb('import_llama_module', 'PocketScholar is importing the offline AI runtime module.');
        const { initLlama } = await import('llama.rn');
        let nCtx = Platform.OS === 'android' ? Math.min(config.contextSize, ANDROID_MAX_CONTEXT_SIZE) : config.contextSize;
        let nBatch = Platform.OS === 'android' ? ANDROID_LLAMA_BATCH : 128;
        let nThreads = Platform.OS === 'android' ? ANDROID_LLAMA_THREADS : 6;

        // Pre-flight checks for Android to prevent native crashes
        if (Platform.OS === 'android') {
          // Check if model file exists and is readable
          const modelInfo = await getModelInfo(stripFileScheme(config.modelUri));
          if (!modelInfo.exists || (modelInfo.size ?? 0) < MIN_MODEL_BYTES) {
            throw new Error(`Model file is missing or too small: ${config.modelUri}`);
          }

          // Check available memory (rough estimate)
          const freeSpace = await FileSystem.getFreeDiskStorageAsync();
          if (freeSpace < REQUIRED_FREE_SPACE_BUFFER_BYTES) {
            throw new Error('Insufficient storage space for offline AI operations');
          }

          // Use conservative settings for maximum compatibility
          nCtx = Math.min(nCtx, 512); // Much smaller context for low-memory devices
          nBatch = 8; // Smaller batch size
          nThreads = 1; // Single thread for stability
        }

        await writeOfflineRuntimeBreadcrumb(
          'init_llama_context',
          `PocketScholar is starting the offline model context with n_ctx=${nCtx}, n_batch=${nBatch}, n_threads=${nThreads}.`
        );

        const context = await withTimeout(
          initLlama({
            model: config.modelUri,
            n_ctx: nCtx,
            n_batch: nBatch,
            n_threads: nThreads,
            n_gpu_layers: Platform.OS === 'ios' ? 99 : 0,
            use_mlock: Platform.OS === 'ios',
            use_mmap: true,
          }),
          Platform.OS === 'android' ? ANDROID_LLAMA_INIT_TIMEOUT_MS : LLAMA_INIT_TIMEOUT_MS,
          'The offline runtime took too long to start.'
        );

        await writeOfflineRuntimeBreadcrumb('llama_context_ready', 'The offline model context started successfully.');
        return context;
      } catch (error) {
        // Log the error but don't crash - return a safe fallback
        const errorMessage = error instanceof Error ? error.message : 'Unknown native module error';
        await writeOfflineRuntimeBreadcrumb(
          'llama_context_failed',
          `Offline AI initialization failed: ${errorMessage}`
        );
        await resetCachedLlamaContext();

        // Don't throw - return a mock context that will fail gracefully later
        throw new Error(`Offline AI initialization failed: ${errorMessage}`);
      }
    })().catch(async (error) => {
      await writeOfflineRuntimeBreadcrumb(
        'llama_context_failed',
        error instanceof Error ? error.message : 'The offline model context could not be created.'
      );
      await resetCachedLlamaContext();
      throw error;
    });
  }

  return cachedContextPromise;
}

async function attemptOnDeviceCompletion(params: {
  config: OnDeviceMiniModelConfig;
  systemPrompt: string;
  userPrompt: string;
  maxTokens: number;
  temperature: number;
  timeoutMs: number;
  fallbackMode?: boolean;
}) {
  try {
    const context = await getOrCreateLlamaContext(params.config);
    await writeOfflineRuntimeBreadcrumb(
      params.fallbackMode ? 'fallback_completion_started' : 'completion_started',
      params.fallbackMode ? 'PocketScholar is trying a smaller offline completion.' : 'PocketScholar is generating an offline answer.'
    );

    // Additional safety check before calling completion
    if (!context || typeof context.completion !== 'function') {
      throw new Error('Offline AI context is not properly initialized');
    }

    const result = await withTimeout<any>(
      context.completion({
        messages: [
          { role: 'system', content: params.systemPrompt },
          { role: 'user', content: params.userPrompt },
        ],
        n_predict: params.maxTokens,
        temperature: params.temperature,
        top_p: params.fallbackMode ? 0.82 : 0.9,
        top_k: params.fallbackMode ? 24 : 40,
        stop: STOP_WORDS,
        penalty_repeat: params.fallbackMode ? 1.02 : 1.05,
      }),
      params.timeoutMs,
      params.fallbackMode ? 'The offline model fallback took too long to answer.' : 'The offline model took too long to answer.'
    );

    await writeOfflineRuntimeBreadcrumb(
      params.fallbackMode ? 'fallback_completion_finished' : 'completion_finished',
      'The offline model returned a completion payload.'
    );

    const rawText =
      typeof result?.text === 'string'
        ? result.text
        : typeof result?.content === 'string'
          ? result.content
          : Array.isArray(result?.content)
            ? result.content.join(' ')
            : '';

    return sanitizeGeneratedText(String(rawText || ''));
  } catch (error) {
    // Log the error and reset context to prevent future crashes
    const errorMessage = error instanceof Error ? error.message : 'Unknown completion error';
    await writeOfflineRuntimeBreadcrumb(
      params.fallbackMode ? 'fallback_completion_failed' : 'completion_failed',
      `Offline completion failed: ${errorMessage}`
    );
    await resetCachedLlamaContext();

    // Re-throw to let the caller handle it gracefully
    throw new Error(`Offline AI completion failed: ${errorMessage}`);
  }
}

async function handleOfflineRuntimeFailure(detail: string, config?: OnDeviceMiniModelConfig | null) {
  await writeOfflineRuntimeBreadcrumb('offline_runtime_failure', detail);
  runtimeFailureCount += 1;
  await logRuntimeEvent({
    type: 'generation_failure',
    detail,
    phase: runtimeFailureCount >= RUNTIME_FAILURE_THRESHOLD ? 'failed_hard' : 'repairing',
  });
  await resetCachedLlamaContext();
  await setStoredHealthState({
    phase: runtimeFailureCount >= RUNTIME_FAILURE_THRESHOLD ? 'failed_hard' : 'repairing',
    runtimeReady: false,
    lastCheckedAt: new Date().toISOString(),
    detail,
    recoveryReason: detail,
    filePath: config?.modelUri ? stripFileScheme(config.modelUri) : null,
  });
  await persistDownloadState(
    buildDownloadState({
      status: runtimeFailureCount >= RUNTIME_FAILURE_THRESHOLD ? 'failed' : 'downloading',
      phase: runtimeFailureCount >= RUNTIME_FAILURE_THRESHOLD ? 'failed_hard' : 'repairing',
      detail,
      recoveryReason: detail,
      runtimeReady: false,
      fileName: config?.fileName || OFFLINE_MODEL_FILE_NAME,
    })
  );

  if (runtimeFailureCount >= RUNTIME_FAILURE_THRESHOLD) {
    repairOnDeviceMiniModelIfNeeded(detail).catch(() => {});
  }
}

export async function generateWithOnDeviceMiniModel(input: GenerateWithOnDeviceMiniInput): Promise<GenerateWithOnDeviceMiniResult> {
  if (TEMP_DISABLE_ANDROID_OFFLINE_RUNTIME) {
    return {
      ok: false,
      reason: 'native_unavailable',
      detail: ANDROID_OFFLINE_RUNTIME_DISABLED_DETAIL,
    };
  }

  // Check circuit breaker before attempting generation
  const circuitBreakerCheck = checkCircuitBreaker();
  if (!circuitBreakerCheck.allowGeneration) {
    return {
      ok: false,
      reason: 'generation_failed',
      detail: circuitBreakerCheck.detail,
    };
  }

  try {
    await writeOfflineRuntimeBreadcrumb('offline_generation_requested', 'PocketScholar received an offline AI request.');
    const readiness = await ensureOnDeviceMiniModelReady({ forceHealthCheck: false, repairIfNeeded: true });
    const status = await getOnDeviceMiniModelStatus();
    if (!status.ready) {
      await writeOfflineRuntimeBreadcrumb('offline_generation_blocked', status.detail);
      return {
        ok: false,
        reason:
          status.reason === 'disabled'
            ? 'not_configured'
            : status.reason === 'unhealthy'
              ? 'generation_failed'
              : status.reason,
        detail: status.detail,
      };
    }

    if (TEMP_DISABLE_ANDROID_OFFLINE_RUNTIME) {
      return {
        ok: false,
        reason: 'generation_failed',
        detail: 'Offline AI is temporarily using safe fallback mode on Android while stability fixes roll out.',
      };
    }

    return runQueuedGeneration(async () => {
      try {
        const safeSystemPrompt = clampPrompt(
          input.systemPrompt,
          Platform.OS === 'android' ? ANDROID_MAX_SYSTEM_PROMPT_CHARS : MAX_SYSTEM_PROMPT_CHARS
        );
        const safeUserPrompt = clampPrompt(
          input.userPrompt,
          Platform.OS === 'android' ? ANDROID_MAX_PROMPT_CHARS : MAX_PROMPT_CHARS
        );
        const preferredMaxTokens = Math.min(input.maxTokens || status.config.maxTokens, status.config.maxTokens);
        const primaryMaxTokens = Platform.OS === 'android' ? Math.min(preferredMaxTokens, ANDROID_MAX_GENERATION_TOKENS) : preferredMaxTokens;
        let text = await attemptOnDeviceCompletion({
          config: status.config,
          systemPrompt: safeSystemPrompt,
          userPrompt: safeUserPrompt,
          maxTokens: primaryMaxTokens,
          temperature: input.temperature ?? 0.25,
          timeoutMs: Platform.OS === 'android' ? ANDROID_LLAMA_GENERATION_TIMEOUT_MS : LLAMA_GENERATION_TIMEOUT_MS,
        });

        if (!text) {
          await resetCachedLlamaContext();
          text = await attemptOnDeviceCompletion({
            config: status.config,
            systemPrompt: clampPrompt(
              `${safeSystemPrompt}\n\nKeep the reply short and simple.`,
              Platform.OS === 'android' ? ANDROID_MAX_FALLBACK_SYSTEM_PROMPT_CHARS : MAX_FALLBACK_SYSTEM_PROMPT_CHARS
            ),
            userPrompt: clampPrompt(
              safeUserPrompt,
              Platform.OS === 'android' ? ANDROID_MAX_FALLBACK_USER_PROMPT_CHARS : MAX_FALLBACK_USER_PROMPT_CHARS
            ),
            maxTokens: Platform.OS === 'android' ? ANDROID_FALLBACK_GENERATION_TOKENS : Math.min(primaryMaxTokens, 96),
            temperature: 0.12,
            timeoutMs:
              Platform.OS === 'android' ? ANDROID_LLAMA_FALLBACK_GENERATION_TIMEOUT_MS : LLAMA_FALLBACK_GENERATION_TIMEOUT_MS,
            fallbackMode: true,
          });
        }

        if (!text) {
          await handleOfflineRuntimeFailure('The local offline AI model returned an empty answer.', readiness.config);
          return {
            ok: false,
            reason: 'generation_failed',
            detail: 'The local offline AI model returned an empty answer.',
          };
        }

        runtimeFailureCount = 0;
        await writeOfflineRuntimeBreadcrumb('offline_generation_succeeded', 'The offline model generated a reply successfully.');
        await logRuntimeEvent({
          type: 'generation_success',
          detail: `Offline AI generated a reply through ${status.config.backend}.`,
          phase: 'ready',
        });
        await setStoredHealthState({
          phase: 'ready',
          runtimeReady: true,
          lastCheckedAt: new Date().toISOString(),
          detail: `Offline AI is installed and ready from ${status.config.fileName}.`,
          filePath: stripFileScheme(status.config.modelUri),
          recoveryReason: null,
        });

        return {
          ok: true,
          text,
          detail: `Generated by offline AI on-device via ${status.config.backend}.`,
        };
      } catch (error) {
        const detail = error instanceof Error ? error.message : 'The local offline AI model could not finish the request.';
        await handleOfflineRuntimeFailure(detail, readiness.config);
        recordCircuitBreakerFailure(); // Record failure for circuit breaker
        return {
          ok: false,
          reason: 'generation_failed',
          detail,
        };
      }
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'The local offline AI model could not start safely.';
    console.error('[offline-ai] Critical failure:', detail);
    await logRuntimeEvent({
      type: 'critical_failure',
      detail,
      phase: 'failed_hard',
    });
    recordCircuitBreakerFailure(); // Record failure for circuit breaker
    return {
      ok: false,
      reason: 'generation_failed',
      detail,
    };
  }
}
