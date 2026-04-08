import { useEffect, useMemo, useState } from 'react';
import { AppState } from 'react-native';
import {
  getAndroidOfflineRuntimeEmergencyDetail,
  getAutomaticOnDeviceMiniModelSource,
  getOnDeviceMiniModelDownloadState,
  getOnDeviceMiniModelStatus,
  isAndroidOfflineRuntimeEmergencyDisabled,
  pauseActiveOnDeviceMiniModelDownload,
  resumeOnDeviceMiniModelDownloadIfNeeded,
  subscribeToOnDeviceMiniModelDownloadState,
  type OnDeviceMiniModelDownloadState,
  type OnDeviceMiniModelStatus,
} from './onDeviceMiniModel';

export function useOfflineAiStatus() {
  const [downloadState, setDownloadState] = useState<OnDeviceMiniModelDownloadState | null>(null);
  const [status, setStatus] = useState<OnDeviceMiniModelStatus | null>(null);

  useEffect(() => {
    let active = true;

    if (!isAndroidOfflineRuntimeEmergencyDisabled()) {
      resumeOnDeviceMiniModelDownloadIfNeeded().catch(() => {});
    }

    getOnDeviceMiniModelDownloadState()
      .then((state) => {
        if (active) {
          setDownloadState(state);
        }
      })
      .catch(() => {
        if (active) {
          setDownloadState(null);
        }
      });
    getOnDeviceMiniModelStatus()
      .then((nextStatus) => {
        if (active) {
          setStatus(nextStatus);
        }
      })
      .catch(() => {
        if (active) {
          setStatus({
            ready: false,
            reason: 'missing_file',
            detail: 'Offline AI could not read its local files. Download them again.',
          });
        }
      });

    const unsubscribe = subscribeToOnDeviceMiniModelDownloadState((state) => {
      if (active) {
        setDownloadState(state);
      }
      getOnDeviceMiniModelStatus()
        .then((nextStatus) => {
          if (active) {
            setStatus(nextStatus);
          }
        })
        .catch(() => {
          if (active) {
            setStatus({
              ready: false,
              reason: 'missing_file',
              detail: 'Offline AI could not read its local files. Download them again.',
            });
          }
        });
    });

    const appStateSubscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'background' || nextState === 'inactive') {
        pauseActiveOnDeviceMiniModelDownload().catch(() => {});
        return;
      }

      if (nextState === 'active') {
        if (!isAndroidOfflineRuntimeEmergencyDisabled()) {
          resumeOnDeviceMiniModelDownloadIfNeeded().catch(() => {});
        }
      }
    });

    return () => {
      active = false;
      unsubscribe();
      appStateSubscription.remove();
    };
  }, []);

  return useMemo(() => {
    const automaticSource = getAutomaticOnDeviceMiniModelSource();
    const androidEmergencyDisabled = isAndroidOfflineRuntimeEmergencyDisabled();
    const downloading = downloadState?.status === 'downloading';
    const unhealthy = !status?.ready && status?.reason === 'unhealthy';
    const unverified = downloadState?.phase === 'downloaded_unverified' && !status?.ready;
    const repairing = !androidEmergencyDisabled && (downloadState?.phase === 'repairing' || downloadState?.phase === 'verifying' || unhealthy);
    const ready = Boolean(status?.ready);
    const installed = ready || downloadState?.phase === 'downloaded_unverified' || downloadState?.phase === 'ready';
    const canDownload = Boolean(automaticSource) && !installed && !downloading && !repairing;
    const downloadNotice = androidEmergencyDisabled && installed
      ? getAndroidOfflineRuntimeEmergencyDetail()
      : repairing
      ? 'Offline AI is temporarily unavailable on Android while a crash fix rolls out.'
      : unverified
      ? downloadState?.detail || status?.detail || 'Offline AI files are installed, but the local runtime still needs verification.'
      : downloading
      ? 'Offline study files are downloading now. You can keep chatting while setup finishes.'
      : downloadState?.detail?.includes('paused')
        ? 'Offline AI download is paused. Open the app and it will resume.'
        : canDownload
        ? 'Offline study files are available to download for private use.'
        : '';
    const badgeLabel = androidEmergencyDisabled && installed
      ? 'Offline AI unavailable'
      : repairing
      ? 'Repairing offline AI'
      : unverified
      ? 'Offline AI needs verification'
      : downloading
      ? 'Downloading offline files'
      : '';
    const detail =
      androidEmergencyDisabled && installed
        ? getAndroidOfflineRuntimeEmergencyDetail()
        : downloading || repairing || unverified || canDownload || downloadState?.status === 'failed'
        ? downloadState?.detail || status?.detail || ''
        : '';

    return {
      ready,
      installed,
      downloading,
      repairing,
      canDownload,
      downloadNotice,
      badgeLabel,
      detail,
      phase: downloadState?.phase || (ready ? 'ready' : 'not_installed'),
      requiresAttention: (androidEmergencyDisabled && installed) || repairing || unverified || downloadState?.status === 'failed' || unhealthy,
    };
  }, [downloadState, status]);
}
