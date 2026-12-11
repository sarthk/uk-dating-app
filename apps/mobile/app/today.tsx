import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { DailyMatchesApiError, type DailyMatches } from '../src/api/daily-matches-client';
import { useDailyMatchesClient } from '../src/api/daily-matches-client-context';
import { getSession, setSession } from '../src/auth/session';

const LOAD_FAILED = 'We could not load today’s matches just now. Please try again shortly.';

export default function TodayScreen() {
  const router = useRouter();
  const client = useDailyMatchesClient();
  const [attempt, setAttempt] = useState(0);
  const [today, setToday] = useState<DailyMatches | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Held in a ref so a new router object on re-render never reloads the matches.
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
    client.today(session.token).then(
      (loaded) => {
        if (!ignore) setToday(loaded);
      },
      (caught: unknown) => {
        if (ignore) return;
        if (caught instanceof DailyMatchesApiError && caught.kind === 'session_expired') {
          setSession(null);
        }
        setError(caught instanceof DailyMatchesApiError ? caught.message : LOAD_FAILED);
      },
    );
    return () => {
      ignore = true;
    };
  }, [client, attempt]);

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text style={styles.title} accessibilityRole="header">
        Today&apos;s matches
      </Text>
      {today === null && error === null && (
        <Text style={styles.body} accessibilityLiveRegion="polite">
          Loading today&apos;s matches…
        </Text>
      )}
      {error !== null && (
        <>
          <Text style={styles.error} accessibilityRole="alert">
            {error}
          </Text>
          <Pressable
            style={styles.button}
            onPress={() => {
              setError(null);
              setAttempt((count) => count + 1);
            }}
            accessibilityRole="button"
            accessibilityLabel="Try again"
          >
            <Text style={styles.buttonText}>Try again</Text>
          </Pressable>
        </>
      )}
      {today !== null && today.matches.length === 0 && (
        <Text style={styles.body}>No matches for you today. We will have new ones tomorrow.</Text>
      )}
      {today?.matches.map((card) => (
        <View
          key={card.id}
          style={styles.card}
          accessibilityLabel={`${card.displayName}, ${card.age}`}
        >
          {card.photos[0] !== undefined && (
            // ponytail: shows the first photo only; add a swipeable gallery if the spec asks for one.
            <Image
              source={{ uri: card.photos[0] }}
              style={styles.photo}
              accessibilityLabel={`Photo of ${card.displayName}`}
            />
          )}
          <Text style={styles.name} accessibilityRole="header">
            {card.displayName}, {card.age}
          </Text>
          <Text style={styles.reason}>{card.reason}</Text>
          {card.bio !== null && card.bio !== '' && <Text style={styles.body}>{card.bio}</Text>}
          {card.interests.length > 0 && (
            <Text style={styles.body}>Interests: {card.interests.join(', ')}</Text>
          )}
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 24, gap: 16, paddingTop: 48 },
  title: { fontSize: 26, fontWeight: '600' },
  body: { fontSize: 17 },
  card: { borderWidth: 1, borderColor: '#767676', borderRadius: 8, padding: 16, gap: 8 },
  photo: { width: '100%', aspectRatio: 1, borderRadius: 8, backgroundColor: '#e6e6e6' },
  name: { fontSize: 21, fontWeight: '600' },
  reason: { fontSize: 17, fontWeight: '600', color: '#1f4fd8' },
  error: { fontSize: 17, color: '#b00020' },
  button: {
    backgroundColor: '#1f4fd8',
    borderRadius: 8,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonText: { color: '#ffffff', fontSize: 17, fontWeight: '600' },
});
