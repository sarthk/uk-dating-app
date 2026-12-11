import { Stack } from 'expo-router';
import { AuthClientProvider } from '../src/api/auth-client-context';

export default function RootLayout() {
  return (
    <AuthClientProvider>
      <Stack screenOptions={{ headerShown: false }} />
    </AuthClientProvider>
  );
}
