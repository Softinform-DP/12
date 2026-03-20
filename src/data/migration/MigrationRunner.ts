import type { StorageAdapter } from '../adapters/StorageAdapter';

export interface Migration {
  version: number;
  description: string;
  up(storage: StorageAdapter): Promise<void>;
}

const VERSION_KEY = 'schema_version';

/**
 * Runs sequential data migrations on app launch.
 * Each migration has a version number — only pending ones execute.
 */
export class MigrationRunner {
  private migrations: Migration[] = [];

  constructor(private readonly storage: StorageAdapter) {}

  register(migration: Migration): this {
    this.migrations.push(migration);
    this.migrations.sort((a, b) => a.version - b.version);
    return this;
  }

  async getCurrentVersion(): Promise<number> {
    const raw = await this.storage.get(VERSION_KEY);
    if (!raw) return 0;
    const parsed = parseInt(raw, 10);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
  }

  async run(): Promise<{ from: number; to: number; applied: number }> {
    const currentVersion = await this.getCurrentVersion();
    const pending = this.migrations.filter(m => m.version > currentVersion);

    let applied = 0;
    for (const migration of pending) {
      try {
        await migration.up(this.storage);
        await this.storage.set(VERSION_KEY, String(migration.version));
        applied++;
      } catch (error) {
        throw new Error(
          `Migration "${migration.description}" (v${migration.version}) failed: ${error}`
        );
      }
    }

    const finalVersion = await this.getCurrentVersion();
    return { from: currentVersion, to: finalVersion, applied };
  }
}
