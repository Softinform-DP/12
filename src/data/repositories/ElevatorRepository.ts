import { v4 as uuid } from 'uuid';
import type { StorageAdapter } from '../adapters/StorageAdapter';
import type { ElevatorProfile, ElevatorRates } from '../../domain/interfaces/types';

const COLLECTION_KEY = 'elevators';

/**
 * Repository for elevator profiles.
 * Stores as a JSON array under a single key.
 */
export class ElevatorRepository {
  constructor(private readonly storage: StorageAdapter) {}

  async findAll(): Promise<ElevatorProfile[]> {
    const raw = await this.storage.get(COLLECTION_KEY);
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed.filter(
        (e: unknown): e is ElevatorProfile =>
          e != null &&
          typeof e === 'object' &&
          typeof (e as ElevatorProfile).id === 'string' &&
          typeof (e as ElevatorProfile).name === 'string' &&
          typeof (e as ElevatorProfile).rates === 'object'
      );
    } catch {
      return [];
    }
  }

  async findById(id: string): Promise<ElevatorProfile | null> {
    const all = await this.findAll();
    return all.find(e => e.id === id) ?? null;
  }

  async save(profile: Omit<ElevatorProfile, 'id' | 'createdAt' | 'updatedAt'>): Promise<ElevatorProfile> {
    const all = await this.findAll();
    const now = new Date().toISOString();

    const elevator: ElevatorProfile = {
      ...profile,
      id: uuid(),
      createdAt: now,
      updatedAt: now,
    };

    all.push(elevator);
    await this.storage.set(COLLECTION_KEY, JSON.stringify(all));
    return elevator;
  }

  private ratesChanged(a: ElevatorRates, b: ElevatorRates): boolean {
    return a.loadingRate !== b.loadingRate || a.dryingRate !== b.dryingRate ||
      a.cleaningRate !== b.cleaningRate || a.storageRate !== b.storageRate ||
      a.unloadingRate !== b.unloadingRate;
  }

  async update(id: string, updates: Partial<Omit<ElevatorProfile, 'id' | 'createdAt'>>): Promise<ElevatorProfile | null> {
    const all = await this.findAll();
    const index = all.findIndex(e => e.id === id);
    if (index === -1) return null;

    const existing = all[index];

    // If rates changed, push old rates to history
    if (updates.rates && this.ratesChanged(existing.rates, updates.rates)) {
      const history = existing.ratesHistory ?? [];
      history.push({ rates: { ...existing.rates }, changedAt: existing.updatedAt });
      updates = { ...updates, ratesHistory: history };
    }

    all[index] = {
      ...existing,
      ...updates,
      updatedAt: new Date().toISOString(),
    };

    await this.storage.set(COLLECTION_KEY, JSON.stringify(all));
    return all[index];
  }

  async delete(id: string): Promise<boolean> {
    const all = await this.findAll();
    const filtered = all.filter(e => e.id !== id);
    if (filtered.length === all.length) return false;

    await this.storage.set(COLLECTION_KEY, JSON.stringify(filtered));
    return true;
  }

  async count(): Promise<number> {
    const all = await this.findAll();
    return all.length;
  }
}
