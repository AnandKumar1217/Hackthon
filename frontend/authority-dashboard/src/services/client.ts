import { createFloodGuardClient } from '@floodguard/shared';

const baseUrl =
  import.meta.env.VITE_API_URL ||
  (import.meta.env.DEV && typeof window !== 'undefined'
    ? `${window.location.protocol}//${window.location.hostname}:8000`
    : '');

export const authorityClient = createFloodGuardClient({
  mode: import.meta.env.VITE_USE_MOCK === 'true' ? 'mock' : 'api',
  baseUrl,
  storagePrefix: 'fg_authority',
});
