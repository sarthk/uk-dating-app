import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { AuthApiError } from '../../src/api/auth-client';
import { useAuthClient } from '../../src/api/auth-client-context';
import { setPendingPhone } from '../../src/auth/pending-sign-in';

export default function PhoneScreen() {
  const client = useAuthClient();
  const router = useRouter();
  const [phone, setPhone] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  async function sendCode() {
    setError(null);
    setSending(true);
    try {
      await client.requestCode(phone);
      setPendingPhone(phone);
      router.push('/code');
    } catch (caught) {
      setError(
        caught instanceof AuthApiError
          ? caught.message
          : 'Something went wrong. Please try again shortly.',
      );
    } finally {
      setSending(false);
    }
  }

  return (
    <View style={styles.container}>
      <Text style={styles.title} accessibilityRole="header">
        What is your mobile number?
      </Text>
      <Text style={styles.body}>We will text you a 6-digit code to confirm it is you.</Text>
      <TextInput
        style={styles.input}
        value={phone}
        onChangeText={setPhone}
        keyboardType="phone-pad"
        textContentType="telephoneNumber"
        autoComplete="tel"
        placeholder="07700 900123"
        accessibilityLabel="Mobile number"
        accessibilityHint="Enter your UK mobile number"
        editable={!sending}
      />
      {error !== null && (
        <Text style={styles.error} accessibilityRole="alert" accessibilityLiveRegion="polite">
          {error}
        </Text>
      )}
      <Pressable
        style={[styles.button, sending && styles.buttonDisabled]}
        onPress={() => void sendCode()}
        disabled={sending}
        accessibilityRole="button"
        accessibilityLabel="Send code"
        accessibilityState={{ disabled: sending, busy: sending }}
      >
        <Text style={styles.buttonText}>{sending ? 'Sending…' : 'Send code'}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, justifyContent: 'center', padding: 24, gap: 16 },
  title: { fontSize: 26, fontWeight: '600' },
  body: { fontSize: 17 },
  input: { borderWidth: 1, borderRadius: 8, padding: 14, fontSize: 18, minHeight: 48 },
  error: { fontSize: 16, color: '#b00020' },
  button: {
    backgroundColor: '#1f4fd8',
    borderRadius: 8,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonDisabled: { opacity: 0.6 },
  buttonText: { color: '#ffffff', fontSize: 17, fontWeight: '600' },
});
