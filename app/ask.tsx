import { router } from 'expo-router';
import { useEffect } from 'react';
import { SafeAreaView, StyleSheet, Text, View } from 'react-native';

export default function AskRedirectScreen() {
  useEffect(() => {
    router.replace('/' as never);
  }, []);

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.messageBox}>
        <Text style={styles.messageText}>Redirecting to PocketScholar chat…</Text>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { 
    flex: 1, 
    backgroundColor: '#0d0d1a', 
    justifyContent: 'center', 
    alignItems: 'center' 
  },
  messageBox: { 
    padding: 18, 
    borderRadius: 18, 
    backgroundColor: '#16213e', 
    borderWidth: 1, 
    borderColor: '#1e1e3a' 
  },
  messageText: { 
    color: '#ffffff', 
    fontSize: 15, 
    lineHeight: 22, 
    textAlign: 'center' 
  },
});
