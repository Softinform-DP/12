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
});
