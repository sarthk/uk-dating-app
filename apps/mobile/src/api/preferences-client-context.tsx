import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { createPreferencesClient, type PreferencesClient } from './preferences-client';

const PreferencesClientContext = createContext<PreferencesClient | null>(null);

// Screens ask for the client through this context so tests can hand them a fake one.
export function PreferencesClientProvider({
  client,
  children,
}: {
  client?: PreferencesClient;
  children: ReactNode;
}) {
  const value = useMemo(() => client ?? createPreferencesClient(), [client]);
  return (
    <PreferencesClientContext.Provider value={value}>{children}</PreferencesClientContext.Provider>
  );
}

export function usePreferencesClient(): PreferencesClient {
  const client = useContext(PreferencesClientContext);
  if (client === null) {
    throw new Error('usePreferencesClient must be used inside PreferencesClientProvider');
  }
  return client;
}
