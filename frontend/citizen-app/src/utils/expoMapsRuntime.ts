import { requireOptionalNativeModule } from 'expo-modules-core';

export interface ExpoMapsRuntime {
  AppleMaps: any;
  GoogleMaps: any;
}

let cachedExpoMaps: ExpoMapsRuntime | null | undefined;

/**
 * Resolve `expo-maps` only when the native `ExpoMaps` module is compiled into the binary
 * (Development Build / standalone APK). Prevents startup crashes inside stock Expo Go.
 */
export function getExpoMapsRuntime(): ExpoMapsRuntime | null {
  if (cachedExpoMaps !== undefined) return cachedExpoMaps;
  try {
    const nativeMod = requireOptionalNativeModule('ExpoMaps');
    if (!nativeMod) {
      cachedExpoMaps = null;
      return null;
    }
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const mod = require('expo-maps');
    if (mod?.GoogleMaps?.View || mod?.AppleMaps?.View) {
      cachedExpoMaps = {
        AppleMaps: mod.AppleMaps,
        GoogleMaps: mod.GoogleMaps,
      };
      return cachedExpoMaps;
    }
  } catch {
    // ExpoMaps native binary unavailable in current runtime (e.g., stock Expo Go)
  }
  cachedExpoMaps = null;
  return null;
}
