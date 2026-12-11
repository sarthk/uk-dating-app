import { Stack } from 'expo-router';
import { AuthClientProvider } from '../src/api/auth-client-context';
import { ConsentClientProvider } from '../src/api/consent-client-context';
import { PhotosClientProvider } from '../src/api/photos-client-context';
import { ProfileClientProvider } from '../src/api/profile-client-context';
import { VerificationClientProvider } from '../src/api/verification-client-context';

export default function RootLayout() {
  return (
    <AuthClientProvider>
      <ConsentClientProvider>
        <VerificationClientProvider>
          <ProfileClientProvider>
            <PhotosClientProvider>
              <Stack screenOptions={{ headerShown: false }} />
            </PhotosClientProvider>
          </ProfileClientProvider>
        </VerificationClientProvider>
      </ConsentClientProvider>
    </AuthClientProvider>
  );
}
