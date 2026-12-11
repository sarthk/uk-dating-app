import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { createProfileClient, type ProfileClient } from './profile-client';

const ProfileClientContext = createContext<ProfileClient | null>(null);

// Screens ask for the client through this context so tests can hand them a fake one.
export function ProfileClientProvider({
  client,
  children,
}: {
  client?: ProfileClient;
  children: ReactNode;
}) {
  const value = useMemo(() => client ?? createProfileClient(), [client]);
  return <ProfileClientContext.Provider value={value}>{children}</ProfileClientContext.Provider>;
}

export function useProfileClient(): ProfileClient {
  const client = useContext(ProfileClientContext);
  if (client === null) {
    throw new Error('useProfileClient must be used inside ProfileClientProvider');
  }
  return client;
}
