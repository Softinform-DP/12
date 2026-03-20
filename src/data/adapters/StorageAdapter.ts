/**
 * Abstract storage adapter.
 * Allows swapping between localStorage (web), Capacitor Preferences (mobile),
 * or any other key-value storage without changing business logic.
 */
export interface StorageAdapter {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
  keys(): Promise<string[]>;
  clear(): Promise<void>;
}
