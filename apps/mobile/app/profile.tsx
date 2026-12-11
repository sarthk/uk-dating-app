import { useRouter } from 'expo-router';
import {
  BIO_MAX_LENGTH,
  DISPLAY_NAME_MAX_LENGTH,
  RELATIONSHIP_GOALS,
  updateProfileBodySchema,
  type RelationshipGoal,
} from '@uk-dating-app/shared';
import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { ProfileApiError } from '../src/api/profile-client';
import { useProfileClient } from '../src/api/profile-client-context';
import { getSession, setSession } from '../src/auth/session';

const GOAL_LABELS: Record<RelationshipGoal, string> = {
  'long-term': 'A long-term relationship',
  'short-term': 'Something short-term',
  'friendship-first': 'Friendship first',
  'not-sure': 'Not sure yet',
};

export default function ProfileScreen() {
  const router = useRouter();
  const client = useProfileClient();
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [displayName, setDisplayName] = useState('');
  const [bio, setBio] = useState('');
  const [goal, setGoal] = useState<RelationshipGoal | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  // Held in a ref so a new router object on re-render never reloads (and resets) the fields.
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
      (me) => {
        if (ignore) return;
        setDisplayName(me.profile?.displayName ?? '');
        setBio(me.profile?.bio ?? '');
        setGoal(me.profile?.goal ?? null);
        setLoaded(true);
      },
      (caught: unknown) => {
        if (ignore) return;
        if (caught instanceof ProfileApiError && caught.kind === 'session_expired') {
          setSession(null);
        }
        setLoadError(
          caught instanceof ProfileApiError
            ? caught.message
            : 'We could not load your profile just now. Please try again shortly.',
        );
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
    // The same rules the API applies, so the member sees the reason before anything is sent.
    const checked = updateProfileBodySchema.safeParse({
      displayName,
      bio,
      ...(goal === null ? {} : { goal }),
    });
    if (!checked.success) {
      setError(checked.error.issues[0]?.message ?? 'Check what you have entered.');
      return;
    }
    if (goal === null) {
      setError('Choose what you are looking for.');
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const me = await client.save(session.token, checked.data);
      setDisplayName(me.profile?.displayName ?? displayName);
      setBio(me.profile?.bio ?? '');
      setSaved(true);
    } catch (caught) {
      if (caught instanceof ProfileApiError && caught.kind === 'session_expired') {
        setSession(null);
      }
      setError(
        caught instanceof ProfileApiError
          ? caught.message
          : 'We could not save your profile just now. Please try again shortly.',
      );
    } finally {
      setBusy(false);
    }
  }

  if (!loaded) {
    return (
      <ScrollView contentContainerStyle={styles.container}>
        <Text style={styles.title} accessibilityRole="header">
          Your profile
        </Text>
        {loadError === null ? (
          <Text style={styles.body} accessibilityLiveRegion="polite">
            Loading your profile…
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
    <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
      <Text style={styles.title} accessibilityRole="header">
        Your profile
      </Text>
      <View style={styles.field}>
        <Text style={styles.label}>Your name</Text>
        <TextInput
          style={styles.input}
          value={displayName}
          onChangeText={setDisplayName}
          maxLength={DISPLAY_NAME_MAX_LENGTH}
          autoComplete="given-name"
          accessibilityLabel="Your name"
          accessibilityHint="The name other members will see"
        />
      </View>
      <View style={styles.field}>
        <Text style={styles.label}>About you</Text>
        <TextInput
          style={[styles.input, styles.bio]}
          value={bio}
          onChangeText={setBio}
          maxLength={BIO_MAX_LENGTH}
          multiline
          accessibilityLabel="About you"
          accessibilityHint={`Optional. Up to ${BIO_MAX_LENGTH} characters`}
        />
      </View>
      <View style={styles.field} accessibilityRole="radiogroup">
        <Text style={styles.label}>What are you looking for?</Text>
        {RELATIONSHIP_GOALS.map((option) => (
          <Pressable
            key={option}
            style={[styles.option, goal === option && styles.optionSelected]}
            onPress={() => setGoal(option)}
            accessibilityRole="radio"
            accessibilityLabel={GOAL_LABELS[option]}
            accessibilityState={{ checked: goal === option }}
          >
            <Text style={[styles.optionText, goal === option && styles.optionTextSelected]}>
              {GOAL_LABELS[option]}
            </Text>
          </Pressable>
        ))}
      </View>
      {error !== null && (
        <Text style={styles.error} accessibilityRole="alert">
          {error}
        </Text>
      )}
      {saved && (
        <Text style={styles.body} accessibilityLiveRegion="polite">
          Your profile is saved.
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
  input: {
    borderWidth: 1,
    borderColor: '#767676',
    borderRadius: 8,
    minHeight: 48,
    paddingHorizontal: 12,
    fontSize: 17,
  },
  bio: { minHeight: 120, paddingTop: 12, textAlignVertical: 'top' },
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
