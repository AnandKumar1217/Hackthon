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

    const syncIfAuthed = () => {
      if (authorityClient.isAuthenticated()) {
        void authorityClient.refresh();
      }
    };

    const timer = window.setInterval(syncIfAuthed, 15000);
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        syncIfAuthed();
      }
    };
    window.addEventListener('focus', syncIfAuthed);
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', syncIfAuthed);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      unsubscribe();
      authorityClient.disconnectRealtime();
    };
  }, []);

  return snapshot;
}
