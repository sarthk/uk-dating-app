import { Stack } from 'expo-router';
import { AuthClientProvider } from '../src/api/auth-client-context';
import { ConsentClientProvider } from '../src/api/consent-client-context';
import { VerificationClientProvider } from '../src/api/verification-client-context';

export default function RootLayout() {
  return (
    <AuthClientProvider>
      <ConsentClientProvider>
        <VerificationClientProvider>
          <Stack screenOptions={{ headerShown: false }} />
        </VerificationClientProvider>
      </ConsentClientProvider>
    </AuthClientProvider>
  );
}
