import {
  launchImageLibraryAsync,
  UIImagePickerPreferredAssetRepresentationMode,
} from 'expo-image-picker';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { PhotosApiError, type UploadedPhoto } from '../src/api/photos-client';
import { usePhotosClient } from '../src/api/photos-client-context';
import { getSession, setSession } from '../src/auth/session';

const MIN_APPROVED = 3;
const MAX_PHOTOS = 6;

type Status = 'checking' | 'approved' | 'rejected' | 'failed';

interface Item {
  key: number;
  status: Status;
  message?: string;
}

const STATUS_TEXT: Record<Status, string> = {
  checking: 'Checking',
  approved: 'Approved',
  rejected: 'Not accepted. Please choose a different photo.',
  failed: 'Not uploaded',
};

const RESULT_STATUS: Record<UploadedPhoto['moderationStatus'], Status> = {
  pending: 'checking',
  approved: 'approved',
  rejected: 'rejected',
};

export default function PhotosScreen() {
  const client = usePhotosClient();
  const [items, setItems] = useState<Item[]>([]);
  const [nextKey, setNextKey] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const session = getSession();
  if (session === null || session.outcome !== 'member') {
    return (
      <View style={styles.container}>
        <Text style={styles.title} accessibilityRole="header">
          Let us start again
        </Text>
        <Text style={styles.body}>Please confirm your mobile number first.</Text>
      </View>
    );
  }
  const token = session.token;

  // Rejected and failed photos do not use a slot, so the member can try again.
  const used = items.filter((item) => item.status !== 'rejected' && item.status !== 'failed');
  const approved = used.filter((item) => item.status === 'approved').length;
  const room = MAX_PHOTOS - used.length;

  function update(key: number, patch: Partial<Item>) {
    setItems((current) => current.map((item) => (item.key === key ? { ...item, ...patch } : item)));
  }

  async function choose() {
    setError(null);
    setBusy(true);
    try {
      const picked = await launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsMultipleSelection: true,
        selectionLimit: room,
        quality: 1,
        // iPhones save HEIC, which the API refuses; this makes iOS hand over a JPEG instead.
        preferredAssetRepresentationMode: UIImagePickerPreferredAssetRepresentationMode.Compatible,
      });
      if (picked.canceled) return;
      const assets = picked.assets.slice(0, room);
      let key = nextKey;
      const added = assets.map((asset) => ({ key: key++, asset }));
      setNextKey(key);
      setItems((current) => [
        ...current,
        ...added.map(({ key: k }) => ({ key: k, status: 'checking' as const })),
      ]);
      // One at a time, so each photo takes the next free slot in the order chosen.
      for (const { key: k, asset } of added) {
        try {
          const blob = await (await fetch(asset.uri)).blob();
          const result = await client.upload(token, blob);
          update(k, { status: RESULT_STATUS[result.moderationStatus] });
        } catch (caught) {
          if (caught instanceof PhotosApiError && caught.kind === 'session_expired') {
            setSession(null);
          }
          update(k, {
            status: 'failed',
            message:
              caught instanceof PhotosApiError
                ? caught.message
                : 'We could not upload that photo just now. Please try again shortly.',
          });
        }
      }
    } catch {
      setError('We could not open your photos. Please check the app is allowed to see them.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text style={styles.title} accessibilityRole="header">
        Your photos
      </Text>
      <Text style={styles.body}>
        Add at least {MIN_APPROVED} and up to {MAX_PHOTOS} photos of you. Each one is checked before
        anyone else can see it.
      </Text>
      <Text style={styles.body} accessibilityLiveRegion="polite">
        {approved} of {MIN_APPROVED} approved photos so far.
      </Text>
      {items.map((item, index) => (
        <View
          key={item.key}
          accessible
          accessibilityLabel={`Photo ${index + 1}: ${STATUS_TEXT[item.status]}`}
        >
          <Text style={styles.body}>
            Photo {index + 1}: {STATUS_TEXT[item.status]}
          </Text>
          {item.message !== undefined && <Text style={styles.error}>{item.message}</Text>}
        </View>
      ))}
      {error !== null && (
        <Text style={styles.error} accessibilityRole="alert">
          {error}
        </Text>
      )}
      <Pressable
        style={[styles.button, (busy || room <= 0) && styles.buttonDisabled]}
        onPress={choose}
        disabled={busy || room <= 0}
        accessibilityRole="button"
        accessibilityLabel="Choose photos"
        accessibilityState={{ disabled: busy || room <= 0 }}
      >
        <Text style={styles.buttonText}>Choose photos</Text>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flexGrow: 1, padding: 24, gap: 16, justifyContent: 'center' },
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
