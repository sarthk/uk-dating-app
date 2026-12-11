import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { AuthApiError } from '../../src/api/auth-client';
import { useAuthClient } from '../../src/api/auth-client-context';
import { parseUkDateOfBirth } from '../../src/auth/date-of-birth';
import { getSession, setSession } from '../../src/auth/session';

const FORMAT_ERROR = 'Enter your date of birth as DD/MM/YYYY, for example 31/01/1990.';

export default function DateOfBirthScreen() {
  const client = useAuthClient();
  const router = useRouter();
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const session = getSession();

  if (session === null || session.outcome !== 'signup') {
    return (
      <View style={styles.container}>
        <Text style={styles.title} accessibilityRole="header">
          Let us start again
        </Text>
        <Text
          style={error === null ? styles.body : styles.error}
          accessibilityRole={error === null ? undefined : 'alert'}
        >
          {error ?? 'Please confirm your mobile number first.'}
        </Text>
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

  async function submit() {
    if (session === null) return;
    const dateOfBirth = parseUkDateOfBirth(value);
    if (dateOfBirth === null) {
      setError(FORMAT_ERROR);
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const result = await client.signUp(session.token, dateOfBirth);
      setSession({ outcome: 'member', token: result.token });
      router.replace('/consent');
    } catch (caught) {
      if (caught instanceof AuthApiError && caught.kind === 'session_expired') {
        setSession(null);
      }
      setError(
        caught instanceof AuthApiError
          ? caught.message
          : 'Something went wrong. Please try again shortly.',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={styles.container}>
      <Text style={styles.title} accessibilityRole="header">
        When were you born?
      </Text>
      <Text style={styles.body}>
        You must be 18 or over to use this app. We use your date of birth only to check your age.
      </Text>
      <TextInput
        style={styles.input}
        value={value}
        onChangeText={setValue}
        keyboardType="numbers-and-punctuation"
        placeholder="DD/MM/YYYY"
        maxLength={10}
        accessibilityLabel="Date of birth"
        accessibilityHint="Enter day, month and year, for example 31/01/1990"
        editable={!busy}
      />
      {error !== null && (
        <Text style={styles.error} accessibilityRole="alert" accessibilityLiveRegion="polite">
          {error}
        </Text>
      )}
      <Pressable
        style={[styles.button, busy && styles.buttonDisabled]}
        onPress={() => void submit()}
        disabled={busy}
        accessibilityRole="button"
        accessibilityLabel="Continue"
        accessibilityState={{ disabled: busy, busy }}
      >
        <Text style={styles.buttonText}>{busy ? 'Please wait…' : 'Continue'}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, justifyContent: 'center', padding: 24, gap: 16 },
  title: { fontSize: 26, fontWeight: '600' },
  body: { fontSize: 17 },
  input: { borderWidth: 1, borderRadius: 8, padding: 14, fontSize: 20, minHeight: 48 },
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
