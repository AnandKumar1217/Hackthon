import type { SyncStorageAdapter } from '@floodguard/shared';
import { requireOptionalNativeModule } from 'expo-modules-core';

interface ExpoFsRuntime {
  File: new (...uris: any[]) => {
    exists: boolean;
    textSync(): string;
    writeSync(content: string): void;
    delete(): void;
  };
  Paths: {
    document: any;
  };
}

let cachedFs: ExpoFsRuntime | null | undefined;
const memoryFallback = new Map<string, string>();

function getExpoFileSystem(): ExpoFsRuntime | null {
  if (cachedFs !== undefined) return cachedFs;
  try {
    const nativeMod = requireOptionalNativeModule('FileSystem');
    if (!nativeMod) {
      cachedFs = null;
      return null;
    }
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const mod = require('expo-file-system');
    if (mod?.File && mod?.Paths?.document) {
      cachedFs = { File: mod.File, Paths: mod.Paths };
      return cachedFs;
    }
  } catch {
    // Ignore when FileSystem native module is absent
  }
  cachedFs = null;
  return null;
}

function toSafeFilename(key: string): string {
  return `${key.replace(/[^a-zA-Z0-9_-]/g, '_')}.json`;
}

/**
 * Synchronous persistent storage adapter across Web (`window.localStorage`)
 * and native Android/iOS (`expo-file-system` inside permanent `Paths.document`).
 * Ensures signed-in citizen sessions survive reloads, closes, and app restarts.
 */
export const citizenStorage: SyncStorageAdapter = {
  getItem(key: string): string | null {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        return window.localStorage.getItem(key);
      }
      const fs = getExpoFileSystem();
      if (fs) {
        const file = new fs.File(fs.Paths.document, toSafeFilename(key));
        if (file.exists) {
          const text = file.textSync();
          memoryFallback.set(key, text);
          return text;
        }
        return null;
      }
    } catch {
      // Fallback to in-memory cache
    }
    return memoryFallback.get(key) ?? null;
  },

  setItem(key: string, value: string): void {
    memoryFallback.set(key, value);
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(key, value);
        return;
      }
      const fs = getExpoFileSystem();
      if (fs) {
        const file = new fs.File(fs.Paths.document, toSafeFilename(key));
        file.writeSync(value);
      }
    } catch {
      // Ignore storage write errors cleanly
    }
  },

  removeItem(key: string): void {
    memoryFallback.delete(key);
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.removeItem(key);
        return;
      }
      const fs = getExpoFileSystem();
      if (fs) {
        const file = new fs.File(fs.Paths.document, toSafeFilename(key));
        if (file.exists) {
          file.delete();
        }
      }
    } catch {
      // Ignore storage delete errors cleanly
    }
  },
};
