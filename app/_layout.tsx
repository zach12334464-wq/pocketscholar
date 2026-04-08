import { router, Stack, useGlobalSearchParams, usePathname } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Modal, PanResponder, Pressable, ScrollView, StatusBar, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { getAppConnectivityMode, setAppConnectivityMode, subscribeToAppConnectivityMode, type AppConnectivityMode } from '../lib/appMode';
import { deleteChatThread, ensureFreshChatThread, getChatThreads, StoredChatFeature, StoredChatThread } from '../lib/chatHistory';
import { downloadLatestOnDeviceMiniModelUpdate, getOnDeviceMiniModelUpdateInfo } from '../lib/onDeviceMiniModel';
import { supabase } from '../lib/supabase';
import { useAppDialog } from '../lib/useAppDialog';
import { useOfflineAiStatus } from '../lib/useOfflineAiStatus';
import { useAppTheme } from '../lib/themeEngine';
import { SplashExperience } from './splash';

export const unstable_settings = {
  initialRouteName: 'splash',
};

const DRAWER_WIDTH = 300;
const EDGE_SWIPE_WIDTH = 28;
const OPEN_GESTURE_DISTANCE = 38;
const CLOSE_GESTURE_DISTANCE = 44;

function formatTimeAgo(value: string) {
  const diffMs = Date.now() - new Date(value).getTime();
  const diffMinutes = Math.max(1, Math.floor(diffMs / 60000));

  if (diffMinutes < 60) {
    return `${diffMinutes}m ago`;
  }

  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) {
    return `${diffHours}h ago`;
  }

  const diffDays = Math.floor(diffHours / 24);
  if (diffDays === 1) {
    return 'Yesterday';
  }

  if (diffDays < 7) {
    return `${diffDays}d ago`;
  }

  return new Date(value).toLocaleDateString([], { month: 'short', day: 'numeric' });
}

function getThreadPreviewTitle(thread: StoredChatThread) {
  const firstUserMessage = thread.messages.find((message) => message.role === 'user')?.text?.trim();
  return firstUserMessage || thread.title || 'New chat';
}

export default function Layout() {
  const { colors, mode } = useAppTheme();
  const themeStyles = useMemo(() => createStyles(colors), [colors]);
  const styles = themeStyles;
  const [menuOpen, setMenuOpen] = useState(false);
  const [connectivityMode, setConnectivityMode] = useState<AppConnectivityMode>('online');
  const [sessionEmail, setSessionEmail] = useState<string | null>(null);
  const [showLaunchSplash, setShowLaunchSplash] = useState(true);
  const [drawerThreads, setDrawerThreads] = useState<StoredChatThread[]>([]);
  const updatePromptedRef = useRef(false);
  const slideAnim = useRef(new Animated.Value(-DRAWER_WIDTH)).current;
  const pathname = usePathname();
  const params = useGlobalSearchParams<{ threadId?: string }>();
  const { showDialog, dialogNode } = useAppDialog();
  const isAuthRoute = pathname === '/auth';
  const isSplashRoute = pathname === '/splash';
  const isOfflineAiSetupRoute = pathname === '/offline-ai-setup';
  const isOnboardingRoute = pathname === '/onboarding';
  const hideShell = isAuthRoute || isSplashRoute || isOfflineAiSetupRoute || isOnboardingRoute;
  const offlineAi = useOfflineAiStatus();
  const activeRoute = pathname === '/' ? 'index' : pathname.split('/')[1] || 'index';
  /** Main chat history in this app is always notebook; drawer loads it on every screen. */
  const drawerChatFeature: StoredChatFeature = 'notebook';
  const activeDrawerThreadId =
    activeRoute === 'index' && typeof params.threadId === 'string' ? params.threadId : '';

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSessionEmail(session?.user?.email ?? null);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, currentSession) => {
      setSessionEmail(currentSession?.user?.email ?? null);
    });

    return () => {
      subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    let active = true;

    getAppConnectivityMode()
      .then((mode) => {
        if (active) {
          setConnectivityMode(mode);
        }
      })
      .catch(() => {
        if (active) {
          setConnectivityMode('online');
        }
      });

    const unsubscribeMode = subscribeToAppConnectivityMode((mode) => {
      if (active) {
        setConnectivityMode(mode);
      }
    });

    return () => {
      active = false;
      unsubscribeMode();
    };
  }, [offlineAi.installed, offlineAi.ready]);

  useEffect(() => {
    if (connectivityMode !== 'offline' || offlineAi.ready) {
      return;
    }

    setAppConnectivityMode('online').catch(() => {});
    setConnectivityMode('online');
  }, [connectivityMode, offlineAi.ready]);

  useEffect(() => {
    setMenuOpen(false);
    slideAnim.setValue(-DRAWER_WIDTH);
  }, [pathname, slideAnim]);

  useEffect(() => {
    if (!menuOpen) {
      return;
    }

    getChatThreads(drawerChatFeature).then(setDrawerThreads).catch(() => setDrawerThreads([]));
  }, [menuOpen, drawerChatFeature]);

  useEffect(() => {
    if (showLaunchSplash || updatePromptedRef.current) {
      return;
    }

    getOnDeviceMiniModelUpdateInfo()
      .then((info) => {
        if (!info.updateAvailable || updatePromptedRef.current) {
          return;
        }
        updatePromptedRef.current = true;
        showDialog({
          title: 'Offline AI update available',
          message: `${info.detail} Download the newer offline model now?`,
          actions: [
            { label: 'Later' },
            {
              label: 'Download Update',
              variant: 'primary',
              onPress: async () => {
                try {
                  await downloadLatestOnDeviceMiniModelUpdate();
                } catch (error) {
                  showDialog({
                    title: 'Update failed',
                    message: error instanceof Error ? error.message : 'The offline AI update could not start.',
                  });
                }
              },
            },
          ],
        });
      })
      .catch(() => {});
  }, [showDialog, showLaunchSplash]);

  const openMenu = useCallback(() => {
    if (hideShell) return;

    setMenuOpen(true);
    Animated.timing(slideAnim, {
      toValue: 0,
      duration: 220,
      useNativeDriver: true,
    }).start();
  }, [hideShell, slideAnim]);

  const closeMenu = useCallback(() => {
    Animated.timing(slideAnim, {
      toValue: -DRAWER_WIDTH,
      duration: 180,
      useNativeDriver: true,
    }).start(() => setMenuOpen(false));
  }, [slideAnim]);

  const navigate = (name: string) => {
    closeMenu();
    router.replace((name === 'index' ? '/' : `/${name}`) as never);
  };

  const navigateToChatThread = (feature: StoredChatFeature, threadId: string) => {
    closeMenu();
    if (feature !== 'notebook') {
      return;
    }

    router.replace(`/?threadId=${encodeURIComponent(threadId)}&nonce=${Date.now()}` as never);
  };

  const handleDrawerNewChat = async () => {
    closeMenu();
    router.replace(`/?threadAction=new&nonce=${Date.now()}` as never);
  };

  const handleDeleteDrawerThread = async (threadId: string) => {
    const updated = await deleteChatThread(drawerChatFeature, threadId);
    if (updated.length === 0) {
      const chatState = await ensureFreshChatThread(drawerChatFeature);
      setDrawerThreads(chatState.threads);
      router.replace(`/?threadId=${encodeURIComponent(chatState.activeThread.id)}&nonce=${Date.now()}` as never);
      return;
    }

    setDrawerThreads(updated);
    router.replace(`/?threadId=${encodeURIComponent(updated[0].id)}&nonce=${Date.now()}` as never);
  };

  const confirmDeleteDrawerThread = (thread: StoredChatThread) => {
    showDialog({
      title: 'Delete chat?',
      message: `Remove "${getThreadPreviewTitle(thread)}" from your ${thread.feature === 'notebook' ? 'Notebook' : 'Ask'} history?`,
      actions: [
        { label: 'Cancel' },
        {
          label: 'Delete',
          variant: 'danger',
          onPress: async () => {
            await handleDeleteDrawerThread(thread.id);
          },
        },
      ],
    });
  };

  const handleSignOut = async () => {
    await supabase.auth.signOut();
    closeMenu();
    router.replace('/auth' as never);
  };

  const edgeSwipeResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_event, gestureState) =>
          !menuOpen &&
          !hideShell &&
          Math.abs(gestureState.dy) < 18 &&
          gestureState.dx > 12,
        onPanResponderRelease: (_event, gestureState) => {
          if (gestureState.dx > OPEN_GESTURE_DISTANCE) {
            openMenu();
          }
        },
      }),
    [hideShell, menuOpen, openMenu]
  );

  const drawerSwipeResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_event, gestureState) =>
          menuOpen &&
          Math.abs(gestureState.dy) < 18 &&
          Math.abs(gestureState.dx) > 12,
        onPanResponderRelease: (_event, gestureState) => {
          if (gestureState.dx < -CLOSE_GESTURE_DISTANCE) {
            closeMenu();
          }
        },
      }),
    [menuOpen, closeMenu]
  );

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <StatusBar barStyle={mode === 'light' ? 'dark-content' : 'light-content'} backgroundColor={colors.bgPrimary} />

      {hideShell ? null : (
        <>
          <View style={styles.header}>
            <TouchableOpacity onPress={openMenu} style={styles.menuBtn} hitSlop={12}>
              <View style={styles.menuLine} />
              <View style={styles.menuLine} />
              <View style={styles.menuLine} />
            </TouchableOpacity>

            <View style={styles.headerCenter}>
              <Text style={styles.headerTitle}>PocketScholar</Text>
              <View style={styles.headerSubtitleRow}>
                <Text style={styles.headerSubtitle}>{activeRoute === 'index' ? 'Chat' : 'PocketScholar'}</Text>
                <View style={styles.headerModeChip}>
                  <View
                    style={[
                      styles.headerModeDot,
                      { backgroundColor: connectivityMode === 'online' ? '#22c55e' : '#ef4444' },
                    ]}
                  />
                  <Text style={styles.headerModeText}>{connectivityMode === 'online' ? 'Online' : 'Offline'}</Text>
                </View>
                <View style={styles.betaBadge}>
                  <Text style={styles.betaText}>BETA</Text>
                </View>
              </View>
            </View>
            <View style={styles.headerSpacer} />
          </View>
          {offlineAi.requiresAttention || offlineAi.downloading ? (
            <View style={styles.offlineBanner}>
              <Text style={styles.offlineBannerTitle}>
                {offlineAi.repairing ? 'Offline AI unavailable' : offlineAi.downloading ? 'Offline AI is downloading' : 'Offline AI unavailable'}
              </Text>
              <Text style={styles.offlineBannerText}>{offlineAi.detail || offlineAi.downloadNotice}</Text>
            </View>
          ) : null}
        </>
      )}

      <Modal visible={menuOpen && !hideShell} transparent animationType="none" onRequestClose={closeMenu}>
        <View style={styles.overlay}>
          <Pressable style={styles.backdrop} onPress={closeMenu} />
          <Animated.View style={[styles.drawer, { transform: [{ translateX: slideAnim }] }]} {...drawerSwipeResponder.panHandlers}>
            <View style={styles.drawerHeader}>
              <Text style={styles.drawerTitle}>PocketScholar</Text>
              <View style={styles.drawerHeaderBadgeRow}>
                <View
                  style={[
                    styles.drawerModeBadge,
                    {
                      borderColor: connectivityMode === 'online' ? '#166534' : '#1e1e3a',
                      backgroundColor: connectivityMode === 'online' ? '#052e16' : '#11162a',
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.drawerModeDot,
                      { backgroundColor: connectivityMode === 'online' ? '#22c55e' : '#6b7280' },
                    ]}
                  />
                  <Text
                    style={[
                      styles.drawerModeText,
                      { color: connectivityMode === 'online' ? '#22c55e' : '#6b7280' },
                    ]}
                  >
                    {connectivityMode === 'online' ? 'Online' : 'Offline'}
                  </Text>
                </View>
                <View style={styles.drawerBetaBadge}>
                  <Text style={styles.drawerBetaText}>BETA</Text>
                </View>
              </View>
            </View>

            <View style={styles.drawerNav}>
              <TouchableOpacity style={styles.drawerNewChat} onPress={handleDrawerNewChat} activeOpacity={0.85}>
                <Text style={styles.drawerNewChatText}>+ New Chat</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.drawerNavBtn} onPress={() => navigate('library')} activeOpacity={0.8}>
                <Text style={styles.drawerNavBtnText}>Library</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.drawerNavBtn} onPress={() => navigate('explore')} activeOpacity={0.8}>
                <Text style={styles.drawerNavBtnText}>Explore</Text>
              </TouchableOpacity>
            </View>

            <View style={styles.drawerHistorySection}>
              <Text style={styles.drawerHistoryLabel}>Today</Text>
              <ScrollView style={styles.drawerHistory} contentContainerStyle={styles.drawerHistoryContent} showsVerticalScrollIndicator={false}>
                {drawerThreads.length === 0 ? (
                  <Text style={styles.drawerHistoryEmpty}>No chats yet.</Text>
                ) : (
                  (() => {
                    const today: StoredChatThread[] = [];
                    const yesterday: StoredChatThread[] = [];
                    const older: StoredChatThread[] = [];
                    const now = Date.now();
                    drawerThreads.forEach((t) => {
                      const diff = now - new Date(t.updatedAt).getTime();
                      const hours = diff / 3600000;
                      if (hours < 24) today.push(t);
                      else if (hours < 48) yesterday.push(t);
                      else older.push(t);
                    });
                    return (
                      <>
                        {today.map((thread) => (
                          <TouchableOpacity
                            key={thread.id}
                            style={[styles.drawerThreadItem, activeDrawerThreadId === thread.id && styles.drawerThreadItemActive]}
                            onPress={() => navigateToChatThread('notebook', thread.id)}
                            onLongPress={() => confirmDeleteDrawerThread(thread)}
                            delayLongPress={260}
                            activeOpacity={0.85}
                          >
                            <Text style={[styles.drawerThreadPreview, activeDrawerThreadId === thread.id && styles.drawerThreadPreviewActive]} numberOfLines={1}>
                              {getThreadPreviewTitle(thread)}
                            </Text>
                            <Text style={styles.drawerThreadTime}>{formatTimeAgo(thread.updatedAt)}</Text>
                          </TouchableOpacity>
                        ))}
                        {yesterday.length > 0 && <Text style={styles.drawerHistoryLabel}>Yesterday</Text>}
                        {yesterday.map((thread) => (
                          <TouchableOpacity
                            key={thread.id}
                            style={[styles.drawerThreadItem, activeDrawerThreadId === thread.id && styles.drawerThreadItemActive]}
                            onPress={() => navigateToChatThread('notebook', thread.id)}
                            onLongPress={() => confirmDeleteDrawerThread(thread)}
                            delayLongPress={260}
                            activeOpacity={0.85}
                          >
                            <Text style={[styles.drawerThreadPreview, activeDrawerThreadId === thread.id && styles.drawerThreadPreviewActive]} numberOfLines={1}>
                              {getThreadPreviewTitle(thread)}
                            </Text>
                            <Text style={styles.drawerThreadTime}>{formatTimeAgo(thread.updatedAt)}</Text>
                          </TouchableOpacity>
                        ))}
                        {older.length > 0 && <Text style={styles.drawerHistoryLabel}>Older</Text>}
                        {older.map((thread) => (
                          <TouchableOpacity
                            key={thread.id}
                            style={[styles.drawerThreadItem, activeDrawerThreadId === thread.id && styles.drawerThreadItemActive]}
                            onPress={() => navigateToChatThread('notebook', thread.id)}
                            onLongPress={() => confirmDeleteDrawerThread(thread)}
                            delayLongPress={260}
                            activeOpacity={0.85}
                          >
                            <Text style={[styles.drawerThreadPreview, activeDrawerThreadId === thread.id && styles.drawerThreadPreviewActive]} numberOfLines={1}>
                              {getThreadPreviewTitle(thread)}
                            </Text>
                            <Text style={styles.drawerThreadTime}>{formatTimeAgo(thread.updatedAt)}</Text>
                          </TouchableOpacity>
                        ))}
                      </>
                    );
                  })()
                )}
              </ScrollView>
            </View>

            <View style={styles.drawerFooter}>
              <Text style={styles.drawerFooterEmail} numberOfLines={1}>{sessionEmail ?? 'student'}</Text>
              <View style={styles.drawerFooterBtnRow}>
                <TouchableOpacity style={styles.drawerFooterBtn} onPress={() => navigate('settings')} activeOpacity={0.8}>
                  <Text style={styles.drawerFooterBtnText}>Settings</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[styles.drawerFooterBtn, styles.drawerFooterBtnDanger]} onPress={handleSignOut} activeOpacity={0.8}>
                  <Text style={styles.drawerFooterBtnTextDanger}>Logout</Text>
                </TouchableOpacity>
              </View>
            </View>
          </Animated.View>
        </View>
      </Modal>
      {dialogNode}

      <View style={styles.stackWrap}>
        <Stack initialRouteName="splash" screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bgPrimary } }} />
      </View>

      {!menuOpen && !hideShell ? <View style={styles.edgeSwipeZone} pointerEvents="box-only" {...edgeSwipeResponder.panHandlers} /> : null}

      {showLaunchSplash ? (
        <View style={styles.launchSplashOverlay} pointerEvents="auto">
          <SplashExperience navigateOnComplete={false} onComplete={() => setShowLaunchSplash(false)} />
        </View>
      ) : null}
    </SafeAreaView>
  );
}

const createStyles = (colors: ReturnType<typeof useAppTheme>['colors']) => StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bgPrimary },
  header: {
    height: 60,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderLight,
    backgroundColor: colors.bgPrimary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  menuBtn: {
    width: 38,
    height: 38,
    borderRadius: 14,
    backgroundColor: colors.cardBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  menuLine: {
    width: 20,
    height: 2,
    borderRadius: 1,
    backgroundColor: colors.textPrimary,
    marginVertical: 1,
  },
  headerCenter: {
    flexDirection: 'column',
    alignItems: 'flex-start',
    gap: 6,
  },
  headerSubtitleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  headerModeChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 4,
    backgroundColor: colors.cardBg,
    borderWidth: 1,
    borderColor: colors.borderDefault,
  },
  headerModeDot: {
    width: 8,
    height: 8,
    borderRadius: 999,
  },
  headerModeText: { color: colors.textSecondary, fontSize: 11, fontWeight: '700' },
  headerTitle: { color: colors.textPrimary, fontSize: 18, fontWeight: '800' },
  headerSubtitle: { color: colors.textTertiary, fontSize: 12, fontWeight: '600' },
  betaBadge: {
    borderRadius: 999,
    backgroundColor: '#e94560',
    paddingHorizontal: 7,
    paddingVertical: 3,
  },
  betaText: { color: '#ffffff', fontSize: 10, fontWeight: '800', letterSpacing: 0.5 },
  headerSpacer: { width: 34 },
  overlay: { flex: 1, justifyContent: 'flex-start' },
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.75)' },
  edgeSwipeZone: {
    position: 'absolute',
    left: 0,
    top: 60,
    bottom: 0,
    width: EDGE_SWIPE_WIDTH,
    zIndex: 5,
  },
  drawer: {
    width: DRAWER_WIDTH,
    height: '100%',
    backgroundColor: '#0d0d1a',
    borderRightWidth: 1,
    borderRightColor: '#1e1e3a',
    display: 'flex',
    flexDirection: 'column',
  },
  drawerHeader: {
    backgroundColor: '#16213e',
    paddingHorizontal: 16,
    paddingTop: 18,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#1e1e3a',
  },
  drawerTitle: {
    color: '#ffffff',
    fontSize: 20,
    fontWeight: '800',
    letterSpacing: 0.2,
    marginBottom: 10,
  },
  drawerHeaderBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  drawerModeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  drawerModeDot: {
    width: 6,
    height: 6,
    borderRadius: 999,
  },
  drawerModeText: {
    fontSize: 10,
    fontWeight: '700',
  },
  drawerBetaBadge: {
    borderRadius: 999,
    backgroundColor: '#1a0a0e',
    borderWidth: 1,
    borderColor: '#3b1020',
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  drawerBetaText: {
    color: '#6b7280',
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  drawerNav: {
    paddingHorizontal: 12,
    paddingTop: 12,
    paddingBottom: 8,
    gap: 6,
  },
  drawerNewChat: {
    backgroundColor: '#e94560',
    borderRadius: 12,
    padding: 13,
    alignItems: 'center',
  },
  drawerNewChatText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '800',
  },
  drawerNavBtn: {
    borderRadius: 12,
    padding: 13,
    borderWidth: 1,
    borderColor: '#1e1e3a',
    backgroundColor: '#11162a',
  },
  drawerNavBtnText: {
    color: '#e2e8f0',
    fontSize: 14,
    fontWeight: '700',
  },
  drawerHistorySection: {
    flex: 1,
    paddingTop: 8,
  },
  drawerHistory: { flex: 1 },
  drawerHistoryContent: { paddingBottom: 8 },
  drawerHistoryEmpty: {
    color: '#6b7280',
    fontSize: 11,
    padding: 14,
  },
  drawerHistoryLabel: {
    color: '#4b5563',
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    paddingHorizontal: 14,
    paddingTop: 8,
    paddingBottom: 4,
  },
  drawerThreadItem: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    backgroundColor: '#11162a',
    marginHorizontal: 12,
    marginBottom: 3,
    borderRadius: 10,
  },
  drawerThreadItemActive: {
    backgroundColor: '#2b1020',
    borderWidth: 1,
    borderColor: '#e94560',
  },
  drawerThreadPreview: {
    color: '#94a3b8',
    fontSize: 12,
    lineHeight: 17,
  },
  drawerThreadPreviewActive: {
    color: '#ffffff',
    fontWeight: '700',
  },
  drawerThreadTime: {
    color: '#4b5563',
    fontSize: 9,
    marginTop: 2,
  },
  drawerFooter: {
    marginHorizontal: 12,
    marginTop: 12,
    marginBottom: 28,
    backgroundColor: '#16213e',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#1e1e3a',
    padding: 12,
  },
  drawerFooterEmail: {
    color: '#6b7280',
    fontSize: 10,
    marginBottom: 10,
  },
  drawerFooterBtnRow: {
    flexDirection: 'row',
    gap: 8,
  },
  drawerFooterBtn: {
    flex: 1,
    backgroundColor: '#11162a',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#1e1e3a',
    padding: 9,
    alignItems: 'center',
  },
  drawerFooterBtnText: {
    color: '#94a3b8',
    fontSize: 12,
    fontWeight: '600',
  },
  drawerFooterBtnDanger: {
    backgroundColor: '#1a0a0e',
    borderColor: '#3b1020',
  },
  drawerFooterBtnTextDanger: {
    color: '#e94560',
    fontSize: 12,
    fontWeight: '700',
  },
  drawerActions: { paddingHorizontal: 10, paddingTop: 10, paddingBottom: 4, gap: 2 },
  drawerActionRow: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 8, paddingHorizontal: 10, borderRadius: 10 },
  drawerActionText: { color: '#94a3b8', fontSize: 12 },
  drawerLogoutText: { color: '#e94560', fontSize: 12 },
  drawerDivider: { height: 1, backgroundColor: '#1e1e3a', marginVertical: 4 },
  drawerBottom: { paddingHorizontal: 10, paddingBottom: 10 },
  drawerUserRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 10, paddingVertical: 7 },
  drawerAvatar: { width: 24, height: 24, borderRadius: 12, backgroundColor: '#e94560', alignItems: 'center', justifyContent: 'center' },
  drawerAvatarText: { color: '#ffffff', fontSize: 10, fontWeight: '800' },
  drawerUserEmail: { color: '#94a3b8', fontSize: 11, flex: 1 },
  drawerLogoBox: { width: 26, height: 26, borderRadius: 8, backgroundColor: '#e94560', alignItems: 'center', justifyContent: 'center' },
  drawerLogoText: { color: '#ffffff', fontSize: 12, fontWeight: '900' },
  drawerOnlineDot: { width: 7, height: 7, borderRadius: 999 },
  stackWrap: { flex: 1 },
  offlineBanner: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: colors.cardBg,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderLight,
  },
  offlineBannerTitle: { color: colors.textPrimary, fontSize: 12, fontWeight: '800' },
  offlineBannerText: { color: colors.textSecondary, fontSize: 11, marginTop: 4, lineHeight: 16 },
  launchSplashOverlay: { ...StyleSheet.absoluteFillObject, zIndex: 20, elevation: 20 },
});
