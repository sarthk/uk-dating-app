import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { VerificationApiError } from '../src/api/verification-client';
import { useVerificationClient } from '../src/api/verification-client-context';
import { clearConsent, getConsent } from '../src/auth/consent';
import { getSession, setSession } from '../src/auth/session';

type Step = 'intro' | 'camera' | 'submitted';

const GENERIC_ERROR = 'We could not start your face check just now. Please try again shortly.';

function Button({
  label,
  onPress,
  disabled,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <Pressable
      style={[styles.button, disabled === true && styles.buttonDisabled]}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: disabled === true }}
    >
      <Text style={styles.buttonText}>{label}</Text>
    </Pressable>
  );
}

export default function FaceCheckScreen() {
  const client = useVerificationClient();
  const router = useRouter();
  const [step, setStep] = useState<Step>('intro');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const session = getSession();

  if (session === null || session.outcome !== 'member') {
    return (
      <View style={styles.container}>
        <Text style={styles.title} accessibilityRole="header">
          Let us start again
        </Text>
        <Text style={styles.body}>Please confirm your mobile number first.</Text>
        <Button label="Enter mobile number" onPress={() => router.replace('/phone')} />
      </View>
    );
  }

  // Never start a face check without the member's separate, explicit consent (UK GDPR Article 9).
  if (!getConsent().faceCheck) {
    return (
      <View style={styles.container}>
        <Text style={styles.title} accessibilityRole="header">
          Face check not agreed
        </Text>
        <Text style={styles.body}>
          You have not agreed to a face check, so we have not started one. Until you pass it you
          will not be shown to other members.
        </Text>
        <Button label="Review my choices" onPress={() => router.replace('/consent')} />
      </View>
    );
  }

  const token = session.token;

  async function start() {
    setError(null);
    setBusy(true);
    try {
      await client.startSession(token);
      setStep('camera');
    } catch (caught) {
      if (caught instanceof VerificationApiError && caught.kind === 'session_expired') {
        setSession(null);
      }
      if (caught instanceof VerificationApiError && caught.kind === 'consent_required') {
        // The server has no current consent on record, so the local copy is out of date.
        clearConsent();
        router.replace('/consent');
        return;
      }
      setError(caught instanceof VerificationApiError ? caught.message : GENERIC_ERROR);
    } finally {
      setBusy(false);
    }
  }

  if (step === 'camera') {
    // Stand-in for the vendor's live camera step until a real vendor is chosen by the owner.
    return (
      <View style={styles.container}>
        <Text style={styles.title} accessibilityRole="header">
          Take your selfie video
        </Text>
        <Text style={styles.body}>
          This is a practice version of the camera step. Nothing is recorded. In the real app you
          will follow the on-screen prompts to show that you are a real person.
        </Text>
        <Button label="Finish face check" onPress={() => setStep('submitted')} />
      </View>
    );
  }

  if (step === 'submitted') {
    return (
      <View style={styles.container}>
        <Text style={styles.title} accessibilityRole="header">
          Thank you
        </Text>
        <Text style={styles.body} accessibilityLiveRegion="polite">
          We are checking your result. Once you have passed, other members can see you. If it did
          not work, a person will take a look and we will let you know.
        </Text>
        <Button label="Set up your profile" onPress={() => router.replace('/profile')} />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <Text style={styles.title} accessibilityRole="header">
        Your face check
      </Text>
      <Text style={styles.body}>
        A short selfie video shows that you are a real person and over 18. We keep only the result,
        never the video.
      </Text>
      {error !== null && (
        <Text style={styles.error} accessibilityRole="alert">
          {error}
        </Text>
      )}
      <Button label="Start face check" onPress={() => void start()} disabled={busy} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 24, gap: 16, justifyContent: 'center' },
  title: { fontSize: 26, fontWeight: '600' },
  body: { fontSize: 17 },
  error: { fontSize: 17, color: '#b00020' },
  button: {
    backgroundColor: '#1f4fd8',
    borderRadius: 8,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonDisabled: { opacity: 0.5 },
  buttonText: { color: '#ffffff', fontSize: 17, fontWeight: '600' },
});
