/**
 * Tests for useGrainLedgerStore — Receipt/Dispatch/Adjustment flow,
 * FIFO/weighted-average write-off pricing, balance computation.
 *
 * These are critical financial calculations — bugs here mean wrong
 * profit reports for the user. Surface as much as possible before
 * Production.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { setupTestEnv } from '../helpers/setupStores';
import { useGrainLedgerStore } from '../../ui/stores/useGrainLedgerStore';
import { useSettingsStore } from '../../ui/stores/useSettingsStore';
import { GrainPriceType } from '../../domain/interfaces/types';

function receipt(over: Partial<Parameters<ReturnType<typeof useGrainLedgerStore>['addReceipt']>[0]> = {}) {
  return {
    elevatorId: 'e1',
    elevatorName: 'Elevator 1',
    cultureName: 'Wheat',
    date: '2026-04-01',
    physicalWeight: 10,
    creditedWeight: 9.5,
    humidity: 16,
    mixin: 3,
    pricePerTonne: 8000,
    priceType: GrainPriceType.PhysicalWeight,
    totalValue: 76000,
    serviceCostPerTonne: 200,
    ...over,
  };
}

describe('useGrainLedgerStore', () => {
  beforeEach(async () => { await setupTestEnv(); });

  describe('addReceipt', () => {
    it('persists a receipt and adds it to the in-memory list', async () => {
      const store = useGrainLedgerStore();
      await store.load();
      const op = await store.addReceipt(receipt());
      expect(op).not.toBeNull();
      expect(op?.type).toBe('receipt');
      expect(op?.id).toBeTruthy();
      expect(store.operations.length).toBe(1);
    });

    it('survives reload (persisted to storage)', async () => {
      const store = useGrainLedgerStore();
      await store.addReceipt(receipt());
      const fresh = useGrainLedgerStore();
      await fresh.load();
      expect(fresh.operations.length).toBe(1);
    });
  });

  describe('addDispatch + balance', () => {
    it('balance is total received minus total dispatched (in tonnes)', async () => {
      const store = useGrainLedgerStore();
      await store.addReceipt(receipt({ creditedWeight: 10 }));
      await store.addReceipt(receipt({ creditedWeight: 5, date: '2026-04-02' }));
      await store.addDispatch({
        elevatorId: 'e1', elevatorName: 'Elevator 1', cultureName: 'Wheat',
        date: '2026-04-03', physicalWeight: 7, creditedWeight: 7,
      });
      const balances = store.balances;
      expect(balances.length).toBe(1);
      expect(balances[0].balance).toBe(8); // 10 + 5 - 7
    });
  });

  describe('FIFO write-off pricing', () => {
    it('returns the price of the oldest lot first', async () => {
      const store = useGrainLedgerStore();
      const settings = useSettingsStore();
      await settings.load();
      settings.valuationMethod = 'fifo';

      await store.addReceipt(receipt({ creditedWeight: 5, pricePerTonne: 8000, date: '2026-04-01' }));
      await store.addReceipt(receipt({ creditedWeight: 5, pricePerTonne: 9000, date: '2026-04-02' }));

      // Dispatching 3 tonnes — all from the first lot (8000)
      const price = store.getWriteOffPrice('e1', 'Wheat', 3);
      expect(price).toBe(8000);
    });

    it('blends across lots when dispatch exceeds first lot size', async () => {
      const store = useGrainLedgerStore();
      const settings = useSettingsStore();
      await settings.load();
      settings.valuationMethod = 'fifo';

      await store.addReceipt(receipt({ creditedWeight: 4, pricePerTonne: 8000, date: '2026-04-01' }));
      await store.addReceipt(receipt({ creditedWeight: 6, pricePerTonne: 9000, date: '2026-04-02' }));

      // Dispatching 7 tonnes — 4 from lot1 (8000) + 3 from lot2 (9000)
      // weighted: (4*8000 + 3*9000) / 7 = (32000 + 27000) / 7 = 8428.57
      const price = store.getWriteOffPrice('e1', 'Wheat', 7);
      expect(price).toBeCloseTo(8428.57, 1);
    });
  });

  describe('Weighted-average write-off pricing', () => {
    it('returns total cost / total weight across all receipts', async () => {
      const store = useGrainLedgerStore();
      const settings = useSettingsStore();
      await settings.load();
      settings.valuationMethod = 'weighted_average';

      await store.addReceipt(receipt({ creditedWeight: 10, pricePerTonne: 8000 }));
      await store.addReceipt(receipt({ creditedWeight: 10, pricePerTonne: 9000 }));

      // Weighted average = (10*8000 + 10*9000) / 20 = 8500
      const price = store.getWriteOffPrice('e1', 'Wheat', 5);
      expect(price).toBe(8500);
    });

    it('reduces inventory after dispatches', async () => {
      const store = useGrainLedgerStore();
      const settings = useSettingsStore();
      await settings.load();
      settings.valuationMethod = 'weighted_average';

      await store.addReceipt(receipt({ creditedWeight: 10, pricePerTonne: 8000 }));
      await store.addDispatch({
        elevatorId: 'e1', elevatorName: 'Elevator 1', cultureName: 'Wheat',
        date: '2026-04-02', physicalWeight: 5, creditedWeight: 5,
      });
      await store.addReceipt(receipt({ creditedWeight: 5, pricePerTonne: 10000, date: '2026-04-03' }));

      // After dispatch: 5 tonnes @ 8000 left.
      // After 2nd receipt: 5@8000 + 5@10000 → weighted avg = 9000
      const price = store.getWriteOffPrice('e1', 'Wheat', 5);
      expect(price).toBe(9000);
    });
  });

  describe('Operation type isolation', () => {
    it('does not mix elevators when computing FIFO', async () => {
      const store = useGrainLedgerStore();
      const settings = useSettingsStore();
      await settings.load();
      settings.valuationMethod = 'fifo';

      await store.addReceipt(receipt({ elevatorId: 'e1', creditedWeight: 5, pricePerTonne: 8000 }));
      await store.addReceipt(receipt({ elevatorId: 'e2', elevatorName: 'Elevator 2', creditedWeight: 5, pricePerTonne: 9000 }));

      expect(store.getWriteOffPrice('e1', 'Wheat', 3)).toBe(8000);
      expect(store.getWriteOffPrice('e2', 'Wheat', 3)).toBe(9000);
    });

    it('does not mix cultures within an elevator', async () => {
      const store = useGrainLedgerStore();
      const settings = useSettingsStore();
      await settings.load();
      settings.valuationMethod = 'fifo';

      await store.addReceipt(receipt({ cultureName: 'Wheat', creditedWeight: 5, pricePerTonne: 8000 }));
      await store.addReceipt(receipt({ cultureName: 'Sunflower', creditedWeight: 5, pricePerTonne: 12000 }));

      expect(store.getWriteOffPrice('e1', 'Wheat', 3)).toBe(8000);
      expect(store.getWriteOffPrice('e1', 'Sunflower', 3)).toBe(12000);
    });
  });

  describe('remove()', () => {
    it('drops the operation from the list', async () => {
      const store = useGrainLedgerStore();
      const op = await store.addReceipt(receipt());
      const ok = await store.remove(op!.id);
      expect(ok).toBe(true);
      expect(store.operations.length).toBe(0);
    });
  });
});
