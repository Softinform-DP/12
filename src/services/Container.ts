import type { StorageAdapter } from '../data/adapters/StorageAdapter';
import { LocalStorageAdapter } from '../data/adapters/LocalStorageAdapter';
import { CapacitorStorageAdapter } from '../data/adapters/CapacitorStorageAdapter';
import { ElevatorRepository } from '../data/repositories/ElevatorRepository';
import { CalculationHistoryRepository } from '../data/repositories/CalculationHistoryRepository';
import { CultureRepository } from '../data/repositories/CultureRepository';
import { GrainLedgerRepository } from '../data/repositories/GrainLedgerRepository';
import { MigrationRunner } from '../data/migration/MigrationRunner';
import { allMigrations } from '../data/migration/migrations';
import { EventBus, eventBus } from './EventBus';

/**
 * Simple dependency injection container.
 * Provides singletons of all services.
 */
class Container {
  private _storage: StorageAdapter | null = null;
  private _elevatorRepo: ElevatorRepository | null = null;
  private _historyRepo: CalculationHistoryRepository | null = null;
  private _cultureRepo: CultureRepository | null = null;
  private _ledgerRepo: GrainLedgerRepository | null = null;
  private _initialized = false;

  get storage(): StorageAdapter {
    if (!this._storage) {
      this._storage = 'Capacitor' in window
        ? new CapacitorStorageAdapter()
        : new LocalStorageAdapter();
    }
    return this._storage;
  }

  /** Override storage adapter (e.g., for testing or Capacitor) */
  setStorage(adapter: StorageAdapter): void {
    this._storage = adapter;
    this._elevatorRepo = null;
    this._historyRepo = null;
    this._cultureRepo = null;
    this._ledgerRepo = null;
    this._initialized = false;
  }

  get elevatorRepository(): ElevatorRepository {
    if (!this._elevatorRepo) {
      this._elevatorRepo = new ElevatorRepository(this.storage);
    }
    return this._elevatorRepo;
  }

  get historyRepository(): CalculationHistoryRepository {
    if (!this._historyRepo) {
      this._historyRepo = new CalculationHistoryRepository(this.storage);
    }
    return this._historyRepo;
  }

  get cultureRepository(): CultureRepository {
    if (!this._cultureRepo) {
      this._cultureRepo = new CultureRepository(this.storage);
    }
    return this._cultureRepo;
  }

  get grainLedgerRepository(): GrainLedgerRepository {
    if (!this._ledgerRepo) {
      this._ledgerRepo = new GrainLedgerRepository(this.storage);
    }
    return this._ledgerRepo;
  }

  get eventBus(): EventBus {
    return eventBus;
  }

  /** Run migrations and initialize app data */
  async initialize(): Promise<void> {
    if (this._initialized) return;

    const runner = new MigrationRunner(this.storage);
    for (const migration of allMigrations) {
      runner.register(migration);
    }
    await runner.run();

    this._initialized = true;
  }
}

export const container = new Container();
