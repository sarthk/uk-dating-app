import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { createDailyMatchesClient, type DailyMatchesClient } from './daily-matches-client';

const DailyMatchesClientContext = createContext<DailyMatchesClient | null>(null);

// Screens ask for the client through this context so tests can hand them a fake one.
export function DailyMatchesClientProvider({
  client,
  children,
}: {
  client?: DailyMatchesClient;
  children: ReactNode;
}) {
  const value = useMemo(() => client ?? createDailyMatchesClient(), [client]);
  return (
    <DailyMatchesClientContext.Provider value={value}>
      {children}
    </DailyMatchesClientContext.Provider>
  );
}

export function useDailyMatchesClient(): DailyMatchesClient {
  const client = useContext(DailyMatchesClientContext);
  if (client === null) {
    throw new Error('useDailyMatchesClient must be used inside DailyMatchesClientProvider');
  }
  return client;
}
