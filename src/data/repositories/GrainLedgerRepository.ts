import { v4 as uuid } from 'uuid';
import type { StorageAdapter } from '../adapters/StorageAdapter';
import type { GrainOperation } from '../../domain/interfaces/types';

const COLLECTION_KEY = 'grain_ledger';
const ARCHIVE_KEY = 'grain_ledger_archive';

export class GrainLedgerRepository {
  constructor(private readonly storage: StorageAdapter) {}

  async findAll(): Promise<GrainOperation[]> {
    const raw = await this.storage.get(COLLECTION_KEY);
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed.filter(
        (o: unknown): o is GrainOperation =>
          o != null &&
          typeof o === 'object' &&
          typeof (o as GrainOperation).id === 'string' &&
          typeof (o as GrainOperation).type === 'string' &&
          typeof (o as GrainOperation).elevatorId === 'string'
      );
    } catch {
      return [];
    }
  }

  async findByElevator(elevatorId: string): Promise<GrainOperation[]> {
    const all = await this.findAll();
    return all.filter(o => o.elevatorId === elevatorId);
  }

  async save(
    operation: Omit<GrainOperation, 'id' | 'createdAt'>
  ): Promise<GrainOperation> {
    const all = await this.findAll();
    const record: GrainOperation = {
      ...operation,
      id: uuid(),
      createdAt: new Date().toISOString(),
    };
    all.push(record);
    await this.storage.set(COLLECTION_KEY, JSON.stringify(all));
    return record;
  }

  async update(id: string, data: Partial<Omit<GrainOperation, 'id' | 'createdAt'>>): Promise<GrainOperation | null> {
    const all = await this.findAll();
    const idx = all.findIndex(o => o.id === id);
    if (idx === -1) return null;
    all[idx] = { ...all[idx], ...data };
    await this.storage.set(COLLECTION_KEY, JSON.stringify(all));
    return all[idx];
  }

  async delete(id: string): Promise<boolean> {
    const all = await this.findAll();
    const filtered = all.filter(o => o.id !== id);
    if (filtered.length === all.length) return false;
    await this.storage.set(COLLECTION_KEY, JSON.stringify(filtered));
    return true;
  }

  async clear(): Promise<void> {
    await this.storage.set(COLLECTION_KEY, JSON.stringify([]));
  }

  /** Get archived balance keys with cutoff dates (key → sorted array of archivedAt ISO dates) */
  async getArchivedKeys(): Promise<Map<string, string[]>> {
    const raw = await this.storage.get(ARCHIVE_KEY);
    if (!raw) return new Map();
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const map = new Map<string, string[]>();
        for (const [key, val] of Object.entries(parsed)) {
          // v3 format: { key: [date1, date2, ...] }
          if (Array.isArray(val)) {
            const dates = (val as string[]).filter(v => typeof v === 'string').sort();
            if (dates.length > 0) map.set(key, dates);
          }
          // v2 format: { key: date } — migrate to array
          else if (typeof val === 'string') {
            map.set(key, [val]);
          }
        }
        return map;
      }
      // v1 format: string[] — migrate with a very old cutoff date
      if (Array.isArray(parsed)) {
        const map = new Map<string, string[]>();
        for (const k of parsed) {
          if (typeof k === 'string') map.set(k, ['2000-01-01T00:00:00.000Z']);
        }
        return map;
      }
      return new Map();
    } catch {
      return new Map();
    }
  }

  async setArchivedKeys(keys: Map<string, string[]>): Promise<void> {
    const obj: Record<string, string[]> = {};
    for (const [key, dates] of keys) obj[key] = dates;
    await this.storage.set(ARCHIVE_KEY, JSON.stringify(obj));
  }
}
