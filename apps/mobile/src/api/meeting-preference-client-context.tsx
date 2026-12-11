import { createContext, useContext, useMemo, type ReactNode } from 'react';
import {
  createMeetingPreferenceClient,
  type MeetingPreferenceClient,
} from './meeting-preference-client';

const MeetingPreferenceClientContext = createContext<MeetingPreferenceClient | null>(null);

// Screens ask for the client through this context so tests can hand them a fake one.
export function MeetingPreferenceClientProvider({
  client,
  children,
}: {
  client?: MeetingPreferenceClient;
  children: ReactNode;
}) {
  const value = useMemo(() => client ?? createMeetingPreferenceClient(), [client]);
  return (
    <MeetingPreferenceClientContext.Provider value={value}>
      {children}
    </MeetingPreferenceClientContext.Provider>
  );
}

export function useMeetingPreferenceClient(): MeetingPreferenceClient {
  const client = useContext(MeetingPreferenceClientContext);
  if (client === null) {
    throw new Error(
      'useMeetingPreferenceClient must be used inside MeetingPreferenceClientProvider',
    );
  }
  return client;
}
