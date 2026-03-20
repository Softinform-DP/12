import type { Migration } from './MigrationRunner';

/**
 * Migration v1: Initial schema.
 * Ensures collections exist as empty arrays.
 */
export const migration001: Migration = {
  version: 1,
  description: 'Initialize collections',
  async up(storage) {
    const elevators = await storage.get('elevators');
    if (!elevators) {
      await storage.set('elevators', '[]');
    }
    const calculations = await storage.get('calculations');
    if (!calculations) {
      await storage.set('calculations', '[]');
    }
    const settings = await storage.get('settings');
    if (!settings) {
      await storage.set('settings', JSON.stringify({
        country: 'UA',
        language: 'uk',
        theme: 'auto',
      }));
    }
  },
};

export const allMigrations: Migration[] = [
  migration001,
];
