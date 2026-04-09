import { describe, it, expect, beforeEach } from 'vitest';
import { MemoryStorageAdapter } from '../../data/adapters/MemoryStorageAdapter';
import { ElevatorRepository } from '../../data/repositories/ElevatorRepository';
import { CalculationHistoryRepository } from '../../data/repositories/CalculationHistoryRepository';
import { ProcessingOrder, TonnePercentMethod, StorageBasis } from '../../domain/interfaces/types';

describe('ElevatorRepository', () => {
  let storage: MemoryStorageAdapter;
  let repo: ElevatorRepository;

  beforeEach(() => {
    storage = new MemoryStorageAdapter();
    repo = new ElevatorRepository(storage);
  });

  it('saves and retrieves elevator', async () => {
    const saved = await repo.save({
      name: 'Test Elevator',
      country: 'UA',
      baseHumidity: 14,
      baseMixin: 1,
      processingOrder: ProcessingOrder.Independent,
      tonnePercentMethod: TonnePercentMethod.Duval,
      storageBasis: StorageBasis.CreditedWeight,
      rates: { loadingRate: 50, dryingRate: 30, cleaningRate: 25, storageRate: 2, unloadingRate: 40 },
    });

    expect(saved.id).toBeTruthy();
    expect(saved.name).toBe('Test Elevator');

    const found = await repo.findById(saved.id);
    expect(found).not.toBeNull();
    expect(found!.name).toBe('Test Elevator');
  });

  it('returns all elevators', async () => {
    await repo.save({ name: 'A', country: 'UA', baseHumidity: 14, baseMixin: 1, processingOrder: ProcessingOrder.Independent, tonnePercentMethod: TonnePercentMethod.Duval, storageBasis: StorageBasis.CreditedWeight, rates: { loadingRate: 0, dryingRate: 0, cleaningRate: 0, storageRate: 0, unloadingRate: 0 } });
    await repo.save({ name: 'B', country: 'KZ', baseHumidity: 13, baseMixin: 2, processingOrder: ProcessingOrder.Independent, tonnePercentMethod: TonnePercentMethod.Duval, storageBasis: StorageBasis.CreditedWeight, rates: { loadingRate: 0, dryingRate: 0, cleaningRate: 0, storageRate: 0, unloadingRate: 0 } });

    const all = await repo.findAll();
    expect(all).toHaveLength(2);
  });

  it('updates elevator', async () => {
    const saved = await repo.save({ name: 'Old', country: 'UA', baseHumidity: 14, baseMixin: 1, processingOrder: ProcessingOrder.Independent, tonnePercentMethod: TonnePercentMethod.Duval, storageBasis: StorageBasis.CreditedWeight, rates: { loadingRate: 0, dryingRate: 0, cleaningRate: 0, storageRate: 0, unloadingRate: 0 } });
    const updated = await repo.update(saved.id, { name: 'New' });
    expect(updated!.name).toBe('New');
  });

  it('soft-deletes elevator: hidden from findAll, still resolvable by findById', async () => {
    const saved = await repo.save({ name: 'Delete me', country: 'UA', baseHumidity: 14, baseMixin: 1, processingOrder: ProcessingOrder.Independent, tonnePercentMethod: TonnePercentMethod.Duval, storageBasis: StorageBasis.CreditedWeight, rates: { loadingRate: 0, dryingRate: 0, cleaningRate: 0, storageRate: 0, unloadingRate: 0 } });
    expect(await repo.delete(saved.id)).toBe(true);
    // Hidden from default list (selectors won't see it)
    expect((await repo.findAll()).find(e => e.id === saved.id)).toBeUndefined();
    // But still resolvable by id — critical so dependent history/ledger
    // records can still display the elevator name.
    const found = await repo.findById(saved.id);
    expect(found).not.toBeNull();
    expect(found!.archived).toBe(true);
    expect(found!.archivedAt).toBeTruthy();
  });

  it('restore() un-archives the elevator', async () => {
    const saved = await repo.save({ name: 'Restore me', country: 'UA', baseHumidity: 14, baseMixin: 1, processingOrder: ProcessingOrder.Independent, tonnePercentMethod: TonnePercentMethod.Duval, storageBasis: StorageBasis.CreditedWeight, rates: { loadingRate: 0, dryingRate: 0, cleaningRate: 0, storageRate: 0, unloadingRate: 0 } });
    await repo.delete(saved.id);
    const restored = await repo.restore(saved.id);
    expect(restored).not.toBeNull();
    expect(restored!.archived).toBe(false);
    expect((await repo.findAll()).find(e => e.id === saved.id)).toBeTruthy();
  });

  it('purge() permanently removes the elevator', async () => {
    const saved = await repo.save({ name: 'Purge me', country: 'UA', baseHumidity: 14, baseMixin: 1, processingOrder: ProcessingOrder.Independent, tonnePercentMethod: TonnePercentMethod.Duval, storageBasis: StorageBasis.CreditedWeight, rates: { loadingRate: 0, dryingRate: 0, cleaningRate: 0, storageRate: 0, unloadingRate: 0 } });
    expect(await repo.purge(saved.id)).toBe(true);
    expect(await repo.findById(saved.id)).toBeNull();
  });

  it('findAll({includeArchived:true}) returns both active and archived', async () => {
    await repo.save({ name: 'Active', country: 'UA', baseHumidity: 14, baseMixin: 1, processingOrder: ProcessingOrder.Independent, tonnePercentMethod: TonnePercentMethod.Duval, storageBasis: StorageBasis.CreditedWeight, rates: { loadingRate: 0, dryingRate: 0, cleaningRate: 0, storageRate: 0, unloadingRate: 0 } });
    const b = await repo.save({ name: 'Archived', country: 'UA', baseHumidity: 14, baseMixin: 1, processingOrder: ProcessingOrder.Independent, tonnePercentMethod: TonnePercentMethod.Duval, storageBasis: StorageBasis.CreditedWeight, rates: { loadingRate: 0, dryingRate: 0, cleaningRate: 0, storageRate: 0, unloadingRate: 0 } });
    await repo.delete(b.id);
    expect((await repo.findAll()).length).toBe(1);
    expect((await repo.findAll({ includeArchived: true })).length).toBe(2);
    expect((await repo.findArchived()).length).toBe(1);
    expect((await repo.findArchived())[0].id).toBe(b.id);
  });

  it('save() preserves existing archived records (does not drop them)', async () => {
    const a = await repo.save({ name: 'A', country: 'UA', baseHumidity: 14, baseMixin: 1, processingOrder: ProcessingOrder.Independent, tonnePercentMethod: TonnePercentMethod.Duval, storageBasis: StorageBasis.CreditedWeight, rates: { loadingRate: 0, dryingRate: 0, cleaningRate: 0, storageRate: 0, unloadingRate: 0 } });
    await repo.delete(a.id);
    // Adding a new elevator must NOT wipe archived ones from storage
    await repo.save({ name: 'B', country: 'UA', baseHumidity: 14, baseMixin: 1, processingOrder: ProcessingOrder.Independent, tonnePercentMethod: TonnePercentMethod.Duval, storageBasis: StorageBasis.CreditedWeight, rates: { loadingRate: 0, dryingRate: 0, cleaningRate: 0, storageRate: 0, unloadingRate: 0 } });
    const archived = await repo.findArchived();
    expect(archived.length).toBe(1);
    expect(archived[0].id).toBe(a.id);
  });

  it('returns false for non-existent delete', async () => {
    expect(await repo.delete('non-existent')).toBe(false);
  });
});

describe('CalculationHistoryRepository', () => {
  let storage: MemoryStorageAdapter;
  let repo: CalculationHistoryRepository;

  beforeEach(() => {
    storage = new MemoryStorageAdapter();
    repo = new CalculationHistoryRepository(storage);
  });

  it('saves record and retrieves', async () => {
    const record = await repo.save({
      elevatorId: null,
      elevatorName: 'Test',
      input: {} as any,
      result: {} as any,
    });

    expect(record.id).toBeTruthy();
    const found = await repo.findById(record.id);
    expect(found).not.toBeNull();
  });

  it('newest records come first', async () => {
    await repo.save({ elevatorId: null, elevatorName: 'First', input: {} as any, result: {} as any });
    await repo.save({ elevatorId: null, elevatorName: 'Second', input: {} as any, result: {} as any });

    const all = await repo.findAll();
    expect(all[0].elevatorName).toBe('Second');
  });

  it('deletes all records', async () => {
    await repo.save({ elevatorId: null, elevatorName: 'A', input: {} as any, result: {} as any });
    await repo.save({ elevatorId: null, elevatorName: 'B', input: {} as any, result: {} as any });
    await repo.deleteAll();

    expect(await repo.count()).toBe(0);
  });
});

describe('Data integrity — corrupted storage', () => {
  describe('ElevatorRepository', () => {
    let storage: MemoryStorageAdapter;
    let repo: ElevatorRepository;

    beforeEach(() => {
      storage = new MemoryStorageAdapter();
      repo = new ElevatorRepository(storage);
    });

    it('returns [] for non-JSON string', async () => {
      await storage.set('elevators', 'not json at all');
      expect(await repo.findAll()).toEqual([]);
    });

    it('returns [] for JSON string (not array)', async () => {
      await storage.set('elevators', '{"key": "value"}');
      expect(await repo.findAll()).toEqual([]);
    });

    it('returns [] for JSON number', async () => {
      await storage.set('elevators', '42');
      expect(await repo.findAll()).toEqual([]);
    });

    it('filters out null entries in array', async () => {
      await storage.set('elevators', '[null, null]');
      expect(await repo.findAll()).toEqual([]);
    });

    it('filters out entries missing required fields', async () => {
      await storage.set('elevators', JSON.stringify([
        { id: 'ok', name: 'Good', rates: {} },
        { id: 'bad' },
        { name: 'no-id', rates: {} },
        { id: 'no-rates', name: 'Missing' },
        42,
        'string',
      ]));
      const result = await repo.findAll();
      expect(result).toHaveLength(1);
      expect(result[0].id).toBe('ok');
    });

    it('save still works after corrupted data is filtered', async () => {
      await storage.set('elevators', '[null, {"broken": true}]');
      const saved = await repo.save({
        name: 'After corruption',
        country: 'UA',
        baseHumidity: 14,
        baseMixin: 1,
        processingOrder: ProcessingOrder.Independent,
        tonnePercentMethod: TonnePercentMethod.Duval,
        storageBasis: StorageBasis.CreditedWeight,
        rates: { loadingRate: 0, dryingRate: 0, cleaningRate: 0, storageRate: 0, unloadingRate: 0 },
      });
      expect(saved.id).toBeTruthy();
      const all = await repo.findAll();
      expect(all).toHaveLength(1);
      expect(all[0].name).toBe('After corruption');
    });
  });

  describe('CalculationHistoryRepository', () => {
    let storage: MemoryStorageAdapter;
    let repo: CalculationHistoryRepository;

    beforeEach(() => {
      storage = new MemoryStorageAdapter();
      repo = new CalculationHistoryRepository(storage);
    });

    it('returns [] for non-JSON string', async () => {
      await storage.set('calculations', 'broken');
      expect(await repo.findAll()).toEqual([]);
    });

    it('returns [] for JSON object (not array)', async () => {
      await storage.set('calculations', '{}');
      expect(await repo.findAll()).toEqual([]);
    });

    it('filters out records missing required fields', async () => {
      await storage.set('calculations', JSON.stringify([
        { id: 'ok', createdAt: '2026-01-01', input: {}, result: {} },
        { id: 'missing-date' },
        null,
        { createdAt: '2026-01-01', input: {}, result: {} },
        42,
      ]));
      const result = await repo.findAll();
      expect(result).toHaveLength(1);
      expect(result[0].id).toBe('ok');
    });

    it('count reflects filtered results', async () => {
      await storage.set('calculations', JSON.stringify([
        null,
        { id: 'ok', createdAt: '2026-01-01', input: {}, result: {} },
        'garbage',
      ]));
      expect(await repo.count()).toBe(1);
    });

    it('save appends correctly after corruption', async () => {
      await storage.set('calculations', '[null, "bad"]');
      await repo.save({
        elevatorId: null,
        elevatorName: 'Post-corruption',
        input: {} as any,
        result: {} as any,
      });
      expect(await repo.count()).toBe(1);
    });
  });
});
