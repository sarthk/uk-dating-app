import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { AuthApiError } from '../../src/api/auth-client';
import { useAuthClient } from '../../src/api/auth-client-context';
import { getPendingPhone, setPendingPhone } from '../../src/auth/pending-sign-in';
import { setSession } from '../../src/auth/session';

const GENERIC_ERROR = 'Something went wrong. Please try again shortly.';

export default function CodeScreen() {
  const client = useAuthClient();
  const router = useRouter();
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const phone = getPendingPhone();

  if (phone === null) {
    // The number only lives in memory, so a restart sends the member back to enter it again.
    return (
      <View style={styles.container}>
        <Text style={styles.title} accessibilityRole="header">
          Let us start again
        </Text>
        <Text style={styles.body}>We need your mobile number before we can check a code.</Text>
        <Pressable
          style={styles.button}
          onPress={() => router.replace('/phone')}
          accessibilityRole="button"
          accessibilityLabel="Enter mobile number"
        >
          <Text style={styles.buttonText}>Enter mobile number</Text>
        </Pressable>
      </View>
    );
  }

  async function verify() {
    if (phone === null) return;
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const result = await client.verifyCode(phone, code);
      setSession({ outcome: result.outcome, token: result.token });
      setPendingPhone(null);
      // There is no home screen yet, so returning members resume at the consent and face check step.
      router.replace(result.outcome === 'signup' ? '/date-of-birth' : '/consent');
    } catch (caught) {
      setError(caught instanceof AuthApiError ? caught.message : GENERIC_ERROR);
    } finally {
      setBusy(false);
    }
  }

  async function resend() {
    if (phone === null) return;
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      await client.requestCode(phone);
      setCode('');
      setNotice('We have sent you a new code.');
    } catch (caught) {
      setError(caught instanceof AuthApiError ? caught.message : GENERIC_ERROR);
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={styles.container}>
      <Text style={styles.title} accessibilityRole="header">
        Enter your code
      </Text>
      <Text style={styles.body}>Type the 6-digit code from the text message we sent you.</Text>
      <TextInput
        style={styles.input}
        value={code}
        onChangeText={setCode}
        keyboardType="number-pad"
        textContentType="oneTimeCode"
        autoComplete="sms-otp"
        maxLength={6}
        placeholder="123456"
        accessibilityLabel="6-digit code"
        accessibilityHint="Enter the code from your text message"
        editable={!busy}
      />
      {error !== null && (
        <Text style={styles.error} accessibilityRole="alert" accessibilityLiveRegion="polite">
          {error}
        </Text>
      )}
      {notice !== null && (
        <Text style={styles.body} accessibilityLiveRegion="polite">
          {notice}
        </Text>
      )}
      <Pressable
        style={[styles.button, busy && styles.buttonDisabled]}
        onPress={() => void verify()}
        disabled={busy}
        accessibilityRole="button"
        accessibilityLabel="Check code"
        accessibilityState={{ disabled: busy, busy }}
      >
        <Text style={styles.buttonText}>{busy ? 'Please wait…' : 'Check code'}</Text>
      </Pressable>
      <Pressable
        style={styles.linkButton}
        onPress={() => void resend()}
        disabled={busy}
        accessibilityRole="button"
        accessibilityLabel="Send a new code"
        accessibilityState={{ disabled: busy }}
      >
        <Text style={styles.linkText}>Send a new code</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, justifyContent: 'center', padding: 24, gap: 16 },
  title: { fontSize: 26, fontWeight: '600' },
  body: { fontSize: 17 },
  input: {
    borderWidth: 1,
    borderRadius: 8,
    padding: 14,
    fontSize: 22,
    minHeight: 48,
    letterSpacing: 4,
  },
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
  linkButton: { minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  linkText: { color: '#1f4fd8', fontSize: 17, fontWeight: '600' },
});
