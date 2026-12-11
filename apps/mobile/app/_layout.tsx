import { Stack } from 'expo-router';
import { AuthClientProvider } from '../src/api/auth-client-context';
import { VerificationClientProvider } from '../src/api/verification-client-context';

export default function RootLayout() {
  return (
    <AuthClientProvider>
      <VerificationClientProvider>
        <Stack screenOptions={{ headerShown: false }} />
      </VerificationClientProvider>
    </AuthClientProvider>
  );
}
