import { useEffect, useState } from 'react';
import type { FloodGuardStoreSnapshot } from '@floodguard/shared';
import { authorityClient } from '../services/client';

export function useFloodGuardStore(): FloodGuardStoreSnapshot {
  const [snapshot, setSnapshot] = useState<FloodGuardStoreSnapshot>(() =>
    authorityClient.getSnapshot()
  );

  useEffect(() => {
    const unsubscribe = authorityClient.subscribe((next) => {
      setSnapshot(next);
    });
    if (authorityClient.isAuthenticated()) {
      void authorityClient.refresh();
      authorityClient.connectRealtime();
    }
    return () => {
      unsubscribe();
      authorityClient.disconnectRealtime();
    };
  }, []);

  return snapshot;
}
