import { createFloodGuardClient } from '@floodguard/shared';

export const authorityClient = createFloodGuardClient({
  mode: import.meta.env.VITE_USE_MOCK === 'true' ? 'mock' : 'api',
  baseUrl: import.meta.env.VITE_API_URL || 'http://localhost:8000',
  storagePrefix: 'fg_authority',
});
