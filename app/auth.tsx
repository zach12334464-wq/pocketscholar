import { Ionicons } from '@expo/vector-icons';
import * as Linking from 'expo-linking';
import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { supabase, supabaseConfig } from '../lib/supabase';
import { useAppDialog } from '../lib/useAppDialog';

type Mode = 'login' | 'signup';

WebBrowser.maybeCompleteAuthSession();

function getAuthErrorMessage(error: unknown) {
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : 'Please try again.';

  if (!supabaseConfig.isUrlValid || !supabaseConfig.hasAnonKey) {
    return 'Supabase is not configured correctly. Check the app Supabase URL and anon key.';
  }

  if (/email not confirmed/i.test(message)) {
    return 'Your email still needs confirmation in Supabase before you can log in.';
  }

  return message;
}

function logAuthError(context: string, error: unknown, extra?: Record<string, unknown>) {
  const details =
    error && typeof error === 'object'
      ? {
          name: 'name' in error ? error.name : undefined,
          message: 'message' in error ? error.message : undefined,
          status: 'status' in error ? error.status : undefined,
          code: 'code' in error ? error.code : undefined,
        }
      : { message: String(error) };

  if (__DEV__) {
    console.error(`[auth] ${context}`, {
      ...details,
      ...extra,
      supabaseConfigured: supabaseConfig.hasAnonKey && supabaseConfig.isUrlValid,
    });
  } else {
    console.error(`[auth] ${context}`, details);
  }
}

export default function AuthScreen() {
  const [mode, setMode] = useState<Mode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [resetLoading, setResetLoading] = useState(false);
  const handledOAuthUrlRef = useRef('');
  const { showDialog, dialogNode } = useAppDialog();

const finishAfterAuth = useCallback(async () => {
    const { getPostAuthRoute } = await import('../lib/startupRouting');
    const nextRoute = await getPostAuthRoute();
    router.replace(nextRoute as never);
  }, []);

  const completeGoogleOAuth = useCallback(async (url: string) => {
    if (!url || handledOAuthUrlRef.current === url) {
      return;
    }

    handledOAuthUrlRef.current = url;
    setGoogleLoading(true);

    try {
      const parsedUrl = new URL(url);
      const hashParams = new URLSearchParams(parsedUrl.hash.replace(/^#/, ''));
      const code = parsedUrl.searchParams.get('code') || hashParams.get('code');
      const errorMessage =
        parsedUrl.searchParams.get('error_description') ||
        parsedUrl.searchParams.get('error') ||
        hashParams.get('error_description') ||
        hashParams.get('error');

      if (errorMessage) {
        throw new Error(errorMessage);
      }

      if (!code) {
        return;
      }

      const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);
      if (exchangeError) {
        throw exchangeError;
      }
    } catch (err: any) {
      handledOAuthUrlRef.current = '';
      logAuthError('Google OAuth callback failed', err, { url });
      showDialog({ title: 'Google sign-in failed', message: getAuthErrorMessage(err) });
    } finally {
      setGoogleLoading(false);
    }
  }, [showDialog]);

  useEffect(() => {
    const handleInitialOAuthRedirect = async () => {
      const initialUrl = (await Linking.getInitialURL()) || (Platform.OS === 'web' ? globalThis.location?.href ?? null : null);
      if (initialUrl) {
        await completeGoogleOAuth(initialUrl);
      }
    };

    handleInitialOAuthRedirect().catch((error) => {
      logAuthError('Initial OAuth redirect handling failed', error);
    });

    const subscription = Linking.addEventListener('url', ({ url }) => {
      completeGoogleOAuth(url).catch((error) => {
        logAuthError('OAuth deep link listener failed', error, { url });
      });
    });

    return () => {
      subscription.remove();
    };
  }, [completeGoogleOAuth]);

  useEffect(() => {
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_IN' && session) {
        finishAfterAuth().catch((error) => {
          logAuthError('Post sign-in navigation failed', error, { event });
        });
      }
    });

    return () => {
      subscription.unsubscribe();
    };
  }, [finishAfterAuth]);

  const handleAuth = async () => {
    const normalizedEmail = email.trim().toLowerCase();
    const trimmedPassword = password.trim();

    if (!normalizedEmail || !trimmedPassword) {
      showDialog({ title: 'Missing details', message: 'Please enter your email and password.' });
      return;
    }

    if (!supabaseConfig.isUrlValid || !supabaseConfig.hasAnonKey) {
      const configError = new Error('Supabase URL or anon key is invalid.');
      logAuthError('Supabase config check failed before email auth', configError);
      showDialog({ title: 'Auth is not configured', message: getAuthErrorMessage(configError) });
      return;
    }

    setLoading(true);
    try {
      if (mode === 'signup') {
        const { data, error: signUpError } = await supabase.auth.signUp({
          email: normalizedEmail,
          password: trimmedPassword,
        });
        if (signUpError) {
          logAuthError('Email sign-up failed', signUpError, { email: normalizedEmail });
          throw signUpError;
        }
        if (data.session) {
          await finishAfterAuth();
          return;
        }
        console.info('[auth] Email sign-up created a user without a session. Email confirmation is likely required.', {
          email: normalizedEmail,
        });
        showDialog({
          title: 'Check your email',
          message: 'We sent you a confirmation link. If login stays blocked, disable email confirmation in Supabase or confirm the account first.',
        });
      } else {
        const { error: signInError } = await supabase.auth.signInWithPassword({ email: normalizedEmail, password: trimmedPassword });
        if (signInError) {
          logAuthError('Email login failed', signInError, { email: normalizedEmail });
          throw signInError;
        }
        await finishAfterAuth();
      }
    } catch (err: any) {
      logAuthError(mode === 'signup' ? 'Create account catch block' : 'Login catch block', err, { email: normalizedEmail });
      showDialog({ title: mode === 'signup' ? 'Create account failed' : 'Login failed', message: getAuthErrorMessage(err) });
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setGoogleLoading(true);
    try {
      const redirectTo = `noteai://auth`;
      const { data, error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo,
          skipBrowserRedirect: Platform.OS !== 'web',
        },
      });

      if (error) {
        throw error;
      }

      if (Platform.OS === 'web') {
        return;
      }

      if (!data?.url) {
        throw new Error('Google sign-in could not be started.');
      }

      const result = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
      if (result.type === 'cancel') {
        return;
      }
      if (result.type !== 'success' || !result.url) {
        throw new Error('Google sign-in did not finish.');
      }

      await completeGoogleOAuth(result.url);
    } catch (err: any) {
      logAuthError('Google sign-in failed', err);
      showDialog({ title: 'Google sign-in failed', message: getAuthErrorMessage(err) });
    } finally {
      setGoogleLoading(false);
    }
  };

  const handleForgotPassword = async () => {
    const normalizedEmail = email.trim().toLowerCase();

    if (!normalizedEmail) {
      showDialog({ title: 'Email required', message: 'Enter your email first so we know where to send the reset link.' });
      return;
    }

    setResetLoading(true);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(normalizedEmail);
      if (error) {
        throw error;
      }

      showDialog({
        title: 'Reset email sent',
        message: 'If that email is registered, a password reset message is on the way.',
      });
    } catch (err: any) {
      logAuthError('Forgot password failed', err, { email: normalizedEmail });
      showDialog({ title: 'Reset failed', message: getAuthErrorMessage(err) });
    } finally {
      setResetLoading(false);
    }
  };

  return (
    <KeyboardAvoidingView style={styles.container} behavior="padding">
      <ScrollView contentContainerStyle={styles.inner}>
        <View style={styles.logoWrap}>
          <Image source={require('../assets/logo.png')} style={styles.logoImage} resizeMode="cover" />
          <Text style={styles.appName}>PocketScholar</Text>
          <Text style={styles.appSub}>Your offline study companion</Text>
        </View>

        <View style={styles.tabs}>
          <TouchableOpacity style={[styles.tab, mode === 'login' && styles.tabActive]} onPress={() => setMode('login')}>
            <Text style={[styles.tabText, mode === 'login' && styles.tabTextActive]}>Login</Text>
          </TouchableOpacity>
          <TouchableOpacity style={[styles.tab, mode === 'signup' && styles.tabActive]} onPress={() => setMode('signup')}>
            <Text style={[styles.tabText, mode === 'signup' && styles.tabTextActive]}>Sign Up</Text>
          </TouchableOpacity>
        </View>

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
        <View style={styles.passwordWrap}>
          <TextInput
            style={[styles.input, styles.passwordInput]}
            value={password}
            onChangeText={setPassword}
            placeholder="Enter password"
            placeholderTextColor="#a0a0b0"
            secureTextEntry={!passwordVisible}
          />
          <Pressable
            style={styles.eyeButton}
            onPress={() => setPasswordVisible((current) => !current)}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel={passwordVisible ? 'Hide password' : 'Show password'}
          >
            <Ionicons name={passwordVisible ? 'eye-off-outline' : 'eye-outline'} size={20} color="#cdd2e1" />
          </Pressable>
        </View>

        <TouchableOpacity style={styles.btn} onPress={handleAuth} disabled={loading || googleLoading}>
          {loading ? <ActivityIndicator color="#fff" /> : <Text style={styles.btnText}>{mode === 'login' ? 'Login' : 'Create Account'}</Text>}
        </TouchableOpacity>

        {mode === 'login' ? (
          <TouchableOpacity style={styles.forgotBtn} onPress={handleForgotPassword} disabled={loading || googleLoading || resetLoading}>
            <Text style={styles.forgotBtnText}>{resetLoading ? 'Sending reset...' : 'Forgot Password?'}</Text>
          </TouchableOpacity>
        ) : null}

        <TouchableOpacity style={styles.googleBtn} onPress={handleGoogleSignIn} disabled={loading || googleLoading}>
          {googleLoading ? (
            <ActivityIndicator color="#202124" />
          ) : (
            <>
              <View style={styles.googleIconWrap}>
                <Text style={styles.googleIconText}>G</Text>
              </View>
              <Text style={styles.googleBtnText}>Continue with Google</Text>
            </>
          )}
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
  container: { flex: 1, backgroundColor: '#0d0d1a' },
  inner: { padding: 28, paddingTop: 60 },
  logoWrap: { alignItems: 'center', marginBottom: 40 },
  logoImage: { width: 80, height: 80, borderRadius: 20, marginBottom: 14 },
  appName: { color: '#ffffff', fontSize: 26, fontWeight: '800', letterSpacing: 1 },
  appSub: { color: '#6b7280', fontSize: 14, marginTop: 6 },
  tabs: { flexDirection: 'row', backgroundColor: '#11162a', borderRadius: 12, marginBottom: 28, padding: 4 },
  tab: { flex: 1, paddingVertical: 12, alignItems: 'center', borderRadius: 10 },
  tabActive: { backgroundColor: '#e94560' },
  tabText: { color: '#6b7280', fontWeight: '700' },
  tabTextActive: { color: '#ffffff' },
  label: { color: '#6b7280', fontSize: 12, fontWeight: '700', letterSpacing: 1, textTransform: 'uppercase', marginBottom: 8 },
  input: {
    backgroundColor: '#11162a',
    color: '#ffffff',
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 14,
    fontSize: 15,
    borderWidth: 1,
    borderColor: '#1e1e3a',
    marginBottom: 20,
  },
  passwordWrap: { position: 'relative', justifyContent: 'center' },
  passwordInput: { paddingRight: 52 },
  eyeButton: {
    position: 'absolute',
    right: 14,
    top: 0,
    bottom: 20,
    justifyContent: 'center',
    alignItems: 'center',
  },
  btn: {
    backgroundColor: '#e94560',
    borderRadius: 12,
    paddingVertical: 16,
    alignItems: 'center',
    marginTop: 4,
    marginBottom: 20,
  },
  btnText: { color: '#ffffff', fontSize: 16, fontWeight: '800' },
  forgotBtn: { alignSelf: 'center', marginTop: -8, marginBottom: 20, paddingVertical: 4, paddingHorizontal: 8 },
  forgotBtnText: { color: '#94a3b8', fontSize: 13, fontWeight: '700' },
  googleBtn: {
    backgroundColor: '#ffffff',
    borderRadius: 12,
    minHeight: 56,
    paddingHorizontal: 16,
    marginBottom: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  googleIconWrap: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#f1f3f4',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  googleIconText: { color: '#202124', fontSize: 16, fontWeight: '800' },
  googleBtnText: { color: '#202124', fontSize: 16, fontWeight: '700' },
  switchRow: { alignItems: 'center' },
  switchText: { color: '#6b7280', textAlign: 'center', fontSize: 14 },
  switchLink: { color: '#e94560', fontWeight: '700' },
});
