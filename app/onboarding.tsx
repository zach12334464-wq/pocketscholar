import AsyncStorage from '@react-native-async-storage/async-storage';
import { router } from 'expo-router';
import React, { useRef, useState } from 'react';
import {
  NativeScrollEvent,
  NativeSyntheticEvent,
  SafeAreaView,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const SLIDES = [
  {
    icon: '📚',
    title: 'Welcome to PocketScholar',
    text: 'Your personal study companion that works even without internet. Built for students everywhere.',
  },
  {
    icon: '◉',
    title: 'Ask Anything',
    text: 'Ask study questions and get instant answers. Works online with AI and offline with your downloaded packs.',
  },
  {
    icon: '▣',
    title: 'Download Subject Packs',
    text: 'Go to Library and download your subjects. Mathematics, Science, History and more. Download once, study forever.',
  },
  {
    icon: '⊞',
    title: 'Test Your Knowledge',
    text: 'Generate quizzes on any topic using AI. Track your progress and see how much you have learned.',
  },
  {
    icon: '🎓',
    title: 'You Are Ready!',
    text: 'Start by asking a question or downloading a subject pack from the Library.',
  },
] as const;

export default function OnboardingScreen() {
  const scrollRef = useRef<ScrollView>(null);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [loading, setLoading] = useState(false);
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const isLastSlide = currentIndex === SLIDES.length - 1;

  const scrollToIndex = (index: number) => {
    scrollRef.current?.scrollTo({ x: index * width, animated: true });
    setCurrentIndex(index);
  };

  const handleScrollEnd = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const nextIndex = Math.round(event.nativeEvent.contentOffset.x / Math.max(width, 1));
    if (nextIndex !== currentIndex) {
      setCurrentIndex(nextIndex);
    }
  };

  const handleNext = () => {
    if (!isLastSlide) {
      scrollToIndex(currentIndex + 1);
    }
  };

  const handleSkip = () => {
    scrollToIndex(SLIDES.length - 1);
  };

  const handleGetStarted = async () => {
    if (loading) return;

    setLoading(true);
    try {
      await AsyncStorage.setItem('onboarding_complete', 'true');
      router.replace('/' as never);
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#0d0d1a" />

      {!isLastSlide ? (
        <View style={[styles.topBar, { paddingTop: Math.max(insets.top, 12) }]}>
          <TouchableOpacity style={styles.skipButton} onPress={handleSkip}>
            <Text style={styles.skipText}>Skip</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <View style={{ height: Math.max(insets.top, 12) + 44 }} />
      )}

      <ScrollView
        ref={scrollRef}
        horizontal
        pagingEnabled
        bounces={false}
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={handleScrollEnd}
        scrollEventThrottle={16}
      >
        {SLIDES.map((slide) => (
          <View key={slide.title} style={[styles.slide, { width }]}>
            <View style={styles.card}>
              <View style={styles.iconWrap}>
                <Text style={styles.icon}>{slide.icon}</Text>
              </View>
              <Text style={styles.title}>{slide.title}</Text>
              <Text style={styles.text}>{slide.text}</Text>
            </View>
          </View>
        ))}
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 18) }]}>
        <View style={styles.pagination}>
          {SLIDES.map((slide, index) => (
            <View key={slide.title} style={[styles.dot, index === currentIndex && styles.dotActive]} />
          ))}
        </View>

        {isLastSlide ? (
          <TouchableOpacity
            style={[styles.primaryButton, loading && styles.primaryButtonDisabled]}
            onPress={handleGetStarted}
            disabled={loading}
          >
            <Text style={styles.primaryButtonText}>{loading ? 'Loading...' : 'Get Started'}</Text>
          </TouchableOpacity>
        ) : (
          <TouchableOpacity style={styles.primaryButton} onPress={handleNext}>
            <Text style={styles.primaryButtonText}>Next</Text>
          </TouchableOpacity>
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0d0d1a' },
  topBar: { alignItems: 'flex-end', paddingHorizontal: 20, height: 44 },
  skipButton: { paddingHorizontal: 8, paddingVertical: 6 },
  skipText: { color: '#a0a0b0', fontSize: 14, fontWeight: '700' },
  slide: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
    paddingBottom: 24,
  },
  card: {
    width: '100%',
    maxWidth: 360,
    minHeight: 430,
    backgroundColor: '#16213e',
    borderRadius: 28,
    borderWidth: 1,
    borderColor: '#1e1e3a',
    paddingHorizontal: 26,
    paddingVertical: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconWrap: {
    width: 104,
    height: 104,
    borderRadius: 28,
    backgroundColor: '#11162a',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#1e1e3a',
    marginBottom: 26,
  },
  icon: { fontSize: 52 },
  title: { color: '#ffffff', fontSize: 28, fontWeight: '800', textAlign: 'center' },
  text: { color: '#a0a0b0', fontSize: 16, lineHeight: 24, textAlign: 'center', marginTop: 18 },
  footer: { paddingHorizontal: 24, paddingTop: 16 },
  pagination: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 10, marginBottom: 22 },
  dot: { width: 10, height: 10, borderRadius: 999, backgroundColor: '#1e1e3a' },
  dotActive: { width: 26, backgroundColor: '#e94560' },
  primaryButton: {
    backgroundColor: '#e94560',
    borderRadius: 16,
    paddingVertical: 17,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#f87171',
  },
  primaryButtonDisabled: { opacity: 0.7 },
  primaryButtonText: { color: '#ffffff', fontSize: 16, fontWeight: '800' },
});
