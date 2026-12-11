import { Stack } from 'expo-router';
import { AuthClientProvider } from '../src/api/auth-client-context';
import { DailyMatchesClientProvider } from '../src/api/daily-matches-client-context';
import { ConsentClientProvider } from '../src/api/consent-client-context';
import { MeetingPreferenceClientProvider } from '../src/api/meeting-preference-client-context';
import { PhotosClientProvider } from '../src/api/photos-client-context';
import { PreferencesClientProvider } from '../src/api/preferences-client-context';
import { ProfileClientProvider } from '../src/api/profile-client-context';
import { VerificationClientProvider } from '../src/api/verification-client-context';

export default function RootLayout() {
  return (
    <AuthClientProvider>
      <ConsentClientProvider>
        <VerificationClientProvider>
          <ProfileClientProvider>
            <PhotosClientProvider>
              <PreferencesClientProvider>
                <MeetingPreferenceClientProvider>
                  <DailyMatchesClientProvider>
                    <Stack screenOptions={{ headerShown: false }} />
                  </DailyMatchesClientProvider>
                </MeetingPreferenceClientProvider>
              </PreferencesClientProvider>
            </PhotosClientProvider>
          </ProfileClientProvider>
        </VerificationClientProvider>
      </ConsentClientProvider>
    </AuthClientProvider>
  );
}
