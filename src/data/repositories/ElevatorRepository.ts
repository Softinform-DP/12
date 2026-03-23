import { v4 as uuid } from 'uuid';
import type { StorageAdapter } from '../adapters/StorageAdapter';
import type { ElevatorProfile, ElevatorRates, CulturePriceEntry } from '../../domain/interfaces/types';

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

  private ratesChanged(existing: ElevatorProfile, updates: Partial<Omit<ElevatorProfile, 'id' | 'createdAt'>>): boolean {
    if (updates.rates) {
      const a = existing.rates;
      const b = updates.rates;
      if (a.loadingRate !== b.loadingRate || a.dryingRate !== b.dryingRate ||
        a.cleaningRate !== b.cleaningRate || a.storageRate !== b.storageRate ||
        a.unloadingRate !== b.unloadingRate) return true;
    }
    if (updates.logisticsRate !== undefined && updates.logisticsRate !== (existing.logisticsRate ?? 0)) return true;
    if (updates.additionalCosts !== undefined && updates.additionalCosts !== (existing.additionalCosts ?? 0)) return true;
    if (updates.cultureRates !== undefined) {
      const oldCR = JSON.stringify(existing.cultureRates ?? {});
      const newCR = JSON.stringify(updates.cultureRates ?? {});
      if (oldCR !== newCR) return true;
    }
    return false;
  }

  async update(id: string, updates: Partial<Omit<ElevatorProfile, 'id' | 'createdAt'>>): Promise<ElevatorProfile | null> {
    const all = await this.findAll();
    const index = all.findIndex(e => e.id === id);
    if (index === -1) return null;

    const existing = all[index];

    // If rates changed, push old rates to history
    if (this.ratesChanged(existing, updates)) {
      const history = existing.ratesHistory ?? [];
      history.push({
        rates: { ...existing.rates },
        logisticsRate: existing.logisticsRate ?? 0,
        additionalCosts: existing.additionalCosts ?? 0,
        cultureRates: existing.cultureRates ? JSON.parse(JSON.stringify(existing.cultureRates)) : undefined,
        changedAt: existing.updatedAt,
      });
      updates = { ...updates, ratesHistory: history };
    }

    // Track culture price changes
    if (updates.culturePrices) {
      const oldPrices = existing.culturePrices ?? {};
      const newPrices = updates.culturePrices;
      const priceHistory = existing.culturePriceHistory ? JSON.parse(JSON.stringify(existing.culturePriceHistory)) as Record<string, CulturePriceEntry[]> : {} as Record<string, CulturePriceEntry[]>;
      const now = new Date().toISOString();
      for (const [cId, newPrice] of Object.entries(newPrices)) {
        if (newPrice > 0 && newPrice !== (oldPrices[cId] ?? 0)) {
          if (!priceHistory[cId]) priceHistory[cId] = [];
          priceHistory[cId].push({ price: newPrice, date: now });
        }
      }
      if (Object.keys(priceHistory).length > 0) {
        updates = { ...updates, culturePriceHistory: priceHistory };
      }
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
