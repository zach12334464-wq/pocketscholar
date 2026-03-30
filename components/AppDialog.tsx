import React from 'react';
import { Modal, Pressable, StyleSheet, Text, TouchableOpacity, View } from 'react-native';

export type AppDialogAction = {
  label: string;
  onPress?: () => void | Promise<void>;
  variant?: 'default' | 'danger' | 'primary';
};

interface AppDialogProps {
  visible: boolean;
  title: string;
  message: string;
  actions: AppDialogAction[];
  onClose: () => void;
}

export function AppDialog({ visible, title, message, actions, onClose }: AppDialogProps) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <Pressable style={styles.backdrop} onPress={onClose} />
        <View style={styles.card}>
          <Text style={styles.title}>{title}</Text>
          <Text style={styles.message}>{message}</Text>
          <View style={styles.actions}>
            {actions.map((action, index) => (
              <TouchableOpacity
                key={`${action.label}-${index}`}
                style={[
                  styles.action,
                  action.variant === 'primary' && styles.actionPrimary,
                  action.variant === 'danger' && styles.actionDanger,
                ]}
                onPress={async () => {
                  onClose();
                  await action.onPress?.();
                }}
              >
                <Text
                  style={[
                    styles.actionText,
                    action.variant === 'primary' && styles.actionTextPrimary,
                    action.variant === 'danger' && styles.actionTextDanger,
                  ]}
                >
                  {action.label}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'center', padding: 22, backgroundColor: 'rgba(0,0,0,0.68)' },
  backdrop: { ...StyleSheet.absoluteFillObject },
  card: { backgroundColor: '#12182f', borderRadius: 22, padding: 22, borderWidth: 1, borderColor: '#1e1e3a' },
  title: { color: '#ffffff', fontSize: 22, fontWeight: '800' },
  message: { color: '#cbd5e1', fontSize: 14, lineHeight: 22, marginTop: 10 },
  actions: { marginTop: 18, gap: 10 },
  action: { backgroundColor: '#16213e', borderRadius: 14, paddingVertical: 14, alignItems: 'center', borderWidth: 1, borderColor: '#1e1e3a' },
  actionPrimary: { backgroundColor: '#e94560', borderColor: '#e94560' },
  actionDanger: { backgroundColor: '#2b1020', borderColor: '#4c1d2f' },
  actionText: { color: '#ffffff', fontSize: 14, fontWeight: '700' },
  actionTextPrimary: { color: '#ffffff' },
  actionTextDanger: { color: '#fda4af' },
});
