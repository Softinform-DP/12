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

  /** Get set of archived balance keys (elevatorId::cultureName) */
  async getArchivedKeys(): Promise<Set<string>> {
    const raw = await this.storage.get(ARCHIVE_KEY);
    if (!raw) return new Set();
    try {
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return new Set();
      return new Set(parsed.filter((k: unknown) => typeof k === 'string'));
    } catch {
      return new Set();
    }
  }

  async setArchivedKeys(keys: Set<string>): Promise<void> {
    await this.storage.set(ARCHIVE_KEY, JSON.stringify([...keys]));
  }
}
