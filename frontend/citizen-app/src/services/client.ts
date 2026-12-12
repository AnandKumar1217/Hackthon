import { NativeModules, Platform } from 'react-native';
import { createFloodGuardClient } from '@floodguard/shared';
import { citizenStorage } from '../utils/persistentStorage';

function resolveBaseUrl(): string {
  const envUrl = process.env.EXPO_PUBLIC_API_URL?.trim();
  if (envUrl) {
    return envUrl;
  }

  // Web browser: match active host (e.g. http://localhost:8082 -> http://localhost:8000)
  if (typeof window !== 'undefined' && window.location?.hostname) {
    return `${window.location.protocol}//${window.location.hostname}:8000`;
  }

  // React Native / Expo Go: derive PC LAN IP from Metro bundle scriptURL so physical phones
  // on the same Wi-Fi connect to the PC backend automatically instead of emulator 10.0.2.2
  if (process.env.NODE_ENV !== 'production') {
    const sourceCode = NativeModules?.SourceCode;
    const scriptUrl: string | undefined =
      sourceCode?.getConstants?.()?.scriptURL ?? sourceCode?.scriptURL;
    const match = scriptUrl?.match(/^https?:\/\/([^/:]+)/i);
    const metroHost = match?.[1];
    if (metroHost && metroHost !== 'localhost' && metroHost !== '127.0.0.1') {
      return `http://${metroHost}:8000`;
    }
    return Platform.OS === 'android' ? 'http://10.0.2.2:8000' : 'http://localhost:8000';
  }

  return '';
}

const baseUrl = resolveBaseUrl();

export const citizenClient = createFloodGuardClient({
  mode: process.env.EXPO_PUBLIC_USE_MOCK === 'true' ? 'mock' : 'api',
  baseUrl,
  storagePrefix: 'fg_citizen',
  storage: citizenStorage,
});
