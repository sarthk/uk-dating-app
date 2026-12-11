import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { createPhotosClient, type PhotosClient } from './photos-client';

const PhotosClientContext = createContext<PhotosClient | null>(null);

// Screens ask for the client through this context so tests can hand them a fake one.
export function PhotosClientProvider({
  client,
  children,
}: {
  client?: PhotosClient;
  children: ReactNode;
}) {
  const value = useMemo(() => client ?? createPhotosClient(), [client]);
  return <PhotosClientContext.Provider value={value}>{children}</PhotosClientContext.Provider>;
}

export function usePhotosClient(): PhotosClient {
  const client = useContext(PhotosClientContext);
  if (client === null) {
    throw new Error('usePhotosClient must be used inside PhotosClientProvider');
  }
  return client;
}
