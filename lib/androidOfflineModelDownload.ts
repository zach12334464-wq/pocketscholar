import AsyncStorage from '@react-native-async-storage/async-storage';
import { NativeModules, Platform } from 'react-native';

const { OfflineModelDownloadManager } = NativeModules;

const DOWNLOAD_ID_KEY = 'pocketscholar_native_download_id';
const DOWNLOAD_FILE_PATH_KEY = 'pocketscholar_native_download_path';

export function hasNativeOfflineModelDownloader() {
  return Platform.OS === 'android' && Boolean(OfflineModelDownloadManager);
}

export async function clearSafDownload(): Promise<void> {
await AsyncStorage.multiRemove([
DOWNLOAD_ID_KEY,
DOWNLOAD_FILE_PATH_KEY,
'pocketscholar_download_snapshot',
'offline_model_download_pause_state',
'offline_model_chunk_state',
]);
}

export async function getSafDirectoryUri(): Promise<string | null> {
  return null;
}

export async function getSafFileUri(): Promise<string | null> {
  return null;
}

export async function requestSafDirectoryPermission(): Promise<string | null> {
  return 'granted';
}

export async function startNativeOfflineModelDownload(
  url: string,
  fileName: string
): Promise<{ downloadId: number }> {
  if (!OfflineModelDownloadManager) {
    throw new Error('Native download module not available.');
  }
  const result = await OfflineModelDownloadManager.startDownload(url, fileName);
  await AsyncStorage.setItem(DOWNLOAD_ID_KEY, String(result.downloadId));
  await AsyncStorage.setItem(DOWNLOAD_FILE_PATH_KEY, result.filePath);
  return { downloadId: result.downloadId };
}

export async function getNativeOfflineModelDownloadStatus(
  downloadId: number
): Promise<{
  status: 'pending' | 'running' | 'paused' | 'successful' | 'failed' | 'unknown';
  reason?: string;
  bytesDownloaded?: number;
  totalBytes?: number;
  localUri?: string;
  filePath?: string;
} | null> {
  if (!OfflineModelDownloadManager) return null;
  try {
    return await OfflineModelDownloadManager.getStatus(downloadId);
  } catch {
    return null;
  }
}

export async function removeNativeOfflineModelDownload(
  downloadId: number
): Promise<boolean> {
  if (!OfflineModelDownloadManager) return false;
  try {
    await OfflineModelDownloadManager.removeDownload(downloadId);
    await AsyncStorage.multiRemove([DOWNLOAD_ID_KEY, DOWNLOAD_FILE_PATH_KEY]);
    return true;
  } catch {
    return false;
  }
}

export async function downloadToSafWithProgress(
  url: string,
  _directoryUri: string,
  fileName: string,
  onProgress: (percent: number) => void
): Promise<string> {
  if (!OfflineModelDownloadManager) {
    throw new Error('Native download module not available on this device.');
  }

  // Clear all old snapshot/resumable data first
  await AsyncStorage.multiRemove([
  'pocketscholar_download_snapshot',
  'offline_model_download_pause_state',
  'offline_model_chunk_state',
  ]);

  // Clear any previous download
  let downloadId = 0;
  try {
    const saved = await AsyncStorage.getItem(DOWNLOAD_ID_KEY);
    if (saved) downloadId = Number(saved);
  } catch {}

  if (downloadId > 0) {
    try {
      const existing = await OfflineModelDownloadManager.getStatus(downloadId);
      if (!existing || existing.status === 'failed') {
        await OfflineModelDownloadManager.removeDownload(downloadId);
        downloadId = 0;
      }
    } catch {
      downloadId = 0;
    }
  }

  // Start fresh download if needed
  if (downloadId <= 0) {
    const result = await OfflineModelDownloadManager.startDownload(url, fileName);
    downloadId = Number(result.downloadId);
    await AsyncStorage.setItem(DOWNLOAD_ID_KEY, String(downloadId));
    await AsyncStorage.setItem(DOWNLOAD_FILE_PATH_KEY, result.filePath);
  }

  // Poll for progress
  const POLL_INTERVAL = 1500;
  while (true) {
    await new Promise(r => setTimeout(r, POLL_INTERVAL));

    let status;
    try {
      status = await OfflineModelDownloadManager.getStatus(downloadId);
    } catch {
      continue;
    }

    if (!status) throw new Error('Download lost — please try again.');

    if (status.totalBytes > 0 && status.bytesDownloaded > 0) {
      const percent = Math.round((status.bytesDownloaded / status.totalBytes) * 100);
      onProgress(Math.min(percent, 99));
    }

    if (status.status === 'successful') {
      const savedFilePath = await AsyncStorage.getItem(DOWNLOAD_FILE_PATH_KEY);
      const localUri =
        typeof status.localUri === 'string' && status.localUri.trim().length > 0
          ? status.localUri
          : savedFilePath
            ? `file://${savedFilePath.replace(/^file:\/\//, '')}`
            : null;

      if (!localUri) {
        throw new Error('Download succeeded but file path was lost.');
      }

      await AsyncStorage.multiRemove([DOWNLOAD_ID_KEY, DOWNLOAD_FILE_PATH_KEY]);
      onProgress(100);
      return localUri;
    }

    if (status.status === 'failed') {
      throw new Error(status.reason || 'Android Download Manager reported a failure.');
    }
  }
}
