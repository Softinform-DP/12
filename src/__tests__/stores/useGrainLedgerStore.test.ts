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

  // ─── Task #28 — guard helpers for non-final operation edit/delete ───
  describe('Task #28 — canDeleteOperation / canEditMathFields', () => {
    it('getOpsAfter returns only ops chronologically after, in same pool', async () => {
      const store = useGrainLedgerStore();
      const r1 = await store.addReceipt({ ...receipt(), date: '2026-01-01' });
      const r2 = await store.addReceipt({ ...receipt(), date: '2026-02-01' });
      const r3 = await store.addReceipt({ ...receipt(), date: '2026-03-01' });
      // Different elevator — should NOT appear in ops-after of r1.
      await store.addReceipt({ ...receipt(), elevatorId: 'e2', elevatorName: 'E2', date: '2026-02-15' });
      // Different culture — should NOT appear.
      await store.addReceipt({ ...receipt(), cultureName: 'Sunflower', date: '2026-02-15' });

      const opsAfterR1 = store.getOpsAfter(r1!);
      expect(opsAfterR1.length).toBe(2);
      expect(opsAfterR1.map(o => o.id).sort()).toEqual([r2!.id, r3!.id].sort());

      const opsAfterR3 = store.getOpsAfter(r3!);
      expect(opsAfterR3.length).toBe(0); // r3 is final
    });

    it('canDeleteOperation: final op → ok=true, non-final → ok=false with count', async () => {
      const store = useGrainLedgerStore();
      const r1 = await store.addReceipt({ ...receipt(), date: '2026-01-01' });
      const r2 = await store.addReceipt({ ...receipt(), date: '2026-02-01' });
      const r3 = await store.addReceipt({ ...receipt(), date: '2026-03-01' });

      expect(store.canDeleteOperation(r3!.id)).toEqual({ ok: true, blockingCount: 0 });
      expect(store.canDeleteOperation(r2!.id)).toEqual({ ok: false, blockingCount: 1 });
      expect(store.canDeleteOperation(r1!.id)).toEqual({ ok: false, blockingCount: 2 });
    });

    it('canDeleteOperation returns ok=false for unknown id (safety default)', async () => {
      const store = useGrainLedgerStore();
      const res = store.canDeleteOperation('nonexistent-id');
      expect(res.ok).toBe(false);
      expect(res.blockingCount).toBe(0);
    });

    it('canEditMathFields shares the same rule as canDeleteOperation', async () => {
      const store = useGrainLedgerStore();
      const r1 = await store.addReceipt({ ...receipt(), date: '2026-01-01' });
      const r2 = await store.addReceipt({ ...receipt(), date: '2026-02-01' });

      expect(store.canEditMathFields(r2!.id).ok).toBe(true);
      expect(store.canEditMathFields(r1!.id).ok).toBe(false);
      expect(store.canEditMathFields(r1!.id).blockingCount).toBe(1);
    });

    it('Task #30 — getValuationMethodLockStats counts locked vs unlocked pools', async () => {
      const store = useGrainLedgerStore();
      // Pool A — has dispatch with valuationMethodUsed → LOCKED
      await store.addReceipt({ ...receipt(), elevatorId: 'e1', cultureName: 'Wheat', date: '2026-01-01' });
      await store.addDispatch({
        elevatorId: 'e1', elevatorName: 'E1', cultureName: 'Wheat',
        date: '2026-02-01', physicalWeight: 1, creditedWeight: 1,
        valuationMethodUsed: 'weighted_average',
      });
      // Pool B — only receipt, no dispatch → NOT locked
      await store.addReceipt({ ...receipt(), elevatorId: 'e1', cultureName: 'Sunflower', date: '2026-01-01' });
      // Pool C — has dispatch but NO valuationMethodUsed (legacy) → NOT counted as locked
      await store.addReceipt({ ...receipt(), elevatorId: 'e2', cultureName: 'Wheat', date: '2026-01-01' });
      await store.addDispatch({
        elevatorId: 'e2', elevatorName: 'E2', cultureName: 'Wheat',
        date: '2026-02-01', physicalWeight: 1, creditedWeight: 1,
        // intentionally NO valuationMethodUsed → legacy
      });

      const stats = store.getValuationMethodLockStats();
      expect(stats.totalCount).toBe(3); // 3 distinct pools
      expect(stats.lockedCount).toBe(1); // only pool A counts as locked
    });

    it('Task #30 — empty operations → zero counts', async () => {
      const store = useGrainLedgerStore();
      const stats = store.getValuationMethodLockStats();
      expect(stats).toEqual({ lockedCount: 0, totalCount: 0 });
    });

    it('Task #T6.4 — same date + createdAt → deterministic ordering by id', async () => {
      const store = useGrainLedgerStore();
      // Force two ops with same date. createdAt is auto-set by repo at same millisecond
      // is unlikely in test but theoretically possible. Verify id tiebreaker works
      // by checking that getOpsAfter is deterministic and asymmetric for two ops.
      const op1 = await store.addReceipt({ ...receipt(), date: '2026-01-01' });
      const op2 = await store.addReceipt({ ...receipt(), date: '2026-01-01' });
      // Whichever has lexicographically greater id is "after" the other.
      const op1IsAfterOp2 = store.getOpsAfter(op2!).some(o => o.id === op1!.id);
      const op2IsAfterOp1 = store.getOpsAfter(op1!).some(o => o.id === op2!.id);
      // Asymmetry: exactly one direction true (deterministic).
      expect(op1IsAfterOp2 !== op2IsAfterOp1).toBe(true);
    });
  });

  // ─── Task #M3 — integration test: total realized margin is identical for both methods ─
  describe('getWriteOffSnapshot — total margin invariance across methods (task #M3)', () => {
    /**
     * Mirrors §5 Приклад D in design doc. Three receipts + three dispatches,
     * full closure of the pool. Verifies the fundamental property:
     *   For the same physical events, total realized margin is identical
     *   between FIFO and weighted_average — only the timing of recognition differs.
     */
    async function runScenario(method: 'fifo' | 'weighted_average'): Promise<number> {
      const store = useGrainLedgerStore();
      const settings = useSettingsStore();
      await settings.load();
      settings.valuationMethod = method;
      const storageRate = 1; // 1 ₴/т/day for clean math
      const r = (n: number) => Math.round(n * 100) / 100;

      // Helper: simulate the LedgerView submit flow for a dispatch.
      async function dispatch(weight: number, salePricePerTonne: number, date: string): Promise<number> {
        const snap = store.getWriteOffSnapshot('e1', 'Wheat', weight, storageRate, date);
        const totalValue = r(weight * salePricePerTonne);
        const realizedMargin = r(totalValue - snap.writeOffCostBasisTotal);
        await store.addDispatch({
          elevatorId: 'e1', elevatorName: 'E1', cultureName: 'Wheat',
          date, physicalWeight: weight, creditedWeight: weight,
          pricePerTonne: salePricePerTonne, totalValue,
          writeOffPurchasePerTonne: snap.writeOffPurchasePerTonne,
          writeOffStoragePerTonne: snap.writeOffStoragePerTonne,
          writeOffServicesPerTonne: snap.writeOffServicesPerTonne,
          writeOffCostBasisTotal: snap.writeOffCostBasisTotal,
          realizedMargin,
          valuationMethodUsed: snap.method,
          salePriceProvided: true,
        });
        return realizedMargin;
      }

      // Receipts. NB: no serviceCostPerTonne — pure purchase + storage scenario.
      await store.addReceipt({
        elevatorId: 'e1', elevatorName: 'E1', cultureName: 'Wheat',
        date: '2026-01-01', physicalWeight: 100, creditedWeight: 100,
        pricePerTonne: 7000, totalValue: 700000,
      });
      await store.addReceipt({
        elevatorId: 'e1', elevatorName: 'E1', cultureName: 'Wheat',
        date: '2026-02-15', physicalWeight: 80, creditedWeight: 80,
        pricePerTonne: 7500, totalValue: 600000,
      });

      const m1 = await dispatch(60, 7800, '2026-03-01');

      await store.addReceipt({
        elevatorId: 'e1', elevatorName: 'E1', cultureName: 'Wheat',
        date: '2026-04-01', physicalWeight: 50, creditedWeight: 50,
        pricePerTonne: 8000, totalValue: 400000,
      });

      const m2 = await dispatch(90, 7900, '2026-04-15');
      const m3 = await dispatch(80, 8100, '2026-06-01');

      return r(m1 + m2 + m3);
    }

    it('FIFO and weighted_average produce identical total realized margin after full closure', async () => {
      const fifoTotal = await runScenario('fifo');
      // Fresh setup — new store instance is created per describe; reset state for second run.
      await setupTestEnv();
      const weightedTotal = await runScenario('weighted_average');

      // Total economic outcome must be identical (only timing of recognition differs between methods).
      // Task #R3: tightened tolerance to 5 копійок (was 1 ₴) — meaningful precision for a 1.8 mln ₴ scenario.
      const drift = Math.abs(fifoTotal - weightedTotal);
      expect(drift).toBeLessThan(0.05);

      // Concrete value check: expected = revenue (468 + 711 + 648) − purchase (700 + 600 + 400) − storage.
      // Revenue: 60×7800 + 90×7900 + 80×8100 = 468 000 + 711 000 + 648 000 = 1 827 000.
      // Purchase: 100×7000 + 80×7500 + 50×8000 = 700 000 + 600 000 + 400 000 = 1 700 000.
      // Storage intervals: receipts on 01.01, 02.15, dispatches 03.01, receipt 04.01, dispatch 04.15, dispatch 06.01.
      // Storage rate = 1 ₴/т/day. Days between dates and balance at each interval determine total storage.
      // Both methods must give same total — we verify against this expected value.
      const expectedRevenue = 1_827_000;
      const expectedPurchase = 1_700_000;
      // Expected total margin = revenue − purchase − storage. Storage from cumulative service.
      const expectedMarginExcludingStorage = expectedRevenue - expectedPurchase; // = 127 000
      // FIFO total should be positive and less than gross (revenue − purchase), the difference being storage.
      expect(fifoTotal).toBeGreaterThan(0);
      expect(fifoTotal).toBeLessThan(expectedMarginExcludingStorage);
      expect(weightedTotal).toBeGreaterThan(0);
      expect(weightedTotal).toBeLessThan(expectedMarginExcludingStorage);
      // Implied storage from each (revenue − purchase − margin). Must be identical.
      const fifoStorage = expectedMarginExcludingStorage - fifoTotal;
      const weightedStorage = expectedMarginExcludingStorage - weightedTotal;
      expect(Math.abs(fifoStorage - weightedStorage)).toBeLessThan(0.05);
    });

    it('Task #I3 — FIFO with positive adjustment: cost basis uses actual consumed weight', async () => {
      // Edge case: positive adjustment makes balance > FIFO queue length.
      // Without I3 fix, storage would be calculated on effectiveWeight (balance)
      // while purchase only on consumed lots — inconsistent.
      const store = useGrainLedgerStore();
      const settings = useSettingsStore();
      await settings.load();
      settings.valuationMethod = 'fifo';
      const storageRate = 1;

      await store.addReceipt({
        elevatorId: 'e1', elevatorName: 'E1', cultureName: 'Wheat',
        date: '2026-01-01', physicalWeight: 100, creditedWeight: 100,
        pricePerTonne: 7000, totalValue: 700000,
      });
      // Positive adjustment: balance becomes 105 but FIFO queue still 100.
      await store.addAdjustment({
        elevatorId: 'e1', elevatorName: 'E1', cultureName: 'Wheat',
        date: '2026-01-15', physicalWeight: 5, creditedWeight: 5,
      });

      // Try to dispatch 105 — FIFO can only consume 100, must report this.
      const snap = store.getWriteOffSnapshot('e1', 'Wheat', 105, storageRate, '2026-02-01');
      expect(snap.method).toBe('fifo');
      // Consumed = 100 (FIFO ran out at lot boundary, not balance boundary).
      expect(snap.consumedWeight).toBe(100);
      // Shortfall flag must surface (defensive UI sign).
      expect(snap.hasShortfall).toBe(true);
      // Purchase per tonne = 7000 (only lot).
      expect(snap.writeOffPurchasePerTonne).toBe(7000);
      // Cost basis must use ACTUAL consumed (100), not effective (105):
      //   purchase 7000 × 100 = 700_000
      //   storage = storageRate × balance-days, multiplied by actualConsumed/storage.currentBalance
      //   Critical: same weight basis for purchase and storage components.
      // Just verify it's > 700_000 (storage > 0 for 31 days) and < 700_000 + reasonable storage.
      expect(snap.writeOffCostBasisTotal).toBeGreaterThan(700000);
      expect(snap.writeOffCostBasisTotal).toBeLessThan(710000); // sanity bound
    });

    it('Task #R1 — over-balance dispatch returns shortfall + clamps to balance', async () => {
      const store = useGrainLedgerStore();
      const settings = useSettingsStore();
      await settings.load();
      settings.valuationMethod = 'weighted_average';

      await store.addReceipt({
        elevatorId: 'e1', elevatorName: 'E1', cultureName: 'Wheat',
        date: '2026-01-01', physicalWeight: 50, creditedWeight: 50,
        pricePerTonne: 7000, totalValue: 350000,
      });

      // Request 100t from pool with only 50t.
      const snap = store.getWriteOffSnapshot('e1', 'Wheat', 100, 1, '2026-01-10');
      expect(snap.hasShortfall).toBe(true);
      expect(snap.consumedWeight).toBe(50); // clamped to balance
      expect(snap.writeOffCostBasisTotal).toBeGreaterThan(0);
      expect(snap.writeOffCostBasisTotal).toBeLessThan(360000); // not inflated to 100t cost
    });

    it('FIFO recognizes more margin earlier (first dispatch is more profitable than weighted)', async () => {
      // Same scenario but capture per-dispatch margin to confirm timing difference.
      const store = useGrainLedgerStore();
      const settings = useSettingsStore();
      await settings.load();
      settings.valuationMethod = 'fifo';
      const storageRate = 1;

      await store.addReceipt({
        elevatorId: 'e1', elevatorName: 'E1', cultureName: 'Wheat',
        date: '2026-01-01', physicalWeight: 100, creditedWeight: 100,
        pricePerTonne: 7000, totalValue: 700000,
      });
      await store.addReceipt({
        elevatorId: 'e1', elevatorName: 'E1', cultureName: 'Wheat',
        date: '2026-02-15', physicalWeight: 80, creditedWeight: 80,
        pricePerTonne: 7500, totalValue: 600000,
      });

      const fifoSnap = store.getWriteOffSnapshot('e1', 'Wheat', 60, storageRate, '2026-03-01');

      await setupTestEnv();
      const store2 = useGrainLedgerStore();
      const settings2 = useSettingsStore();
      await settings2.load();
      settings2.valuationMethod = 'weighted_average';

      await store2.addReceipt({
        elevatorId: 'e1', elevatorName: 'E1', cultureName: 'Wheat',
        date: '2026-01-01', physicalWeight: 100, creditedWeight: 100,
        pricePerTonne: 7000, totalValue: 700000,
      });
      await store2.addReceipt({
        elevatorId: 'e1', elevatorName: 'E1', cultureName: 'Wheat',
        date: '2026-02-15', physicalWeight: 80, creditedWeight: 80,
        pricePerTonne: 7500, totalValue: 600000,
      });

      const weightedSnap = store2.getWriteOffSnapshot('e1', 'Wheat', 60, storageRate, '2026-03-01');

      // FIFO uses lot 1 (7000); weighted uses pool avg ~7222.
      // → FIFO write-off cost is LOWER → realized margin would be HIGHER for same sale price.
      expect(fifoSnap.writeOffPurchasePerTonne).toBeLessThan(weightedSnap.writeOffPurchasePerTonne);
      expect(fifoSnap.writeOffCostBasisTotal).toBeLessThan(weightedSnap.writeOffCostBasisTotal);
    });
  });
});
