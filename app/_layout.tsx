import { Stack, router, usePathname } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Animated, Image, Modal, Pressable, ScrollView, StatusBar, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { SplashExperience } from './splash';
import { getAppConnectivityMode } from '../lib/appMode';
import { deleteChatThread, ensureFreshChatThread, getChatThreads, StoredChatFeature, StoredChatThread } from '../lib/chatHistory';
import { supabase } from '../lib/supabase';

export const unstable_settings = {
  initialRouteName: 'splash',
};

const DRAWER_WIDTH = 300;

const SCREENS = [
  { name: 'index', label: 'Chat', symbol: '\u2726' },
  { name: 'ask', label: 'Ask', symbol: '\u25c9' },
  { name: 'quiz', label: 'Quiz', symbol: '\u229e' },
  { name: 'explore', label: 'Explore', symbol: '\u25ce' },
  { name: 'library', label: 'Library', symbol: '\u25a3' },
  { name: 'settings', label: 'Settings', symbol: '\u2699' },
] as const;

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
  const [menuOpen, setMenuOpen] = useState(false);
  const [sessionEmail, setSessionEmail] = useState<string | null>(null);
  const [connectivityMode, setConnectivityMode] = useState<'online' | 'offline'>('online');
  const [showLaunchSplash, setShowLaunchSplash] = useState(true);
  const [drawerThreads, setDrawerThreads] = useState<StoredChatThread[]>([]);
  const slideAnim = useRef(new Animated.Value(-DRAWER_WIDTH)).current;
  const pathname = usePathname();
  const isAuthRoute = pathname === '/auth';
  const isSplashRoute = pathname === '/splash';
  const isOnboardingRoute = pathname === '/onboarding';
  const hideShell = isAuthRoute || isSplashRoute || isOnboardingRoute;
  const activeRoute = pathname === '/' ? 'index' : pathname.split('/')[1] || 'index';
  const isOnline = connectivityMode === 'online';
  const activeChatFeature = useMemo<StoredChatFeature | null>(() => {
    if (activeRoute === 'index') return 'notebook';
    if (activeRoute === 'ask') return 'ask';
    return null;
  }, [activeRoute]);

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
    const refreshConnectivity = async () => {
      const mode = await getAppConnectivityMode();
      setConnectivityMode(mode);
    };

    refreshConnectivity();
    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        refreshConnectivity();
      }
    });

    return () => {
      subscription.remove();
    };
  }, []);

  useEffect(() => {
    getAppConnectivityMode().then(setConnectivityMode).catch(() => {});
    setMenuOpen(false);
    slideAnim.setValue(-DRAWER_WIDTH);
  }, [pathname, slideAnim]);

  useEffect(() => {
    if (!menuOpen || !activeChatFeature) {
      setDrawerThreads([]);
      return;
    }

    getChatThreads(activeChatFeature).then(setDrawerThreads).catch(() => setDrawerThreads([]));
  }, [menuOpen, activeChatFeature]);

  const openMenu = () => {
    if (hideShell) return;

    setMenuOpen(true);
    Animated.timing(slideAnim, {
      toValue: 0,
      duration: 220,
      useNativeDriver: true,
    }).start();
  };

  const closeMenu = () => {
    Animated.timing(slideAnim, {
      toValue: -DRAWER_WIDTH,
      duration: 180,
      useNativeDriver: true,
    }).start(() => setMenuOpen(false));
  };

  const navigate = (name: string) => {
    closeMenu();
    router.replace((name === 'index' ? '/' : `/${name}`) as never);
  };

  const navigateToChatThread = (feature: StoredChatFeature, threadId: string) => {
    closeMenu();
    const basePath = feature === 'notebook' ? '/' : '/ask';
    router.replace(`${basePath}?threadId=${encodeURIComponent(threadId)}&nonce=${Date.now()}` as never);
  };

  const handleDrawerNewChat = async () => {
    if (!activeChatFeature) return;

    closeMenu();
    const basePath = activeChatFeature === 'notebook' ? '/' : '/ask';
    router.replace(`${basePath}?threadAction=new&nonce=${Date.now()}` as never);
  };

  const handleDeleteDrawerThread = async (threadId: string) => {
    if (!activeChatFeature) return;

    const updated = await deleteChatThread(activeChatFeature, threadId);
    if (updated.length === 0) {
      const chatState = await ensureFreshChatThread(activeChatFeature);
      setDrawerThreads(chatState.threads);
      const basePath = activeChatFeature === 'notebook' ? '/' : '/ask';
      router.replace(`${basePath}?threadId=${encodeURIComponent(chatState.activeThread.id)}&nonce=${Date.now()}` as never);
      return;
    }

    setDrawerThreads(updated);
    const basePath = activeChatFeature === 'notebook' ? '/' : '/ask';
    router.replace(`${basePath}?threadId=${encodeURIComponent(updated[0].id)}&nonce=${Date.now()}` as never);
  };

  const handleSignOut = async () => {
    await supabase.auth.signOut();
    closeMenu();
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <StatusBar barStyle="light-content" backgroundColor="#0d0d1a" />

      {hideShell ? null : (
        <View style={styles.header}>
          <TouchableOpacity onPress={openMenu} style={styles.menuBtn} hitSlop={12}>
            <View style={styles.menuLine} />
            <View style={styles.menuLine} />
            <View style={styles.menuLine} />
          </TouchableOpacity>

          <View style={styles.headerCenter}>
            <Text style={styles.headerTitle}>PocketScholar</Text>
            <View style={styles.betaBadge}>
              <Text style={styles.betaText}>BETA</Text>
            </View>
          </View>

          <View style={styles.headerStatus}>
            <View style={[styles.statusDot, isOnline ? styles.statusDotOnline : styles.statusDotOffline]} />
            <Text style={[styles.statusText, isOnline ? styles.statusTextOnline : styles.statusTextOffline]}>
              {isOnline ? 'Online' : 'Offline'}
            </Text>
          </View>
        </View>
      )}

      <Modal visible={menuOpen && !hideShell} transparent animationType="none" onRequestClose={closeMenu}>
        <View style={styles.overlay}>
          <Pressable style={styles.backdrop} onPress={closeMenu} />
          <Animated.View style={[styles.drawer, { transform: [{ translateX: slideAnim }] }]}>
            <View style={styles.drawerTop}>
              <Image source={require('../assets/logo.png')} style={styles.drawerLogo} resizeMode="contain" />
              <Text style={styles.drawerTitle}>PocketScholar</Text>
              <Text style={styles.drawerEmail} numberOfLines={1}>
                {sessionEmail ?? 'student@pocketscholar'}
              </Text>
            </View>

            <View style={styles.divider} />

            <View style={styles.navList}>
              {SCREENS.map((item) => {
                const active = activeRoute === item.name;
                const itemFeature: StoredChatFeature | null = item.name === 'index' ? 'notebook' : item.name === 'ask' ? 'ask' : null;
                const showChatDropdown = active && activeChatFeature === itemFeature && itemFeature !== null;
                return (
                  <View key={item.name}>
                    <TouchableOpacity style={styles.navItem} onPress={() => navigate(item.name)}>
                      <View style={[styles.navActiveBar, active && styles.navActiveBarVisible]} />
                      <Text style={[styles.navSymbol, active && styles.navTextActive]}>{item.symbol}</Text>
                      <Text style={[styles.navLabel, active && styles.navTextActive]}>{item.label}</Text>
                    </TouchableOpacity>

                    {showChatDropdown ? (
                      <View style={styles.chatDropdown}>
                        <View style={styles.chatDropdownHeader}>
                          <Text style={styles.chatDropdownTitle}>{item.name === 'index' ? 'Notebook Chats' : 'Ask Chats'}</Text>
                          <TouchableOpacity onPress={handleDrawerNewChat}>
                            <Text style={styles.chatDropdownAction}>New</Text>
                          </TouchableOpacity>
                        </View>

                        <ScrollView style={styles.chatDropdownList} contentContainerStyle={styles.chatDropdownListContent}>
                          {drawerThreads.length === 0 ? (
                            <Text style={styles.chatDropdownEmpty}>No previous chats yet.</Text>
                          ) : (
                            drawerThreads.map((thread) => (
                              <View key={thread.id} style={styles.chatDropdownItem}>
                                <TouchableOpacity style={styles.chatDropdownItemMain} onPress={() => navigateToChatThread(itemFeature, thread.id)}>
                                  <Text style={styles.chatDropdownItemTitle} numberOfLines={2}>
                                    {getThreadPreviewTitle(thread)}
                                  </Text>
                                  <Text style={styles.chatDropdownItemMeta} numberOfLines={1}>
                                    {formatTimeAgo(thread.updatedAt)}
                                  </Text>
                                </TouchableOpacity>
                                <TouchableOpacity style={styles.chatDropdownDelete} onPress={() => handleDeleteDrawerThread(thread.id)}>
                                  <Text style={styles.chatDropdownDeleteText}>X</Text>
                                </TouchableOpacity>
                              </View>
                            ))
                          )}
                        </ScrollView>
                      </View>
                    ) : null}
                  </View>
                );
              })}
            </View>

            <View style={styles.drawerBottom}>
              <View style={styles.divider} />
              <TouchableOpacity onPress={handleSignOut} style={styles.signOutWrap}>
                <Text style={styles.signOutText}>Sign Out</Text>
              </TouchableOpacity>
              <Text style={styles.versionText}>Version 1.0</Text>
              <Text style={styles.tagline}>Built for students. Works offline.</Text>
            </View>
          </Animated.View>
        </View>
      </Modal>

      <View style={styles.stackWrap}>
        <Stack initialRouteName="splash" screenOptions={{ headerShown: false, contentStyle: { backgroundColor: '#0d0d1a' } }} />
      </View>

      {showLaunchSplash ? (
        <View style={styles.launchSplashOverlay} pointerEvents="auto">
          <SplashExperience onComplete={() => setShowLaunchSplash(false)} />
        </View>
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0d0d1a' },
  header: {
    height: 60,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#1e1e3a',
    backgroundColor: '#0d0d1a',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  menuBtn: {
    width: 34,
    height: 34,
    justifyContent: 'center',
    gap: 5,
  },
  menuLine: {
    width: 22,
    height: 2,
    borderRadius: 2,
    backgroundColor: '#ffffff',
  },
  headerCenter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerTitle: { color: '#ffffff', fontSize: 18, fontWeight: '800' },
  betaBadge: {
    borderRadius: 999,
    backgroundColor: '#e94560',
    paddingHorizontal: 7,
    paddingVertical: 3,
  },
  betaText: { color: '#ffffff', fontSize: 10, fontWeight: '800', letterSpacing: 0.5 },
  headerStatus: {
    minWidth: 74,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 6,
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 999,
  },
  statusDotOnline: { backgroundColor: '#22c55e' },
  statusDotOffline: { backgroundColor: '#e94560' },
  statusText: { fontSize: 12, fontWeight: '700' },
  statusTextOnline: { color: '#22c55e' },
  statusTextOffline: { color: '#e94560' },
  overlay: { flex: 1, justifyContent: 'flex-start' },
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.75)' },
  drawer: {
    width: DRAWER_WIDTH,
    height: '100%',
    backgroundColor: '#0d0d1a',
    borderRightWidth: 1,
    borderRightColor: '#1e1e3a',
    paddingHorizontal: 20,
    paddingTop: 24,
    paddingBottom: 22,
  },
  drawerTop: { alignItems: 'flex-start' },
  drawerLogo: { width: 64, height: 64, marginBottom: 18 },
  drawerTitle: { color: '#ffffff', fontSize: 24, fontWeight: '800' },
  drawerEmail: { color: '#a0a0b0', fontSize: 12, marginTop: 6, maxWidth: '100%' },
  divider: { height: 1, backgroundColor: '#1e1e3a', marginVertical: 18 },
  navList: { paddingTop: 4 },
  navItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingVertical: 18,
    position: 'relative',
  },
  navActiveBar: {
    width: 3,
    height: 24,
    borderRadius: 999,
    backgroundColor: 'transparent',
    marginRight: 2,
  },
  navActiveBarVisible: { backgroundColor: '#e94560' },
  navSymbol: {
    color: '#ffffff',
    fontSize: 16,
    width: 18,
    textAlign: 'center',
  },
  navLabel: { color: '#ffffff', fontSize: 16, fontWeight: '600' },
  navTextActive: { color: '#e94560' },
  chatDropdown: {
    marginLeft: 24,
    marginTop: -4,
    marginBottom: 8,
    paddingLeft: 12,
    borderLeftWidth: 1,
    borderLeftColor: '#1e1e3a',
    maxHeight: 240,
  },
  chatDropdownHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  chatDropdownTitle: { color: '#a0a0b0', fontSize: 12, fontWeight: '700' },
  chatDropdownAction: { color: '#e94560', fontSize: 12, fontWeight: '800' },
  chatDropdownList: { maxHeight: 180 },
  chatDropdownListContent: { gap: 2, paddingBottom: 4 },
  chatDropdownEmpty: { color: '#a0a0b0', fontSize: 12, lineHeight: 18 },
  chatDropdownItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingLeft: 2,
    paddingRight: 0,
    paddingVertical: 8,
  },
  chatDropdownItemMain: { flex: 1 },
  chatDropdownItemTitle: { color: '#ffffff', fontSize: 12, fontWeight: '600', lineHeight: 17 },
  chatDropdownItemMeta: { color: '#6f7894', fontSize: 10, marginTop: 3 },
  chatDropdownDelete: {
    minWidth: 28,
    height: 24,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
    backgroundColor: '#161b2b',
  },
  chatDropdownDeleteText: { color: '#fda4af', fontSize: 10, fontWeight: '800', letterSpacing: 0.4 },
  drawerBottom: { paddingBottom: 10 },
  signOutWrap: { alignItems: 'center', paddingVertical: 8 },
  signOutText: { color: '#e94560', fontSize: 15, fontWeight: '700' },
  versionText: { color: '#6b7280', fontSize: 11, textAlign: 'center', marginTop: 10 },
  tagline: { color: '#3a3a5a', fontSize: 11, textAlign: 'center', marginTop: 8 },
  stackWrap: { flex: 1 },
  launchSplashOverlay: { ...StyleSheet.absoluteFillObject, zIndex: 20, elevation: 20 },
});
