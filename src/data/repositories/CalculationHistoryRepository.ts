import { v4 as uuid } from 'uuid';
import type { StorageAdapter } from '../adapters/StorageAdapter';
import type { CalculationRecord, CalculationInput, CalculationResult } from '../../domain/interfaces/types';

const COLLECTION_KEY = 'calculations';
const MAX_RECORDS = 500;

/**
 * Repository for calculation history.
 * Automatically limits to MAX_RECORDS, removing oldest first.
 */
export class CalculationHistoryRepository {
  constructor(private readonly storage: StorageAdapter) {}

  async findAll(): Promise<CalculationRecord[]> {
    const raw = await this.storage.get(COLLECTION_KEY);
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed.filter(
        (r: unknown): r is CalculationRecord =>
          r != null &&
          typeof r === 'object' &&
          typeof (r as CalculationRecord).id === 'string' &&
          typeof (r as CalculationRecord).createdAt === 'string' &&
          typeof (r as CalculationRecord).input === 'object' &&
          typeof (r as CalculationRecord).result === 'object'
      );
    } catch {
      return [];
    }
  }

  async findById(id: string): Promise<CalculationRecord | null> {
    const all = await this.findAll();
    return all.find(r => r.id === id) ?? null;
  }

  async findByElevator(elevatorId: string): Promise<CalculationRecord[]> {
    const all = await this.findAll();
    return all.filter(r => r.elevatorId === elevatorId);
  }

  async save(params: {
    elevatorId: string | null;
    elevatorName: string;
    input: CalculationInput;
    result: CalculationResult;
    note?: string;
  }): Promise<CalculationRecord> {
    const all = await this.findAll();

    const record: CalculationRecord = {
      id: uuid(),
      elevatorId: params.elevatorId,
      elevatorName: params.elevatorName,
      input: params.input,
      result: params.result,
      note: params.note ?? '',
      createdAt: new Date().toISOString(),
    };

    all.unshift(record);

    // Trim to max records
    if (all.length > MAX_RECORDS) {
      all.length = MAX_RECORDS;
    }

    await this.storage.set(COLLECTION_KEY, JSON.stringify(all));
    return record;
  }

  async delete(id: string): Promise<boolean> {
    const all = await this.findAll();
    const filtered = all.filter(r => r.id !== id);
    if (filtered.length === all.length) return false;

    await this.storage.set(COLLECTION_KEY, JSON.stringify(filtered));
    return true;
  }

  async deleteAll(): Promise<void> {
    await this.storage.set(COLLECTION_KEY, JSON.stringify([]));
  }

  async count(): Promise<number> {
    const all = await this.findAll();
    return all.length;
  }
}
