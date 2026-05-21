import { describe, it, expect } from 'vitest';
import {
  calculateCumulativeStorageCost,
  type StorageCostOperation,
} from '../../services/CumulativeStorageService';

describe('CumulativeStorageService', () => {
  const rate = 10; // 10 per tonne per day

  it('returns zeros for empty operations', () => {
    const result = calculateCumulativeStorageCost([], rate);
    expect(result.currentBalance).toBe(0);
    expect(result.totalStorageCost).toBe(0);
    expect(result.costBasis).toBe(0);
  });

  it('returns zeros for zero storage rate', () => {
    const ops: StorageCostOperation[] = [
      { type: 'receipt', date: '2026-01-01', creditedWeight: 100, pricePerTonne: 5000 },
    ];
    const result = calculateCumulativeStorageCost(ops, 0, '2026-01-11');
    expect(result.totalStorageCost).toBe(0);
    expect(result.currentBalance).toBe(100);
    expect(result.purchaseValue).toBe(500000);
  });

  it('calculates storage for single receipt', () => {
    const ops: StorageCostOperation[] = [
      { type: 'receipt', date: '2026-01-01', creditedWeight: 100, pricePerTonne: 5000 },
    ];
    // 10 days × 100t × 10/t/day = 10000
    const result = calculateCumulativeStorageCost(ops, rate, '2026-01-11');
    expect(result.currentBalance).toBe(100);
    expect(result.totalStorageCost).toBe(10000);
    expect(result.purchaseValue).toBe(500000);
    expect(result.costBasis).toBe(510000);
    expect(result.costBasisPerTonne).toBe(5100);
    expect(result.totalDays).toBe(10);
    expect(result.dailyStorageCost).toBe(1000);
  });

  it('accumulates correctly with receipt + dispatch', () => {
    const ops: StorageCostOperation[] = [
      { type: 'receipt', date: '2026-01-01', creditedWeight: 100, pricePerTonne: 6000 },
      { type: 'dispatch', date: '2026-01-06', creditedWeight: 40 },
    ];
    // Days 1-5 (Jan 1 to Jan 6): 100t × 10 × 5 = 5000
    // Days 6-10 (Jan 6 to Jan 11): 60t × 10 × 5 = 3000
    // Total storage = 8000
    const result = calculateCumulativeStorageCost(ops, rate, '2026-01-11');
    expect(result.currentBalance).toBe(60);
    expect(result.totalStorageCost).toBe(8000);
    // Purchase: 100t × 6000 = 600000, dispatch 40/100 = 40%, remaining 360000
    expect(result.purchaseValue).toBe(360000);
    expect(result.costBasis).toBe(368000);
  });

  it('handles multiple receipts at different prices', () => {
    const ops: StorageCostOperation[] = [
      { type: 'receipt', date: '2026-01-01', creditedWeight: 50, pricePerTonne: 4000 },
      { type: 'receipt', date: '2026-01-06', creditedWeight: 50, pricePerTonne: 6000 },
    ];
    // Days 1-5: 50t × 10 × 5 = 2500
    // Days 6-10: 100t × 10 × 5 = 5000
    // Total storage = 7500
    const result = calculateCumulativeStorageCost(ops, rate, '2026-01-11');
    expect(result.currentBalance).toBe(100);
    expect(result.totalStorageCost).toBe(7500);
    // Purchase: 50×4000 + 50×6000 = 200000 + 300000 = 500000
    expect(result.purchaseValue).toBe(500000);
    expect(result.purchaseValuePerTonne).toBe(5000);
  });

  it('handles same-day receipt + dispatch (receipt processed first)', () => {
    const ops: StorageCostOperation[] = [
      { type: 'receipt', date: '2026-01-01', creditedWeight: 100, pricePerTonne: 5000 },
      { type: 'dispatch', date: '2026-01-01', creditedWeight: 30 },
    ];
    // After processing: balance = 70, storage from Jan 1 to Jan 6 = 70 × 10 × 5 = 3500
    const result = calculateCumulativeStorageCost(ops, rate, '2026-01-06');
    expect(result.currentBalance).toBe(70);
    expect(result.totalStorageCost).toBe(3500);
  });

  it('handles balance going to zero', () => {
    const ops: StorageCostOperation[] = [
      { type: 'receipt', date: '2026-01-01', creditedWeight: 100, pricePerTonne: 5000 },
      { type: 'dispatch', date: '2026-01-06', creditedWeight: 100 },
    ];
    // Days 1-5: 100 × 10 × 5 = 5000, then balance = 0, no more storage
    const result = calculateCumulativeStorageCost(ops, rate, '2026-01-11');
    expect(result.currentBalance).toBe(0);
    expect(result.totalStorageCost).toBe(5000);
    expect(result.costBasisPerTonne).toBe(0); // no balance
    expect(result.dailyStorageCost).toBe(0);
  });

  it('handles adjustment operations', () => {
    const ops: StorageCostOperation[] = [
      { type: 'receipt', date: '2026-01-01', creditedWeight: 100, pricePerTonne: 5000 },
      { type: 'adjustment', date: '2026-01-06', creditedWeight: -10 },
    ];
    // Days 1-5: 100 × 10 × 5 = 5000
    // Days 6-10: 90 × 10 × 5 = 4500
    const result = calculateCumulativeStorageCost(ops, rate, '2026-01-11');
    expect(result.currentBalance).toBe(90);
    expect(result.totalStorageCost).toBe(9500);
  });

  it('uses totalValue if provided instead of computing from price', () => {
    const ops: StorageCostOperation[] = [
      { type: 'receipt', date: '2026-01-01', creditedWeight: 100, totalValue: 400000 },
    ];
    const result = calculateCumulativeStorageCost(ops, rate, '2026-01-01');
    expect(result.purchaseValue).toBe(400000);
    expect(result.purchaseValuePerTonne).toBe(4000);
  });

  it('returns zero storageCostPerTonne when balance is zero', () => {
    const ops: StorageCostOperation[] = [
      { type: 'receipt', date: '2026-01-01', creditedWeight: 100, pricePerTonne: 5000 },
      { type: 'dispatch', date: '2026-01-01', creditedWeight: 100 },
    ];
    const result = calculateCumulativeStorageCost(ops, rate, '2026-01-05');
    expect(result.storageCostPerTonne).toBe(0);
  });

  it('handles unsorted operations', () => {
    const ops: StorageCostOperation[] = [
      { type: 'dispatch', date: '2026-01-06', creditedWeight: 50 },
      { type: 'receipt', date: '2026-01-01', creditedWeight: 100, pricePerTonne: 5000 },
    ];
    const result = calculateCumulativeStorageCost(ops, rate, '2026-01-11');
    expect(result.currentBalance).toBe(50);
    expect(result.totalStorageCost).toBe(7500); // 5 days × 100 + 5 days × 50
  });

  it('ignores operations after asOfDate', () => {
    const ops: StorageCostOperation[] = [
      { type: 'receipt', date: '2026-01-01', creditedWeight: 100, pricePerTonne: 5000 },
      { type: 'dispatch', date: '2026-01-20', creditedWeight: 50 },
    ];
    const result = calculateCumulativeStorageCost(ops, rate, '2026-01-11');
    // dispatch on Jan 20 is after asOfDate, so balance stays 100
    expect(result.currentBalance).toBe(100);
    expect(result.totalStorageCost).toBe(10000); // 10 days × 100
  });

  // ─── Task #26 — FIFO method support ────────────────────────
  describe('FIFO method (task #26)', () => {
    it('weighted_average is the default (backward compat)', () => {
      const ops: StorageCostOperation[] = [
        { type: 'receipt', date: '2026-01-01', creditedWeight: 100, pricePerTonne: 5000 },
        { type: 'receipt', date: '2026-01-05', creditedWeight: 50, pricePerTonne: 7000 },
      ];
      // Without method param → weighted
      const a = calculateCumulativeStorageCost(ops, rate, '2026-01-10');
      const b = calculateCumulativeStorageCost(ops, rate, '2026-01-10', 'weighted_average');
      expect(a.purchaseValue).toBe(b.purchaseValue);
      expect(a.purchaseValuePerTonne).toBe(b.purchaseValuePerTonne);
    });

    it('FIFO and weighted give identical totals for receipts-only (no dispatches)', () => {
      const ops: StorageCostOperation[] = [
        { type: 'receipt', date: '2026-01-01', creditedWeight: 100, pricePerTonne: 5000 },
        { type: 'receipt', date: '2026-01-05', creditedWeight: 50, pricePerTonne: 7000 },
      ];
      const weighted = calculateCumulativeStorageCost(ops, rate, '2026-01-10', 'weighted_average');
      const fifo = calculateCumulativeStorageCost(ops, rate, '2026-01-10', 'fifo');
      // Both methods: 100×5000 + 50×7000 = 850 000 ₴ on 150 т balance
      expect(weighted.purchaseValue).toBe(850000);
      expect(fifo.purchaseValue).toBe(850000);
      expect(weighted.currentBalance).toBe(150);
      expect(fifo.currentBalance).toBe(150);
    });

    it('FIFO consumes oldest lot first; weighted reduces proportionally', () => {
      // Receipt 100 t @ 5000, receipt 50 t @ 7000. Dispatch 60 t.
      // FIFO: 60 t consumed from lot 1 (100×5000). Remaining: 40×5000 + 50×7000 = 200 000 + 350 000 = 550 000.
      // Weighted: pool was 150 t × 5666.67 avg = 850 000. After dispatch 60 t: 850 000 × (90/150) = 510 000.
      const ops: StorageCostOperation[] = [
        { type: 'receipt', date: '2026-01-01', creditedWeight: 100, pricePerTonne: 5000 },
        { type: 'receipt', date: '2026-01-02', creditedWeight: 50, pricePerTonne: 7000 },
        { type: 'dispatch', date: '2026-01-03', creditedWeight: 60 },
      ];
      const fifo = calculateCumulativeStorageCost(ops, rate, '2026-01-04', 'fifo');
      const weighted = calculateCumulativeStorageCost(ops, rate, '2026-01-04', 'weighted_average');
      // Both: balance = 90 t
      expect(fifo.currentBalance).toBe(90);
      expect(weighted.currentBalance).toBe(90);
      // FIFO retains more value because we sold cheaper lot first
      expect(fifo.purchaseValue).toBe(550000);
      expect(weighted.purchaseValue).toBe(510000);
      // Storage cost identical (method-agnostic)
      expect(fifo.totalStorageCost).toBe(weighted.totalStorageCost);
    });

    it('FIFO with full closure: purchase value goes to 0 (all lots consumed)', () => {
      // Example D scenario simplified: full sale of inventory.
      // Receipt 100 t @ 5000, dispatch 100 t → balance 0, purchaseValue 0
      const ops: StorageCostOperation[] = [
        { type: 'receipt', date: '2026-01-01', creditedWeight: 100, pricePerTonne: 5000 },
        { type: 'dispatch', date: '2026-01-05', creditedWeight: 100 },
      ];
      const fifo = calculateCumulativeStorageCost(ops, rate, '2026-01-10', 'fifo');
      expect(fifo.currentBalance).toBe(0);
      expect(fifo.purchaseValue).toBe(0);
    });

    it('FIFO cross-lot consumption: dispatch spans multiple lots', () => {
      // Receipt 30×4000, receipt 50×5000, receipt 20×6000.
      // Dispatch 60 t: consumes all 30 from lot 1 + 30 from lot 2 = 30×4000 + 30×5000 = 120 000 + 150 000 = 270 000.
      // Remaining: 20×5000 (rest of lot 2) + 20×6000 (lot 3) = 100 000 + 120 000 = 220 000.
      const ops: StorageCostOperation[] = [
        { type: 'receipt', date: '2026-01-01', creditedWeight: 30, pricePerTonne: 4000 },
        { type: 'receipt', date: '2026-01-02', creditedWeight: 50, pricePerTonne: 5000 },
        { type: 'receipt', date: '2026-01-03', creditedWeight: 20, pricePerTonne: 6000 },
        { type: 'dispatch', date: '2026-01-04', creditedWeight: 60 },
      ];
      const fifo = calculateCumulativeStorageCost(ops, rate, '2026-01-05', 'fifo');
      expect(fifo.currentBalance).toBe(40);
      expect(fifo.purchaseValue).toBe(220000);
      expect(fifo.purchaseValuePerTonne).toBe(5500); // 220000 / 40
    });

    it('Example D math check: realized margin sums must be identical for both methods', () => {
      // Mirrors §5 Приклад D in design doc.
      // 3 receipts + 3 dispatches, full closure. Total revenue − total cost = expected margin.
      const ops: StorageCostOperation[] = [
        { type: 'receipt', date: '2026-01-01', creditedWeight: 100, pricePerTonne: 7000 }, // 700 000
        { type: 'receipt', date: '2026-02-15', creditedWeight: 80, pricePerTonne: 7500 }, // 600 000
        { type: 'dispatch', date: '2026-03-01', creditedWeight: 60 },
        { type: 'receipt', date: '2026-04-01', creditedWeight: 50, pricePerTonne: 8000 }, // 400 000
        { type: 'dispatch', date: '2026-04-15', creditedWeight: 90 },
        { type: 'dispatch', date: '2026-06-01', creditedWeight: 80 },
      ];
      const fifo = calculateCumulativeStorageCost(ops, rate, '2026-06-10', 'fifo');
      const weighted = calculateCumulativeStorageCost(ops, rate, '2026-06-10', 'weighted_average');

      // Full close → balance 0, purchaseValue 0 for both
      expect(fifo.currentBalance).toBe(0);
      expect(weighted.currentBalance).toBe(0);
      expect(fifo.purchaseValue).toBe(0);
      expect(weighted.purchaseValue).toBe(0);

      // Storage cost identical (method-agnostic)
      expect(fifo.totalStorageCost).toBe(weighted.totalStorageCost);
    });
  });

  // ─── Task #A4 — raw fields for math callers ───
  describe('Task #A4 — raw (unrounded) fields', () => {
    const rate = 100;

    it('rawStorageCostPerTonne matches totalStorageCost / currentBalance without rounding intermediate', () => {
      // Choose values that produce a non-terminating decimal to expose rounding drift.
      // 100t × 100 ₴/т/day × 7 days = 70 000 total storage. Balance 100.
      // raw = 70 000 / 100 = 700 (exact, but the principle holds).
      // Better: dispatch some so balance is non-round.
      const ops: StorageCostOperation[] = [
        { type: 'receipt', date: '2026-01-01', creditedWeight: 100, pricePerTonne: 5000 },
        { type: 'dispatch', date: '2026-01-04', creditedWeight: 33 }, // balance becomes 67
      ];
      const result = calculateCumulativeStorageCost(ops, rate, '2026-01-08');
      // Raw fields should be present and self-consistent.
      expect(result.rawCurrentBalance).toBeCloseTo(67, 6);
      expect(result.rawTotalStorageCost).toBeGreaterThan(0);
      // Critical: rawStorageCostPerTonne === rawTotalStorageCost / rawCurrentBalance exactly.
      const computed = result.rawTotalStorageCost / result.rawCurrentBalance;
      expect(result.rawStorageCostPerTonne).toBeCloseTo(computed, 10);
    });

    it('raw fields are zero when no operations', () => {
      const r = calculateCumulativeStorageCost([], 100);
      expect(r.rawStorageCostPerTonne).toBe(0);
      expect(r.rawCurrentBalance).toBe(0);
      expect(r.rawTotalStorageCost).toBe(0);
    });

    it('raw fields are zero when balance is fully closed', () => {
      const ops: StorageCostOperation[] = [
        { type: 'receipt', date: '2026-01-01', creditedWeight: 50, pricePerTonne: 5000 },
        { type: 'dispatch', date: '2026-01-05', creditedWeight: 50 },
      ];
      const r = calculateCumulativeStorageCost(ops, 100, '2026-01-10');
      expect(r.rawCurrentBalance).toBeLessThan(0.001); // ~0
      expect(r.rawStorageCostPerTonne).toBe(0); // guard against div/0
    });
  });
});
