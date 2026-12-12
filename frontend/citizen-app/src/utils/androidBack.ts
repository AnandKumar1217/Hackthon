import { useEffect, useRef } from 'react';
import { BackHandler, Platform } from 'react-native';

/**
 * Registers an Android hardware/gesture Back listener while mounted.
 * Listeners invoke in LIFO order (most recently mounted screen runs first).
 * Return `true` when the press was handled; return `false` to bubble upward.
 */
export function useAndroidBackHandler(handler: () => boolean) {
  const handlerRef = useRef(handler);
  handlerRef.current = handler;

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () =>
      handlerRef.current(),
    );
    return () => sub.remove();
  }, []);
}
