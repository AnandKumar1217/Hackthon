import { useEffect, useState } from 'react';
import { floodGuardService, type FloodGuardStoreSnapshot } from '@floodguard/shared';

export function useFloodGuardStore(): FloodGuardStoreSnapshot {
  const [snapshot, setSnapshot] = useState<FloodGuardStoreSnapshot>(() =>
    floodGuardService.getSnapshot()
  );

  useEffect(() => {
    const unsubscribe = floodGuardService.subscribe((next) => {
      setSnapshot(next);
    });
    // Poll dev sync bridge gently so Citizen App reports appear automatically
    void floodGuardService.syncFromRemoteBridge();
    const timer = window.setInterval(() => {
      void floodGuardService.syncFromRemoteBridge();
    }, 2500);
    return () => {
      unsubscribe();
      window.clearInterval(timer);
    };
  }, []);

  return snapshot;
}
