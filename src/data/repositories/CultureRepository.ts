import { v4 as uuid } from 'uuid';
import type { StorageAdapter } from '../adapters/StorageAdapter';
import type { Culture, CulturePriceEntry } from '../../domain/interfaces/types';

const COLLECTION_KEY = 'cultures';

export class CultureRepository {
  constructor(private readonly storage: StorageAdapter) {}

  /** Active cultures only by default. Pass includeArchived to see all. */
  async findAll(opts: { includeArchived?: boolean } = {}): Promise<Culture[]> {
    const all = await this.findAllRaw();
    return opts.includeArchived ? all : all.filter(c => !c.archived);
  }

  private async findAllRaw(): Promise<Culture[]> {
    const raw = await this.storage.get(COLLECTION_KEY);
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed.filter(
        (c: unknown): c is Culture =>
          c != null &&
          typeof c === 'object' &&
          typeof (c as Culture).id === 'string' &&
          typeof (c as Culture).name === 'string' &&
          Array.isArray((c as Culture).prices)
      ).map(c => ({
        ...c,
        baseHumidity: c.baseHumidity ?? 0,
        baseMixin: c.baseMixin ?? 0,
      }));
    } catch {
      return [];
    }
  }

  /** Resolve by id regardless of archived state — for orphan refs in history. */
  async findById(id: string): Promise<Culture | null> {
    const all = await this.findAllRaw();
    return all.find(c => c.id === id) ?? null;
  }

  async findArchived(): Promise<Culture[]> {
    const all = await this.findAllRaw();
    return all.filter(c => c.archived === true);
  }

  async save(name: string, price: number, date?: string, baseHumidity = 0, baseMixin = 0): Promise<Culture> {
    const all = await this.findAllRaw();
    const culture: Culture = {
      id: uuid(),
      name: name.trim(),
      baseHumidity,
      baseMixin,
      prices: [{ price, date: date || new Date().toISOString().slice(0, 10) }],
    };
    all.push(culture);
    await this.storage.set(COLLECTION_KEY, JSON.stringify(all));
    return culture;
  }

  async rename(id: string, name: string): Promise<Culture | null> {
    const all = await this.findAllRaw();
    const culture = all.find(c => c.id === id);
    if (!culture) return null;
    culture.name = name.trim();
    await this.storage.set(COLLECTION_KEY, JSON.stringify(all));
    return culture;
  }

  async addPrice(id: string, price: number, date?: string): Promise<Culture | null> {
    const all = await this.findAllRaw();
    const culture = all.find(c => c.id === id);
    if (!culture) return null;
    // Skip if last price is identical (no different price in between)
    if (culture.prices.length > 0 && culture.prices[culture.prices.length - 1].price === price) {
      return culture;
    }

    const entry: CulturePriceEntry = {
      price,
      date: date || new Date().toISOString().slice(0, 10),
    };
    culture.prices.push(entry);
    culture.prices.sort((a, b) => a.date.localeCompare(b.date));
    await this.storage.set(COLLECTION_KEY, JSON.stringify(all));
    return culture;
  }

  async updateBaseIndicators(id: string, baseHumidity: number, baseMixin: number): Promise<Culture | null> {
    const all = await this.findAllRaw();
    const culture = all.find(c => c.id === id);
    if (!culture) return null;
    culture.baseHumidity = baseHumidity;
    culture.baseMixin = baseMixin;
    await this.storage.set(COLLECTION_KEY, JSON.stringify(all));
    return culture;
  }

  /**
   * Soft-delete a culture: marks it as archived but keeps the record
   * intact so dependent history/ledger entries continue to work and can
   * be restored later. Use purge() for permanent deletion.
   */
  async delete(id: string): Promise<boolean> {
    const all = await this.findAllRaw();
    const idx = all.findIndex(c => c.id === id);
    if (idx === -1) return false;
    if (all[idx].archived) return true; // idempotent
    all[idx] = {
      ...all[idx],
      archived: true,
      archivedAt: new Date().toISOString(),
    };
    await this.storage.set(COLLECTION_KEY, JSON.stringify(all));
    return true;
  }

  async restore(id: string): Promise<Culture | null> {
    const all = await this.findAllRaw();
    const idx = all.findIndex(c => c.id === id);
    if (idx === -1) return null;
    all[idx] = { ...all[idx], archived: false, archivedAt: undefined };
    await this.storage.set(COLLECTION_KEY, JSON.stringify(all));
    return all[idx];
  }

  /** HARD delete — permanently removes the culture record. */
  async purge(id: string): Promise<boolean> {
    const all = await this.findAllRaw();
    const filtered = all.filter(c => c.id !== id);
    if (filtered.length === all.length) return false;
    await this.storage.set(COLLECTION_KEY, JSON.stringify(filtered));
    return true;
  }

  async count(): Promise<number> {
    const all = await this.findAll();
    return all.length;
  }
}
