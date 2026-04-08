import AsyncStorage from '@react-native-async-storage/async-storage';
import { ensureOnDeviceMiniModelReady, isAndroidOfflineRuntimeEmergencyDisabled } from './onDeviceMiniModel';

export async function getPostAuthRoute() {
  if (isAndroidOfflineRuntimeEmergencyDisabled()) {
    const onboardingComplete = await AsyncStorage.getItem('onboarding_complete');
    return onboardingComplete === 'true' ? '/' : '/onboarding';
  }

  const readiness = await ensureOnDeviceMiniModelReady({ forceHealthCheck: false, repairIfNeeded: true });
  if (!readiness.runtimeReady) {
    return '/offline-ai-setup';
  }
  const onboardingComplete = await AsyncStorage.getItem('onboarding_complete');
  return onboardingComplete === 'true' ? '/' : '/onboarding';
}

export async function getSignedInStartupRoute() {
  if (isAndroidOfflineRuntimeEmergencyDisabled()) {
    return getPostAuthRoute();
  }

  const readiness = await ensureOnDeviceMiniModelReady({ forceHealthCheck: false, repairIfNeeded: true });
  if (!readiness.runtimeReady) {
    return '/offline-ai-setup';
  }

  return getPostAuthRoute();
}
