import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { createAuthClient, type AuthClient } from './auth-client';

const AuthClientContext = createContext<AuthClient | null>(null);

// Screens ask for the client through this context so tests can hand them a fake one.
export function AuthClientProvider({
  client,
  children,
}: {
  client?: AuthClient;
  children: ReactNode;
}) {
  const value = useMemo(() => client ?? createAuthClient(), [client]);
  return <AuthClientContext.Provider value={value}>{children}</AuthClientContext.Provider>;
}

export function useAuthClient(): AuthClient {
  const client = useContext(AuthClientContext);
  if (client === null) {
    throw new Error('useAuthClient must be used inside AuthClientProvider');
  }
  return client;
}
