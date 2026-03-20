import type { StorageAdapter } from './StorageAdapter';

/**
 * Web localStorage adapter.
 * Used for development and web version.
 */
export class LocalStorageAdapter implements StorageAdapter {
  private readonly prefix: string;

  constructor(prefix = 'graincheck_') {
    this.prefix = prefix;
  }

  async get(key: string): Promise<string | null> {
    try {
      return localStorage.getItem(this.prefix + key);
    } catch {
      return null;
    }
  }

  async set(key: string, value: string): Promise<void> {
    try {
      localStorage.setItem(this.prefix + key, value);
    } catch (e) {
      if (e instanceof DOMException && e.name === 'QuotaExceededError') {
        throw new Error('Storage quota exceeded');
      }
      // SecurityError in private browsing — silently ignore
    }
  }

  async remove(key: string): Promise<void> {
    try {
      localStorage.removeItem(this.prefix + key);
    } catch {
      // SecurityError (private browsing)
    }
  }

  async keys(): Promise<string[]> {
    const result: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith(this.prefix)) {
        result.push(key.slice(this.prefix.length));
      }
    }
    return result;
  }

  async clear(): Promise<void> {
    const keysToRemove = await this.keys();
    for (const key of keysToRemove) {
      localStorage.removeItem(this.prefix + key);
    }
  }
}
