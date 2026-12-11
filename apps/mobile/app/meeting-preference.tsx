import { useRouter } from 'expo-router';
import {
  MEETING_CATEGORIES,
  meetingPreferenceBodySchema,
  type MeetingCategory,
} from '@uk-dating-app/shared';
import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { MeetingPreferenceApiError } from '../src/api/meeting-preference-client';
import { useMeetingPreferenceClient } from '../src/api/meeting-preference-client-context';
import { getSession, setSession } from '../src/auth/session';

const LABELS: Record<MeetingCategory, string> = {
  man: 'A man',
  woman: 'A woman',
  'non-binary': 'Non-binary',
};

const LOAD_FAILED = 'We could not load your answers just now. Please try again shortly.';
const SAVE_FAILED = 'We could not save your answers just now. Please try again shortly.';

export default function MeetingPreferenceScreen() {
  const router = useRouter();
  const client = useMeetingPreferenceClient();
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [category, setCategory] = useState<MeetingCategory | null>(null);
  const [wantToMeet, setWantToMeet] = useState<MeetingCategory[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [needsConsent, setNeedsConsent] = useState(false);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  // Held in a ref so a new router object on re-render never reloads (and resets) the choices.
  const routerRef = useRef(router);
  useEffect(() => {
    routerRef.current = router;
  });

  useEffect(() => {
    const session = getSession();
    if (session === null || session.outcome !== 'member') {
      routerRef.current.replace('/phone');
      return;
    }
    let ignore = false;
    client.load(session.token).then(
      (preference) => {
        if (ignore) return;
        if (preference !== null) {
          setCategory(preference.category);
          setWantToMeet(preference.wantToMeet);
        }
        setLoaded(true);
      },
      (caught: unknown) => {
        if (ignore) return;
        if (caught instanceof MeetingPreferenceApiError && caught.kind === 'session_expired') {
          setSession(null);
        }
        setLoadError(caught instanceof MeetingPreferenceApiError ? caught.message : LOAD_FAILED);
      },
    );
    return () => {
      ignore = true;
    };
  }, [client, attempt]);

  async function save() {
    const session = getSession();
    if (session === null || session.outcome !== 'member') {
      router.replace('/phone');
      return;
    }
    setSaved(false);
    setNeedsConsent(false);
    if (category === null) {
      setError('Choose which group you belong to.');
      return;
    }
    // The same rules the API applies, so the member sees the reason before anything is sent.
    const checked = meetingPreferenceBodySchema.safeParse({ category, wantToMeet });
    if (!checked.success) {
      setError(checked.error.issues[0]?.message ?? 'Check what you have chosen.');
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const preference = await client.save(session.token, checked.data);
      setCategory(preference.category);
      setWantToMeet(preference.wantToMeet);
      setSaved(true);
    } catch (caught) {
      if (caught instanceof MeetingPreferenceApiError) {
        if (caught.kind === 'session_expired') setSession(null);
        setNeedsConsent(caught.kind === 'consent_needed');
      }
      setError(caught instanceof MeetingPreferenceApiError ? caught.message : SAVE_FAILED);
    } finally {
      setBusy(false);
    }
  }

  if (!loaded) {
    return (
      <ScrollView contentContainerStyle={styles.container}>
        <Text style={styles.title} accessibilityRole="header">
          Who you want to meet
        </Text>
        {loadError === null ? (
          <Text style={styles.body} accessibilityLiveRegion="polite">
            Loading your answers…
          </Text>
        ) : (
          <>
            <Text style={styles.error} accessibilityRole="alert">
              {loadError}
            </Text>
            <Pressable
              style={styles.button}
              onPress={() => {
                setLoadError(null);
                setAttempt((count) => count + 1);
              }}
              accessibilityRole="button"
              accessibilityLabel="Try again"
            >
              <Text style={styles.buttonText}>Try again</Text>
            </Pressable>
          </>
        )}
      </ScrollView>
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text style={styles.title} accessibilityRole="header">
        Who you want to meet
      </Text>
      <Text style={styles.body}>
        We only use these answers to match you. Other members never see them, and you can change
        them whenever you like.
      </Text>
      <View style={styles.field} accessibilityRole="radiogroup" accessibilityLabel="I am">
        <Text style={styles.label}>I am</Text>
        {MEETING_CATEGORIES.map((option) => {
          const on = category === option;
          return (
            <Pressable
              key={option}
              style={[styles.option, on && styles.optionSelected]}
              onPress={() => setCategory(option)}
              accessibilityRole="radio"
              accessibilityLabel={`I am ${LABELS[option].toLowerCase()}`}
              accessibilityState={{ checked: on }}
            >
              <Text style={[styles.optionText, on && styles.optionTextSelected]}>
                {LABELS[option]}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <View style={styles.field}>
        <Text style={styles.label}>I would like to meet</Text>
        <Text style={styles.body}>Choose at least one.</Text>
        {MEETING_CATEGORIES.map((option) => {
          const on = wantToMeet.includes(option);
          return (
            <Pressable
              key={option}
              style={[styles.option, on && styles.optionSelected]}
              onPress={() =>
                setWantToMeet((current) =>
                  current.includes(option)
                    ? current.filter((item) => item !== option)
                    : [...current, option],
                )
              }
              accessibilityRole="checkbox"
              accessibilityLabel={`Meet ${LABELS[option].toLowerCase()}`}
              accessibilityState={{ checked: on }}
            >
              <Text style={[styles.optionText, on && styles.optionTextSelected]}>
                {LABELS[option]}
              </Text>
            </Pressable>
          );
        })}
      </View>
      {error !== null && (
        <Text style={styles.error} accessibilityRole="alert">
          {error}
        </Text>
      )}
      {needsConsent && (
        <Pressable
          style={styles.button}
          onPress={() => router.push('/consent')}
          accessibilityRole="button"
          accessibilityLabel="Review what you have agreed to"
        >
          <Text style={styles.buttonText}>Review what you have agreed to</Text>
        </Pressable>
      )}
      {saved && (
        <Text style={styles.body} accessibilityLiveRegion="polite">
          Your answers are saved.
        </Text>
      )}
      <Pressable
        style={[styles.button, busy && styles.buttonDisabled]}
        onPress={() => void save()}
        disabled={busy}
        accessibilityRole="button"
        accessibilityLabel="Save"
        accessibilityState={{ disabled: busy }}
      >
        <Text style={styles.buttonText}>Save</Text>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 24, gap: 16, paddingTop: 48 },
  title: { fontSize: 26, fontWeight: '600' },
  body: { fontSize: 17 },
  field: { gap: 8 },
  label: { fontSize: 19, fontWeight: '600' },
  option: {
    borderWidth: 1,
    borderColor: '#767676',
    borderRadius: 8,
    minHeight: 48,
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  optionSelected: { backgroundColor: '#1f4fd8', borderColor: '#1f4fd8' },
  optionText: { fontSize: 17 },
  optionTextSelected: { color: '#ffffff', fontWeight: '600' },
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
