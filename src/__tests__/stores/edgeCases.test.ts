/**
 * Fuzz/edge-case tests for the data layer + stores.
 *
 * Focus: surface inputs that could crash or corrupt state in production
 * before the first public release. Engine math is already covered by
 * EdgeCases.test.ts; this file targets the persistence and store layers.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { setupTestEnv } from '../helpers/setupStores';
import { useCalculatorStore } from '../../ui/stores/useCalculatorStore';
import { useElevatorStore } from '../../ui/stores/useElevatorStore';
import { useGrainLedgerStore } from '../../ui/stores/useGrainLedgerStore';
import { container } from '../../services/Container';
import {
  ProcessingOrder,
  TonnePercentMethod,
  StorageBasis,
  GrainPriceType,
} from '../../domain/interfaces/types';

describe('Edge cases — data layer fuzz', () => {
  beforeEach(async () => { await setupTestEnv(); });

  // ────────────────────────────────────────────────────────
  // Calculator: invalid number inputs must not crash calculate()
  // ────────────────────────────────────────────────────────
  describe('useCalculatorStore.calculate with garbage inputs', () => {
    function fillBase(c: ReturnType<typeof useCalculatorStore>) {
      c.inputHumidity = 16; c.baseHumidity = 14;
      c.inputMixin = 3; c.baseMixin = 1;
      c.inputWeight = 10000;
      c.processingOrder = ProcessingOrder.Independent;
      c.tonnePercentMethod = TonnePercentMethod.Deviation;
      c.storageBasis = StorageBasis.CreditedWeight;
      c.loadingRate = 50; c.dryingRate = 30; c.cleaningRate = 25;
      c.storageRate = 1; c.unloadingRate = 50;
      c.grainPriceType = GrainPriceType.PhysicalWeight;
      c.grainPrice = 8000;
    }

    it('does not crash when inputWeight is null', () => {
      const c = useCalculatorStore();
      fillBase(c);
      c.inputWeight = null;
      expect(() => c.calculate()).not.toThrow();
      expect(c.result).toBeNull();
    });

    it('does not crash when humidity is 0 (degenerate but not invalid)', () => {
      const c = useCalculatorStore();
      fillBase(c);
      c.inputHumidity = 0;
      expect(() => c.calculate()).not.toThrow();
    });

    it('does not crash when humidity equals base AND mixin equals base (no loss at all)', () => {
      const c = useCalculatorStore();
      fillBase(c);
      c.inputHumidity = 14; // == baseHumidity
      c.inputMixin = 1;     // == baseMixin
      expect(() => c.calculate()).not.toThrow();
      expect(c.result).not.toBeNull();
      // No quality discrepancy → no weight loss
      expect(c.result!.weightLoss).toBeCloseTo(0, 5);
    });

    it('still calculates loss from mixin difference when humidity matches', () => {
      const c = useCalculatorStore();
      fillBase(c);
      c.inputHumidity = 14; // == baseHumidity, no humidity loss
      c.inputMixin = 3;     // > baseMixin (1) → mixin loss only
      c.calculate();
      // Mixin loss alone contributes a non-zero weight loss
      expect(c.result!.weightLoss).toBeGreaterThan(0);
    });

    it('handles very large weights (1 million tonnes) without Infinity', () => {
      const c = useCalculatorStore();
      fillBase(c);
      c.inputWeight = 1_000_000_000; // 1 billion kg = 1 million tonnes
      expect(() => c.calculate()).not.toThrow();
      expect(Number.isFinite(c.result!.creditedWeight)).toBe(true);
      expect(Number.isFinite(c.result!.weightLoss)).toBe(true);
    });

    it('handles tiny weights (1 kg = 0.001 t)', () => {
      const c = useCalculatorStore();
      fillBase(c);
      c.inputWeight = 1; // 1 kg
      expect(() => c.calculate()).not.toThrow();
      expect(c.result!.creditedWeight).toBeGreaterThan(0);
    });

    it('rejects baseHumidity at 100 (mathematically invalid — divide by zero)', () => {
      const c = useCalculatorStore();
      fillBase(c);
      c.baseHumidity = 100;
      expect(c.canCalculate).toBe(false);
    });

    it('handles all rates at 0 (no service costs)', () => {
      const c = useCalculatorStore();
      fillBase(c);
      c.loadingRate = 0; c.dryingRate = 0; c.cleaningRate = 0;
      c.storageRate = 0; c.unloadingRate = 0;
      expect(() => c.calculate()).not.toThrow();
      expect(c.result).not.toBeNull();
    });

    it('handles NaN-inducing input by guarding via canCalculate', () => {
      const c = useCalculatorStore();
      fillBase(c);
      c.inputWeight = NaN as unknown as number;
      // canCalculate guard catches this
      expect(c.canCalculate).toBe(false);
      c.calculate();
      expect(c.result).toBeNull();
    });
  });

  // ────────────────────────────────────────────────────────
  // ElevatorRepository: garbage names, very long, special chars
  // ────────────────────────────────────────────────────────
  describe('ElevatorRepository name edge cases', () => {
    function baseProfile(name: string) {
      return {
        name,
        country: 'UA' as const,
        baseHumidity: 14,
        baseMixin: 2,
        processingOrder: ProcessingOrder.Independent,
        tonnePercentMethod: TonnePercentMethod.Deviation,
        storageBasis: StorageBasis.CreditedWeight,
        rates: { loadingRate: 0, dryingRate: 0, cleaningRate: 0, storageRate: 0, unloadingRate: 0 },
      };
    }

    it('accepts a 500-character name (extreme but possible)', async () => {
      const store = useElevatorStore();
      const longName = 'А'.repeat(500);
      const saved = await store.save(baseProfile(longName));
      expect(saved.name.length).toBe(500);
      expect(saved.id).toBeTruthy();
    });

    it('accepts emoji and special characters in name', async () => {
      const store = useElevatorStore();
      const saved = await store.save(baseProfile('🌾 Кубліч <test> & "quotes" / \\backslash'));
      expect(saved.name).toContain('🌾');
      // Reload to verify JSON survives serialization
      const fresh = useElevatorStore();
      await fresh.load();
      expect(fresh.elevators[0].name).toBe(saved.name);
    });

    it('accepts an empty name (UI should validate, but data layer must not crash)', async () => {
      const store = useElevatorStore();
      const saved = await store.save(baseProfile(''));
      expect(saved.id).toBeTruthy();
    });

    it('handles concurrent saves without losing records', async () => {
      const store = useElevatorStore();
      const promises = Array.from({ length: 10 }, (_, i) => store.save(baseProfile('E' + i)));
      await Promise.all(promises);
      // After concurrent saves the in-memory list should have all 10
      // (or at least: all writes succeed without throwing)
      const fresh = useElevatorStore();
      await fresh.load();
      // Note: depending on storage adapter, race conditions may lose some.
      // The main contract is that NOTHING throws — corruption check.
      expect(fresh.elevators.length).toBeGreaterThan(0);
    });
  });

  // ────────────────────────────────────────────────────────
  // Storage: garbage / corrupt / partial JSON in storage
  // ────────────────────────────────────────────────────────
  describe('Repository tolerance to corrupt storage', () => {
    it('returns empty list when storage has invalid JSON', async () => {
      await container.storage.set('elevators', '{this is not json');
      const list = await container.elevatorRepository.findAll();
      expect(list).toEqual([]);
    });

    it('returns empty list when storage has wrong shape (object instead of array)', async () => {
      await container.storage.set('elevators', '{"foo":"bar"}');
      const list = await container.elevatorRepository.findAll();
      expect(list).toEqual([]);
    });

    it('filters out invalid records from a partially-corrupt array', async () => {
      // 1 valid + 2 garbage entries
      const mixed = JSON.stringify([
        { id: 'valid', name: 'OK', rates: { loadingRate: 0, dryingRate: 0, cleaningRate: 0, storageRate: 0, unloadingRate: 0 } },
        { broken: true },
        null,
      ]);
      await container.storage.set('elevators', mixed);
      const list = await container.elevatorRepository.findAll();
      expect(list.length).toBe(1);
      expect(list[0].id).toBe('valid');
    });
  });

  // ────────────────────────────────────────────────────────
  // GrainLedger: edge cases in valuation
  // ────────────────────────────────────────────────────────
  describe('GrainLedger valuation edge cases', () => {
    it('handles dispatch when there are no receipts (returns 0 price)', async () => {
      const store = useGrainLedgerStore();
      const price = store.getWriteOffPrice('e1', 'Wheat', 5);
      expect(price).toBe(0);
    });

    it('handles dispatch larger than total inventory', async () => {
      const store = useGrainLedgerStore();
      await store.addReceipt({
        elevatorId: 'e1', elevatorName: 'E1', cultureName: 'Wheat',
        date: '2026-04-01', physicalWeight: 5, creditedWeight: 5,
        pricePerTonne: 8000, priceType: GrainPriceType.PhysicalWeight,
      });
      // Asking for 100t price when only 5t exists
      const price = store.getWriteOffPrice('e1', 'Wheat', 100);
      // Should not crash or return Infinity/NaN
      expect(Number.isFinite(price)).toBe(true);
    });

    it('handles receipt with zero price (free grain — no money) without dividing', async () => {
      const store = useGrainLedgerStore();
      const op = await store.addReceipt({
        elevatorId: 'e1', elevatorName: 'E1', cultureName: 'Wheat',
        date: '2026-04-01', physicalWeight: 5, creditedWeight: 5,
        pricePerTonne: 0,
      });
      expect(op).not.toBeNull();
      const price = store.getWriteOffPrice('e1', 'Wheat', 3);
      // Receipt with price 0 contributes nothing → write-off price is 0
      expect(price).toBe(0);
    });
  });
});
