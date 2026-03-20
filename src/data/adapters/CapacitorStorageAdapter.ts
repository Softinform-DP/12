import { Preferences } from '@capacitor/preferences';
import type { StorageAdapter } from './StorageAdapter';

/**
 * Capacitor-backed storage adapter using @capacitor/preferences.
 * Used automatically when running inside a native Capacitor app.
 */
export class CapacitorStorageAdapter implements StorageAdapter {
  async get(key: string): Promise<string | null> {
    const result = await Preferences.get({ key });
    return result.value;
  }

  async set(key: string, value: string): Promise<void> {
    await Preferences.set({ key, value });
  }

  async remove(key: string): Promise<void> {
    await Preferences.remove({ key });
  }

  async keys(): Promise<string[]> {
    const result = await Preferences.keys();
    return result.keys;
  }

  async clear(): Promise<void> {
    await Preferences.clear();
  }
}
