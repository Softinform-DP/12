/**
 * Test helper: initializes Pinia + Container with in-memory storage
 * so Pinia stores can be unit-tested without touching real LocalStorage
 * or Capacitor Preferences.
 *
 * Usage in a test file:
 *   import { setupTestEnv } from '../helpers/setupStores';
 *   beforeEach(async () => { await setupTestEnv(); });
 */
import { createPinia, setActivePinia } from 'pinia';
import { container } from '../../services/Container';
import { MemoryStorageAdapter } from '../../data/adapters/MemoryStorageAdapter';

export async function setupTestEnv(): Promise<void> {
  // Fresh Pinia for every test (so stores are isolated)
  setActivePinia(createPinia());
  // Fresh in-memory storage so each test sees an empty data layer
  container.setStorage(new MemoryStorageAdapter());
  await container.initialize();
}
