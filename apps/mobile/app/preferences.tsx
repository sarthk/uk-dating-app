import { useRouter } from 'expo-router';
import {
  DEALBREAKERS,
  kmToMiles,
  MAX_DISTANCE_MILES,
  milesToKm,
  preferencesBodySchema,
  RELATIONSHIP_GOALS,
  type Dealbreaker,
  type RelationshipGoal,
} from '@uk-dating-app/shared';
import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { PreferencesApiError } from '../src/api/preferences-client';
import { usePreferencesClient } from '../src/api/preferences-client-context';
import { getSession, setSession } from '../src/auth/session';

const GOAL_LABELS: Record<RelationshipGoal, string> = {
  'long-term': 'A long-term relationship',
  'short-term': 'Something short-term',
  'friendship-first': 'Friendship first',
  'not-sure': 'Not sure yet',
};

const DEALBREAKER_LABELS: Record<Dealbreaker, string> = {
  'no-shared-interests': 'We share no interests',
  'no-shared-availability': 'We are never free at the same time',
};

function toggle<T>(items: readonly T[], item: T): T[] {
  return items.includes(item) ? items.filter((current) => current !== item) : [...items, item];
}

export default function PreferencesScreen() {
  const router = useRouter();
  const client = usePreferencesClient();
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  // Typed as text so a half-typed number is not forced back; checked on save.
  const [ageMin, setAgeMin] = useState('');
  const [ageMax, setAgeMax] = useState('');
  const [distanceMiles, setDistanceMiles] = useState('');
  const [goals, setGoals] = useState<RelationshipGoal[]>([]);
  const [dealbreakers, setDealbreakers] = useState<Dealbreaker[]>([]);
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
      (preferences) => {
        if (ignore) return;
        setAgeMin(String(preferences.ageMin));
        setAgeMax(String(preferences.ageMax));
        setDistanceMiles(String(kmToMiles(preferences.distanceKm)));
        setGoals(preferences.goals);
        setDealbreakers(preferences.dealbreakers);
        setLoaded(true);
      },
      (caught: unknown) => {
        if (ignore) return;
        if (caught instanceof PreferencesApiError && caught.kind === 'session_expired') {
          setSession(null);
        }
        setLoadError(
          caught instanceof PreferencesApiError
            ? caught.message
            : 'We could not load your preferences just now. Please try again shortly.',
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
    // An empty box becomes NaN, which the schema refuses with "Enter an age.".
    const toNumber = (text: string) => (text.trim() === '' ? Number.NaN : Number(text));
    // Members use miles; the API keeps whole kilometres.
    const miles = toNumber(distanceMiles);
    const milesOk = Number.isInteger(miles) && miles >= 1 && miles <= MAX_DISTANCE_MILES;
    const checked = preferencesBodySchema.safeParse({
      ageMin: toNumber(ageMin),
      ageMax: toNumber(ageMax),
      distanceKm: milesOk ? milesToKm(miles) : Number.NaN,
      goals,
      dealbreakers,
    });
    if (!milesOk) {
      setError(`Enter a whole number of miles from 1 to ${MAX_DISTANCE_MILES}.`);
      return;
    }
    if (!checked.success) {
      setError(checked.error.issues[0]?.message ?? 'Check what you have entered.');
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const preferences = await client.save(session.token, checked.data);
      setAgeMin(String(preferences.ageMin));
      setAgeMax(String(preferences.ageMax));
      setDistanceMiles(String(kmToMiles(preferences.distanceKm)));
      setSaved(true);
    } catch (caught) {
      if (caught instanceof PreferencesApiError && caught.kind === 'session_expired') {
        setSession(null);
      }
      setError(
        caught instanceof PreferencesApiError
          ? caught.message
          : 'We could not save your preferences just now. Please try again shortly.',
      );
    } finally {
      setBusy(false);
    }
  }

  if (!loaded) {
    return (
      <ScrollView contentContainerStyle={styles.container}>
        <Text style={styles.title} accessibilityRole="header">
          Your preferences
        </Text>
        {loadError === null ? (
          <Text style={styles.body} accessibilityLiveRegion="polite">
            Loading your preferences…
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
        Your preferences
      </Text>
      <View style={styles.field}>
        <Text style={styles.label}>Age range</Text>
        <View style={styles.row}>
          <View style={styles.half}>
            <Text style={styles.body}>From</Text>
            <TextInput
              style={styles.input}
              value={ageMin}
              onChangeText={setAgeMin}
              keyboardType="number-pad"
              maxLength={2}
              accessibilityLabel="Youngest age"
            />
          </View>
          <View style={styles.half}>
            <Text style={styles.body}>To</Text>
            <TextInput
              style={styles.input}
              value={ageMax}
              onChangeText={setAgeMax}
              keyboardType="number-pad"
              maxLength={2}
              accessibilityLabel="Oldest age"
            />
          </View>
        </View>
      </View>
      <View style={styles.field}>
        <Text style={styles.label}>How far away, in miles</Text>
        <TextInput
          style={styles.input}
          value={distanceMiles}
          onChangeText={setDistanceMiles}
          keyboardType="number-pad"
          maxLength={2}
          accessibilityLabel="Distance in miles"
          accessibilityHint={`From 1 to ${MAX_DISTANCE_MILES}`}
        />
      </View>
      <View style={styles.field}>
        <Text style={styles.label}>What are you open to?</Text>
        <Text style={styles.body}>Choose any. Choose none to see everyone.</Text>
        {RELATIONSHIP_GOALS.map((option) => {
          const on = goals.includes(option);
          return (
            <Pressable
              key={option}
              style={[styles.option, on && styles.optionSelected]}
              onPress={() => setGoals((current) => toggle(current, option))}
              accessibilityRole="checkbox"
              accessibilityLabel={GOAL_LABELS[option]}
              accessibilityState={{ checked: on }}
            >
              <Text style={[styles.optionText, on && styles.optionTextSelected]}>
                {GOAL_LABELS[option]}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <View style={styles.field}>
        <Text style={styles.label}>Dealbreakers</Text>
        <Text style={styles.body}>Choose any that apply.</Text>
        {DEALBREAKERS.map((option) => {
          const on = dealbreakers.includes(option);
          return (
            <Pressable
              key={option}
              style={[styles.option, on && styles.optionSelected]}
              onPress={() => setDealbreakers((current) => toggle(current, option))}
              accessibilityRole="checkbox"
              accessibilityLabel={DEALBREAKER_LABELS[option]}
              accessibilityState={{ checked: on }}
            >
              <Text style={[styles.optionText, on && styles.optionTextSelected]}>
                {DEALBREAKER_LABELS[option]}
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
      {saved && (
        <Text style={styles.body} accessibilityLiveRegion="polite">
          Your preferences are saved.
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
  row: { flexDirection: 'row', gap: 8 },
  half: { flex: 1 },
  input: {
    borderWidth: 1,
    borderColor: '#767676',
    borderRadius: 8,
    minHeight: 48,
    paddingHorizontal: 12,
    fontSize: 17,
  },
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
