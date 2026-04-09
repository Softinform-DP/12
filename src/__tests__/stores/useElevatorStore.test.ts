/**
 * Tests for useElevatorStore — focus on the culturePriceHistory tracking
 * (which the elevator-sparkline feature relies on) and CRUD basics.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { setupTestEnv } from '../helpers/setupStores';
import { useElevatorStore } from '../../ui/stores/useElevatorStore';
import { ProcessingOrder, TonnePercentMethod, StorageBasis } from '../../domain/interfaces/types';

function baseProfile() {
  return {
    name: 'Test Elevator',
    country: 'UA',
    baseHumidity: 14,
    baseMixin: 2,
    processingOrder: ProcessingOrder.Independent,
    tonnePercentMethod: TonnePercentMethod.Deviation,
    storageBasis: StorageBasis.CreditedWeight,
    rates: { loadingRate: 50, dryingRate: 30, cleaningRate: 25, storageRate: 1, unloadingRate: 50 },
  };
}

describe('useElevatorStore', () => {
  beforeEach(async () => { await setupTestEnv(); });

  describe('CRUD', () => {
    it('starts with empty list', async () => {
      const store = useElevatorStore();
      await store.load();
      expect(store.elevators).toEqual([]);
    });

    it('save() adds to the in-memory list and persists', async () => {
      const store = useElevatorStore();
      const saved = await store.save(baseProfile());
      expect(saved.id).toBeTruthy();
      expect(store.elevators.length).toBe(1);
      // After reload, the elevator is still there
      const fresh = useElevatorStore();
      await fresh.load();
      expect(fresh.elevators.length).toBe(1);
    });

    it('update() reflects in the list', async () => {
      const store = useElevatorStore();
      const saved = await store.save(baseProfile());
      const updated = await store.update(saved.id, { name: 'Renamed' });
      expect(updated?.name).toBe('Renamed');
      expect(store.elevators[0].name).toBe('Renamed');
    });

    it('remove() drops it from the list', async () => {
      const store = useElevatorStore();
      const saved = await store.save(baseProfile());
      const ok = await store.remove(saved.id);
      expect(ok).toBe(true);
      expect(store.elevators.length).toBe(0);
    });
  });

  describe('culturePriceHistory tracking', () => {
    it('records a history entry the first time a culture price is set', async () => {
      const store = useElevatorStore();
      const saved = await store.save(baseProfile());
      const updated = await store.update(saved.id, {
        culturePrices: { 'wheat-id': 8000 },
      });
      expect(updated?.culturePrices?.['wheat-id']).toBe(8000);
      expect(updated?.culturePriceHistory?.['wheat-id']?.length).toBe(1);
      expect(updated?.culturePriceHistory?.['wheat-id']?.[0].price).toBe(8000);
    });

    it('appends a new history entry when the price changes', async () => {
      const store = useElevatorStore();
      const saved = await store.save(baseProfile());
      await store.update(saved.id, { culturePrices: { 'wheat-id': 8000 } });
      const updated = await store.update(saved.id, { culturePrices: { 'wheat-id': 8500 } });
      expect(updated?.culturePriceHistory?.['wheat-id']?.length).toBe(2);
      expect(updated?.culturePriceHistory?.['wheat-id']?.map(e => e.price)).toEqual([8000, 8500]);
    });

    it('does NOT append when the price is unchanged', async () => {
      const store = useElevatorStore();
      const saved = await store.save(baseProfile());
      await store.update(saved.id, { culturePrices: { 'wheat-id': 8000 } });
      const updated = await store.update(saved.id, { culturePrices: { 'wheat-id': 8000 } });
      expect(updated?.culturePriceHistory?.['wheat-id']?.length).toBe(1);
    });

    it('tracks history independently per culture', async () => {
      const store = useElevatorStore();
      const saved = await store.save(baseProfile());
      await store.update(saved.id, { culturePrices: { 'wheat': 8000, 'sunflower': 12000 } });
      await store.update(saved.id, { culturePrices: { 'wheat': 8500, 'sunflower': 12000 } });
      const fresh = useElevatorStore();
      await fresh.load();
      const e = fresh.elevators[0];
      expect(e.culturePriceHistory?.['wheat']?.length).toBe(2);
      expect(e.culturePriceHistory?.['sunflower']?.length).toBe(1);
    });

    it('does not record entries for prices of 0 or below', async () => {
      const store = useElevatorStore();
      const saved = await store.save(baseProfile());
      const updated = await store.update(saved.id, { culturePrices: { 'wheat': 0 } });
      expect(updated?.culturePriceHistory?.['wheat']).toBeUndefined();
    });
  });
});
