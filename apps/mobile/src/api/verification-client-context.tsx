import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { createVerificationClient, type VerificationClient } from './verification-client';

const VerificationClientContext = createContext<VerificationClient | null>(null);

// Screens ask for the client through this context so tests can hand them a fake one.
export function VerificationClientProvider({
  client,
  children,
}: {
  client?: VerificationClient;
  children: ReactNode;
}) {
  const value = useMemo(() => client ?? createVerificationClient(), [client]);
  return (
    <VerificationClientContext.Provider value={value}>
      {children}
    </VerificationClientContext.Provider>
  );
}

export function useVerificationClient(): VerificationClient {
  const client = useContext(VerificationClientContext);
  if (client === null) {
    throw new Error('useVerificationClient must be used inside VerificationClientProvider');
  }
  return client;
}
