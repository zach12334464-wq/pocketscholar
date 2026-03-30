import AsyncStorage from '@react-native-async-storage/async-storage';
import { router } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Image, StatusBar, StyleSheet, Text, View } from 'react-native';
import { supabase } from '../lib/supabase';

const SPLASH_DURATION_MS = 2500;

type SplashExperienceProps = {
  onComplete?: () => void;
  navigateOnComplete?: boolean;
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function SplashExperience({ onComplete, navigateOnComplete = true }: SplashExperienceProps) {
  const [typedName, setTypedName] = useState('');
  const [progress, setProgress] = useState(0);
  const logoOpacity = useRef(new Animated.Value(0)).current;
  const logoScale = useRef(new Animated.Value(0.84)).current;
  const taglineOpacity = useRef(new Animated.Value(0)).current;
  const cursorOpacity = useRef(new Animated.Value(1)).current;
  const pulse = useRef(new Animated.Value(1)).current;
  const cursorLoopRef = useRef<Animated.CompositeAnimation | null>(null);
  const pulseLoopRef = useRef<Animated.CompositeAnimation | null>(null);
  const mountedRef = useRef(true);

  const APP_NAME = 'PocketScholar';
  const TAGLINE = 'Built for students. Works offline.';

  const navigateNext = useCallback(async () => {
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (!mountedRef.current) return;

      if (!session) {
        router.replace('/auth' as never);
        return;
      }

      const onboardingComplete = await AsyncStorage.getItem('onboarding_complete');
      if (!mountedRef.current) return;

      if (onboardingComplete === 'true') {
        router.replace('/' as never);
        return;
      }

      router.replace('/onboarding' as never);
    } catch {
      if (mountedRef.current) {
        router.replace('/auth' as never);
      }
    }
  }, []);

  const startAnimation = useCallback(async () => {
    Animated.parallel([
      Animated.timing(logoOpacity, { toValue: 1, duration: 420, useNativeDriver: true }),
      Animated.spring(logoScale, { toValue: 1, tension: 90, friction: 11, useNativeDriver: true }),
    ]).start();

    const pulseLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1.05, duration: 650, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 1, duration: 650, useNativeDriver: true }),
      ])
    );
    pulseLoopRef.current = pulseLoop;
    pulseLoop.start();

    await sleep(320);
    if (!mountedRef.current) return;

    const cursorLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(cursorOpacity, { toValue: 0, duration: 360, useNativeDriver: true }),
        Animated.timing(cursorOpacity, { toValue: 1, duration: 360, useNativeDriver: true }),
      ])
    );
    cursorLoopRef.current = cursorLoop;
    cursorLoop.start();

    for (let i = 0; i < APP_NAME.length; i += 1) {
      await sleep(55);
      if (!mountedRef.current) return;
      setTypedName(APP_NAME.slice(0, i + 1));
      setProgress(Math.round(((i + 1) / APP_NAME.length) * 70));
    }

    await sleep(120);
    if (!mountedRef.current) return;

    Animated.timing(taglineOpacity, { toValue: 1, duration: 320, useNativeDriver: true }).start();

    for (let value = 72; value <= 100; value += 4) {
      await sleep(45);
      if (!mountedRef.current) return;
      setProgress(value);
    }

    cursorLoopRef.current?.stop();
    cursorOpacity.setValue(1);

    const remaining = Math.max(0, SPLASH_DURATION_MS - 320 - APP_NAME.length * 55 - 120 - 8 * 45);
    if (remaining > 0) {
      await sleep(remaining);
    }

    if (!mountedRef.current) return;

    if (navigateOnComplete) {
      await navigateNext();
    }

    if (mountedRef.current) {
      onComplete?.();
    }
  }, [APP_NAME, cursorOpacity, logoOpacity, logoScale, navigateNext, navigateOnComplete, onComplete, pulse, taglineOpacity]);

  useEffect(() => {
    mountedRef.current = true;
    startAnimation();

    return () => {
      mountedRef.current = false;
      cursorLoopRef.current?.stop();
      pulseLoopRef.current?.stop();
    };
  }, [startAnimation]);

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#0d0d1a" />

      <Animated.View style={[styles.logoWrap, { opacity: logoOpacity, transform: [{ scale: Animated.multiply(logoScale, pulse) }] }]}>
        <Image source={require('../assets/logo.png')} style={styles.logo} resizeMode="contain" />
      </Animated.View>

      <View style={styles.nameRow}>
        <Text style={styles.appName}>{typedName}</Text>
        <Animated.Text style={[styles.cursor, { opacity: cursorOpacity }]}>|</Animated.Text>
      </View>

      <Animated.Text style={[styles.tagline, { opacity: taglineOpacity }]}>{TAGLINE}</Animated.Text>

      <View style={styles.progressBar}>
        <View style={[styles.progressFill, { width: `${progress}%` }]} />
      </View>
    </View>
  );
}

export default function SplashScreen() {
  return <SplashExperience />;
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0d0d1a',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  logoWrap: {
    width: 140,
    height: 140,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 24,
  },
  logo: {
    width: 132,
    height: 132,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 38,
  },
  appName: {
    color: '#ffffff',
    fontSize: 30,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  cursor: {
    color: '#e94560',
    fontSize: 30,
    marginLeft: 3,
    fontWeight: '300',
  },
  tagline: {
    color: '#a0a0b0',
    fontSize: 15,
    marginTop: 12,
    textAlign: 'center',
  },
  progressBar: {
    width: 78,
    height: 4,
    borderRadius: 999,
    backgroundColor: '#1e1e3a',
    marginTop: 28,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 999,
    backgroundColor: '#e94560',
  },
});
