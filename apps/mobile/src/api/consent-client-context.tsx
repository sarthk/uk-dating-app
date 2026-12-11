import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { createConsentClient, type ConsentClient } from './consent-client';

const ConsentClientContext = createContext<ConsentClient | null>(null);

// Screens ask for the client through this context so tests can hand them a fake one.
export function ConsentClientProvider({
  client,
  children,
}: {
  client?: ConsentClient;
  children: ReactNode;
}) {
  const value = useMemo(() => client ?? createConsentClient(), [client]);
  return <ConsentClientContext.Provider value={value}>{children}</ConsentClientContext.Provider>;
}

export function useConsentClient(): ConsentClient {
  const client = useContext(ConsentClientContext);
  if (client === null) {
    throw new Error('useConsentClient must be used inside ConsentClientProvider');
  }
  return client;
}
