import { useEffect, useState } from 'react';
import type { FloodGuardStoreSnapshot } from '@floodguard/shared';
import { citizenClient } from '../services/client';

export function useCitizenStore(): FloodGuardStoreSnapshot {
  const [snapshot, setSnapshot] = useState<FloodGuardStoreSnapshot>(() =>
    citizenClient.getSnapshot()
  );

  useEffect(() => {
    const unsubscribe = citizenClient.subscribe((next) => {
      setSnapshot(next);
    });
    void citizenClient.refresh();
    if (citizenClient.isAuthenticated()) {
      citizenClient.connectRealtime();
    }
    return () => {
      unsubscribe();
      citizenClient.disconnectRealtime();
    };
  }, []);

  return snapshot;
}
