import React, { useState } from 'react';
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { router } from 'expo-router';
import { getOnboardingComplete } from '../lib/onboarding';
import { supabase } from '../lib/supabase';
import { useAppDialog } from '../lib/useAppDialog';

type Mode = 'login' | 'signup';

export default function AuthScreen() {
  const [mode, setMode]       = useState<Mode>('login');
  const [email, setEmail]     = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const { showDialog, dialogNode } = useAppDialog();

  const handleAuth = async () => {
    if (!email.trim() || !password.trim()) {
      showDialog({ title: 'Missing details', message: 'Please enter your email and password.' });
      return;
    }
    setLoading(true);
    try {
      if (mode === 'signup') {
const { error: signUpError } = await supabase.auth.signUp({ email, password });
if (signUpError) throw signUpError;
        showDialog({ title: 'Check your email', message: 'We sent you a confirmation link.' });
      } else {
const { error: signInError } = await supabase.auth.signInWithPassword({ email, password });
if (signInError) throw signInError;
        const onboardingComplete = await getOnboardingComplete();
        router.replace((onboardingComplete ? '/' : '/onboarding') as never);
      }
    } catch (err: any) {
      showDialog({ title: 'Sign in failed', message: err.message });
    }
    setLoading(false);
  };

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <ScrollView contentContainerStyle={styles.inner}>
        {/* Logo */}
        <View style={styles.logoWrap}>
          <Image source={require('../assets/logo.png')} style={{ width: 80, height: 80, borderRadius: 20, marginBottom: 14 }} resizeMode="cover" />
          <Text style={styles.appName}>PocketScholar</Text>
          <Text style={styles.appSub}>Your offline study companion</Text>
        </View>

        {/* Tabs */}
        <View style={styles.tabs}>
          <TouchableOpacity
        style={[styles.tab, mode === 'login' && styles.tabActive]}
            onPress={() => setMode('login')}
          >
            <Text style={[styles.tabText, mode === 'login' && styles.tabTextActive]}>Login</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.tab, mode === 'signup' && styles.tabActive]}
            onPress={() => setMode('signup')}
          >
            <Text style={[styles.tabText, mode === 'signup' && styles.tabTextActive]}>Sign Up</Text>
          </TouchableOpacity>
        </View>

        {/* Form */}
        <Text style={styles.label}>Email</Text>
        <TextInput
          style={styles.input}
          value={email}
          onChangeText={setEmail}
          placeholder="you@email.com"
          placeholderTextColor="#a0a0b0"
          autoCapitalize="none"
          keyboardType="email-address"
        />

        <Text style={styles.label}>Password</Text>
        <TextInput
          style={styles.input}
          value={password}
          onChangeText={setPassword}
          placeholder="••••••••"
          placeholderTextColor="#a0a0b0"
          secureTextEntry
        />

        <TouchableOpacity style={styles.btn} onPress={handleAuth} disabled={loading}>
          {loading
            ? <ActivityIndicator color="#fff" />
            : <Text style={styles.btnText}>{mode === 'login' ? 'Login' : 'Create Account'}</Text>
          }
        </TouchableOpacity>

        <View style={styles.switchRow}>
          <Text style={styles.switchText}>{mode === 'login' ? "Don't have an account?" : 'Already have an account?'}</Text>
          <Pressable onPress={() => setMode(mode === 'login' ? 'signup' : 'login')} hitSlop={10}>
            <Text style={styles.switchLink}>{mode === 'login' ? 'Sign Up' : 'Login'}</Text>
          </Pressable>
        </View>
      </ScrollView>
      {dialogNode}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container:    { flex: 1, backgroundColor: '#0d0d1a' },
  inner:        { padding: 28, paddingTop: 60 },
  logoWrap:     { alignItems: 'center', marginBottom: 40 },
  logo:         { width: 72, height: 72, backgroundColor: '#e94560', borderRadius: 20, justifyContent: 'center', alignItems: 'center', marginBottom: 14 },
  logoText:     { color: '#fff', fontSize: 28, fontWeight: '800' },
  appName:      { color: '#ffffff', fontSize: 26, fontWeight: '800', letterSpacing: 1 },
  appSub:       { color: '#a0a0b0', fontSize: 14, marginTop: 6 },
  tabs:         { flexDirection: 'row', backgroundColor: '#16213e', borderRadius: 12, marginBottom: 28, padding: 4 },
  tab:          { flex: 1, paddingVertical: 12, alignItems: 'center', borderRadius: 10 },
  tabActive:    { backgroundColor: '#e94560' },
  tabText:      { color: '#a0a0b0', fontWeight: '700' },
  tabTextActive:{ color: '#ffffff' },
  label:        { color: '#a0a0b0', fontSize: 12, fontWeight: '700', letterSpacing: 1, textTransform: 'uppercase', marginBottom: 8 },
  input:        { backgroundColor: '#16213e', color: '#ffffff', borderRadius: 12, paddingHorizontal: 16, paddingVertical: 14, fontSize: 15, borderWidth: 1, borderColor: '#1e1e3a', marginBottom: 20 },
  btn:          { backgroundColor: '#e94560', borderRadius: 12, paddingVertical: 16, alignItems: 'center', marginTop: 4, marginBottom: 20 },
  btnText:      { color: '#ffffff', fontSize: 16, fontWeight: '800' },
  switchRow:    { alignItems: 'center' },
  switchText:   { color: '#a0a0b0', textAlign: 'center', fontSize: 14 },
  switchLink:   { color: '#e94560', fontWeight: '700' },
});
