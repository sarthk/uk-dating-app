import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { setConsent, type ConsentChoices, type ConsentKind } from '../src/auth/consent';

interface ConsentItem {
  kind: ConsentKind;
  title: string;
  explanation: string;
}

const ITEMS: ConsentItem[] = [
  {
    kind: 'gender',
    title: 'Your gender identity',
    explanation:
      'Used only to show you the people you are looking for and to show you to them. It is stored encrypted and is never shown on your profile unless you choose.',
  },
  {
    kind: 'orientation',
    title: 'Your sexual orientation',
    explanation:
      'Used only to match you with people who suit what you are looking for. It is stored encrypted and is never shown on your profile unless you choose.',
  },
  {
    kind: 'faceCheck',
    title: 'A face check',
    explanation:
      'A short selfie check that confirms you are a real person and over 18. It uses a biometric estimate, which is special category data. Only the result is kept, encrypted, and you must pass it before other members can see you.',
  },
];

export default function ConsentScreen() {
  const router = useRouter();
  const [choices, setChoices] = useState<ConsentChoices>({
    gender: false,
    orientation: false,
    faceCheck: false,
  });

  function toggle(kind: ConsentKind, value: boolean) {
    setChoices((current) => ({ ...current, [kind]: value }));
  }

  function next() {
    setConsent(choices);
    router.replace('/face-check');
  }

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text style={styles.title} accessibilityRole="header">
        Your choices about sensitive information
      </Text>
      <Text style={styles.body}>
        The law treats these as special category data, so we ask for your clear permission for each
        one separately. Nothing is switched on for you, and you can change your mind at any time in
        Settings.
      </Text>
      {ITEMS.map((item) => (
        <View key={item.kind} style={styles.item}>
          <View style={styles.itemText}>
            <Text style={styles.itemTitle}>{item.title}</Text>
            <Text style={styles.body}>{item.explanation}</Text>
          </View>
          <Switch
            value={choices[item.kind]}
            onValueChange={(value) => toggle(item.kind, value)}
            accessibilityRole="switch"
            accessibilityLabel={`I agree to you using ${item.title.toLowerCase()}`}
            accessibilityHint={item.explanation}
            accessibilityState={{ checked: choices[item.kind] }}
          />
        </View>
      ))}
      {!choices.faceCheck && (
        <Text style={styles.body} accessibilityLiveRegion="polite">
          Without a face check you will not be shown to other members.
        </Text>
      )}
      <Pressable
        style={styles.button}
        onPress={next}
        accessibilityRole="button"
        accessibilityLabel="Continue"
      >
        <Text style={styles.buttonText}>Continue</Text>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 24, gap: 16, paddingTop: 48 },
  title: { fontSize: 26, fontWeight: '600' },
  body: { fontSize: 17 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  itemText: { flex: 1, gap: 4 },
  itemTitle: { fontSize: 19, fontWeight: '600' },
  button: {
    backgroundColor: '#1f4fd8',
    borderRadius: 8,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonText: { color: '#ffffff', fontSize: 17, fontWeight: '600' },
});
