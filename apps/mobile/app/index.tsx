import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

export default function WelcomeScreen() {
  const router = useRouter();
  return (
    <View style={styles.container} accessibilityRole="summary">
      <Text style={styles.title} accessibilityRole="header">
        Welcome
      </Text>
      <Text style={styles.body}>Real people, fewer matches and dates that actually happen.</Text>
      <Pressable
        style={styles.button}
        onPress={() => router.push('/phone')}
        accessibilityRole="button"
        accessibilityLabel="Get started"
      >
        <Text style={styles.buttonText}>Get started</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 16 },
  title: { fontSize: 28, fontWeight: '600' },
  body: { fontSize: 17, textAlign: 'center' },
  button: {
    backgroundColor: '#1f4fd8',
    borderRadius: 8,
    minHeight: 48,
    minWidth: 200,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonText: { color: '#ffffff', fontSize: 17, fontWeight: '600' },
});
