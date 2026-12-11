import { Stack } from 'expo-router';

// Sign-in screens: phone number, then the code from the text message.
export default function AuthLayout() {
  return <Stack screenOptions={{ headerShown: false }} />;
}
