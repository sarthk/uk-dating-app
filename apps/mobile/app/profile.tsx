import { useRouter } from 'expo-router';
import {
  BIO_MAX_LENGTH,
  DAY_PARTS,
  DAYS_OF_WEEK,
  DISPLAY_NAME_MAX_LENGTH,
  INTEREST_MAX_LENGTH,
  MAX_INTERESTS,
  MAX_PROMPTS,
  PROMPT_ANSWER_MAX_LENGTH,
  PROMPT_QUESTIONS,
  SELF_DESCRIPTION_MAX_LENGTH,
  RELATIONSHIP_GOALS,
  updateProfileBodySchema,
  VISIBILITY_LEVELS,
  type FieldVisibility,
  type RelationshipGoal,
  type VisibilityLevel,
} from '@uk-dating-app/shared';
import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useConsentClient } from '../src/api/consent-client-context';
import { ProfileApiError } from '../src/api/profile-client';
import { useProfileClient } from '../src/api/profile-client-context';
import { getSession, setSession } from '../src/auth/session';

const GOAL_LABELS: Record<RelationshipGoal, string> = {
  'long-term': 'A long-term relationship',
  'short-term': 'Something short-term',
  'friendship-first': 'Friendship first',
  'not-sure': 'Not sure yet',
};

const VISIBILITY_LABELS: Record<VisibilityLevel, string> = {
  only_me: 'Only me',
  matches: 'My matches',
  everyone: 'Everyone',
};

const DAY_LABELS: Record<(typeof DAYS_OF_WEEK)[number], string> = {
  mon: 'Monday',
  tue: 'Tuesday',
  wed: 'Wednesday',
  thu: 'Thursday',
  fri: 'Friday',
  sat: 'Saturday',
  sun: 'Sunday',
};

const slotKey = (day: string, part: string) => `${day}:${part}`;

export default function ProfileScreen() {
  const router = useRouter();
  const client = useProfileClient();
  const consentClient = useConsentClient();
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [displayName, setDisplayName] = useState('');
  const [bio, setBio] = useState('');
  const [goal, setGoal] = useState<RelationshipGoal | null>(null);
  // ponytail: one answer box per prompt (empty means not chosen); a picker would need less scrolling.
  const [answers, setAnswers] = useState<Record<string, string>>({});
  // ponytail: interests are one comma-separated box; tappable chips would be easier to edit.
  const [interestsText, setInterestsText] = useState('');
  const [slots, setSlots] = useState<ReadonlySet<string>>(new Set());
  // Gender and orientation are special category data: the boxes only appear once the member has
  // consented to that field. ponytail: if consents cannot be loaded the boxes stay hidden.
  const [consented, setConsented] = useState({ gender: false, orientation: false });
  const [gender, setGender] = useState('');
  const [orientation, setOrientation] = useState('');
  const [visibility, setVisibility] = useState<FieldVisibility>({
    gender: 'only_me',
    orientation: 'only_me',
  });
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
    const consents = consentClient.load(session.token).catch(() => null);
    Promise.all([client.load(session.token), consents]).then(
      ([me, choices]) => {
        if (ignore) return;
        setConsented({
          gender: choices?.gender === true,
          orientation: choices?.orientation === true,
        });
        setGender(me.profile?.gender ?? '');
        setOrientation(me.profile?.orientation ?? '');
        setVisibility(me.profile?.visibility ?? { gender: 'only_me', orientation: 'only_me' });
        setDisplayName(me.profile?.displayName ?? '');
        setBio(me.profile?.bio ?? '');
        setGoal(me.profile?.goal ?? null);
        setAnswers(
          Object.fromEntries((me.profile?.prompts ?? []).map((p) => [p.question, p.answer])),
        );
        setInterestsText((me.profile?.interests ?? []).join(', '));
        setSlots(new Set((me.profile?.availability ?? []).map((s) => slotKey(s.day, s.part))));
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
  }, [client, consentClient, attempt]);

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
      prompts: PROMPT_QUESTIONS.filter((question) => (answers[question] ?? '').trim() !== '').map(
        (question) => ({ question, answer: answers[question] ?? '' }),
      ),
      interests: interestsText
        .split(',')
        .map((interest) => interest.trim())
        .filter((interest) => interest !== ''),
      ...(consented.gender ? { gender } : {}),
      ...(consented.orientation ? { orientation } : {}),
      // Who can see a field is only offered, and sent, alongside the field itself.
      ...(consented.gender || consented.orientation
        ? {
            visibility: {
              ...(consented.gender ? { gender: visibility.gender } : {}),
              ...(consented.orientation ? { orientation: visibility.orientation } : {}),
            },
          }
        : {}),
      availability: DAYS_OF_WEEK.flatMap((day) =>
        DAY_PARTS.filter((part) => slots.has(slotKey(day, part))).map((part) => ({ day, part })),
      ),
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
      <View
        style={styles.field}
        accessibilityRole="radiogroup"
        accessibilityLabel="What are you looking for?"
      >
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
      <View style={styles.field}>
        <Text style={styles.label}>Prompts</Text>
        <Text style={styles.body}>{`Answer up to ${MAX_PROMPTS}. Leave the rest blank.`}</Text>
        {PROMPT_QUESTIONS.map((question) => (
          <TextInput
            key={question}
            style={styles.input}
            value={answers[question] ?? ''}
            onChangeText={(text) => setAnswers((current) => ({ ...current, [question]: text }))}
            maxLength={PROMPT_ANSWER_MAX_LENGTH}
            accessibilityLabel={question}
            accessibilityHint={`Optional. Up to ${PROMPT_ANSWER_MAX_LENGTH} characters`}
          />
        ))}
      </View>
      <View style={styles.field}>
        <Text style={styles.label}>Interests</Text>
        <TextInput
          style={styles.input}
          value={interestsText}
          onChangeText={setInterestsText}
          accessibilityLabel="Interests"
          accessibilityHint={`Optional. Separate with commas. Up to ${MAX_INTERESTS}, each up to ${INTEREST_MAX_LENGTH} characters`}
        />
      </View>
      <View style={styles.field}>
        <Text style={styles.label}>When are you usually free for a date?</Text>
        {DAYS_OF_WEEK.map((day) => (
          <View key={day} style={styles.row}>
            {DAY_PARTS.map((part) => {
              const on = slots.has(slotKey(day, part));
              const label = `${DAY_LABELS[day]} ${part}`;
              return (
                <Pressable
                  key={part}
                  style={[styles.slot, on && styles.optionSelected]}
                  onPress={() =>
                    setSlots((current) => {
                      const next = new Set(current);
                      if (on) next.delete(slotKey(day, part));
                      else next.add(slotKey(day, part));
                      return next;
                    })
                  }
                  accessibilityRole="checkbox"
                  accessibilityLabel={label}
                  accessibilityState={{ checked: on }}
                >
                  <Text style={[styles.optionText, on && styles.optionTextSelected]}>
                    {`${DAY_LABELS[day].slice(0, 3)} ${part}`}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        ))}
      </View>
      {consented.gender && (
        <View style={styles.field}>
          <Text style={styles.label}>Gender</Text>
          <TextInput
            style={styles.input}
            value={gender}
            onChangeText={setGender}
            maxLength={SELF_DESCRIPTION_MAX_LENGTH}
            accessibilityLabel="Gender"
            accessibilityHint="Optional. In your own words"
          />
          <View
            accessibilityRole="radiogroup"
            accessibilityLabel="Who can see this?"
            style={styles.field}
          >
            <Text style={styles.body}>Who can see this?</Text>
            {VISIBILITY_LEVELS.map((level) => (
              <Pressable
                key={level}
                style={[styles.option, visibility.gender === level && styles.optionSelected]}
                onPress={() => setVisibility((current) => ({ ...current, gender: level }))}
                accessibilityRole="radio"
                accessibilityLabel={`Gender visible to: ${VISIBILITY_LABELS[level]}`}
                accessibilityState={{ checked: visibility.gender === level }}
              >
                <Text
                  style={[
                    styles.optionText,
                    visibility.gender === level && styles.optionTextSelected,
                  ]}
                >
                  {VISIBILITY_LABELS[level]}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>
      )}
      {consented.orientation && (
        <View style={styles.field}>
          <Text style={styles.label}>Sexual orientation</Text>
          <TextInput
            style={styles.input}
            value={orientation}
            onChangeText={setOrientation}
            maxLength={SELF_DESCRIPTION_MAX_LENGTH}
            accessibilityLabel="Sexual orientation"
            accessibilityHint="Optional. In your own words"
          />
          <View
            accessibilityRole="radiogroup"
            accessibilityLabel="Who can see this?"
            style={styles.field}
          >
            <Text style={styles.body}>Who can see this?</Text>
            {VISIBILITY_LEVELS.map((level) => (
              <Pressable
                key={level}
                style={[styles.option, visibility.orientation === level && styles.optionSelected]}
                onPress={() => setVisibility((current) => ({ ...current, orientation: level }))}
                accessibilityRole="radio"
                accessibilityLabel={`Sexual orientation visible to: ${VISIBILITY_LABELS[level]}`}
                accessibilityState={{ checked: visibility.orientation === level }}
              >
                <Text
                  style={[
                    styles.optionText,
                    visibility.orientation === level && styles.optionTextSelected,
                  ]}
                >
                  {VISIBILITY_LABELS[level]}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>
      )}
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
      <Text style={styles.body}>
        You need at least 3 approved photos before other members can see you.
      </Text>
      <Pressable
        style={styles.button}
        onPress={() => router.push('/photos')}
        accessibilityRole="button"
        accessibilityLabel="Add your photos"
      >
        <Text style={styles.buttonText}>Add your photos</Text>
      </Pressable>
      <Pressable
        style={styles.button}
        onPress={() => router.push('/preferences')}
        accessibilityRole="button"
        accessibilityLabel="Set your preferences"
      >
        <Text style={styles.buttonText}>Set your preferences</Text>
      </Pressable>
      <Pressable
        style={styles.button}
        onPress={() => router.push('/meeting-preference')}
        accessibilityRole="button"
        accessibilityLabel="Say who you want to meet"
      >
        <Text style={styles.buttonText}>Say who you want to meet</Text>
      </Pressable>
      <Pressable
        style={styles.button}
        onPress={() => router.push('/today')}
        accessibilityRole="button"
        accessibilityLabel="See today's matches"
      >
        <Text style={styles.buttonText}>See today&apos;s matches</Text>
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
  row: { flexDirection: 'row', gap: 8 },
  slot: {
    flex: 1,
    borderWidth: 1,
    borderColor: '#767676',
    borderRadius: 8,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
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
