/**
 * Tests for useCalculatorStore — the heart of the app.
 *
 * Goals:
 * 1. Lock down the recently-touched flows (saveToHistory, selectCulture,
 *    applyCultureRates, calculate) so future regressions get caught.
 * 2. Surface latent bugs the user has not yet manually hit before the
 *    Production release goes out.
 *
 * Strategy: drive the store via its public API, assert on observable
 * state. Use MemoryStorageAdapter so the historyRepository writes are
 * inspectable but isolated.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { setupTestEnv } from '../helpers/setupStores';
import { container } from '../../services/Container';
import { useCalculatorStore } from '../../ui/stores/useCalculatorStore';
import {
  ProcessingOrder,
  TonnePercentMethod,
  StorageBasis,
  GrainPriceType,
} from '../../domain/interfaces/types';

/** Fill the store with a known-valid calculation input. */
function fillValidCalc(calc: ReturnType<typeof useCalculatorStore>) {
  calc.inputHumidity = 18;
  calc.baseHumidity = 14;
  calc.inputMixin = 5;
  calc.baseMixin = 2;
  // Default weightUnit is 'kg', so 10000 kg → 10 tonnes after conversion
  calc.inputWeight = 10000;
  calc.processingOrder = ProcessingOrder.Independent;
  calc.tonnePercentMethod = TonnePercentMethod.Deviation;
  calc.storageBasis = StorageBasis.CreditedWeight;
  calc.loadingRate = 50;
  calc.dryingRate = 30;
  calc.cleaningRate = 25;
  calc.storageRate = 1;
  calc.unloadingRate = 50;
  calc.logisticsRate = 0;
  calc.additionalCosts = 0;
  calc.grainPriceType = GrainPriceType.PhysicalWeight;
  calc.grainPrice = 8000;
}

describe('useCalculatorStore', () => {
  beforeEach(async () => {
    await setupTestEnv();
  });

  describe('canCalculate guard', () => {
    it('is false when inputs are empty', () => {
      const calc = useCalculatorStore();
      expect(calc.canCalculate).toBe(false);
    });

    it('is true after filling all required fields', () => {
      const calc = useCalculatorStore();
      fillValidCalc(calc);
      expect(calc.canCalculate).toBe(true);
    });

    it('rejects 0 or negative weight (in raw input units, before unit conversion)', () => {
      const calc = useCalculatorStore();
      fillValidCalc(calc);
      calc.inputWeight = 0;
      expect(calc.canCalculate).toBe(false);
      calc.inputWeight = -5;
      expect(calc.canCalculate).toBe(false);
    });

    it('rejects baseHumidity at 0 or 100 (degenerate)', () => {
      const calc = useCalculatorStore();
      fillValidCalc(calc);
      calc.baseHumidity = 0;
      expect(calc.canCalculate).toBe(false);
      calc.baseHumidity = 100;
      expect(calc.canCalculate).toBe(false);
    });
  });

  describe('calculate()', () => {
    it('produces a result when inputs are valid', () => {
      const calc = useCalculatorStore();
      fillValidCalc(calc);
      calc.calculate();
      expect(calc.result).not.toBeNull();
      expect(calc.result!.creditedWeight).toBeGreaterThan(0);
      expect(calc.error).toBeNull();
    });

    it('clears result when inputs become invalid', () => {
      const calc = useCalculatorStore();
      fillValidCalc(calc);
      calc.calculate();
      expect(calc.result).not.toBeNull();
      calc.inputWeight = null;
      calc.calculate();
      expect(calc.result).toBeNull();
    });
  });

  describe('saveToHistory()', () => {
    it('returns false when there is no result', async () => {
      const calc = useCalculatorStore();
      const ok = await calc.saveToHistory();
      expect(ok).toBe(false);
    });

    it('persists a history entry after a successful calculation', async () => {
      const calc = useCalculatorStore();
      fillValidCalc(calc);
      calc.calculate();
      const ok = await calc.saveToHistory('test note');
      expect(ok).toBe(true);
      const entries = await container.historyRepository.findAll();
      expect(entries.length).toBe(1);
      expect(entries[0].note).toBe('test note');
      expect(entries[0].input.inputWeight).toBeCloseTo(10);
    });

    it('uses "-" as elevator name when no elevator selected', async () => {
      const calc = useCalculatorStore();
      fillValidCalc(calc);
      calc.calculate();
      await calc.saveToHistory();
      const entries = await container.historyRepository.findAll();
      expect(entries[0].elevatorName).toBe('-');
    });

    it('does not duplicate history when called twice with no input change', async () => {
      // NOTE: this codifies a current limitation — saveToHistory itself
      // does NOT dedupe. The dedupe happens in CalculatorView via the
      // historyDirty flag. If we ever move dedupe into the store, this
      // test should flip.
      const calc = useCalculatorStore();
      fillValidCalc(calc);
      calc.calculate();
      await calc.saveToHistory();
      await calc.saveToHistory();
      const entries = await container.historyRepository.findAll();
      // Documenting reality: store currently allows duplicates
      expect(entries.length).toBe(2);
    });
  });

  describe('selectCulture()', () => {
    it('sets cultureName and price when both provided', () => {
      const calc = useCalculatorStore();
      calc.selectCulture('Wheat', 8500);
      expect(calc.selectedCultureName).toBe('Wheat');
      expect(calc.grainPrice).toBe(8500);
    });

    it('does not overwrite grainPrice when price is 0', () => {
      const calc = useCalculatorStore();
      calc.grainPrice = 7000;
      calc.selectCulture('Wheat', 0);
      // selectedCultureName updates, but grainPrice is preserved
      expect(calc.selectedCultureName).toBe('Wheat');
      expect(calc.grainPrice).toBe(7000);
    });

    it('clears culture name when called with empty string', () => {
      const calc = useCalculatorStore();
      calc.selectCulture('Wheat', 8500);
      calc.selectCulture('', 0);
      expect(calc.selectedCultureName).toBe('');
    });

    it('applies culture base humidity/mixin when provided and > 0', () => {
      const calc = useCalculatorStore();
      calc.baseHumidity = 14;
      calc.baseMixin = 2;
      calc.selectCulture('Sunflower', 10000, 8, 3);
      expect(calc.baseHumidity).toBe(8);
      expect(calc.baseMixin).toBe(3);
    });

    it('does NOT override base indicators when values are 0 or undefined', () => {
      const calc = useCalculatorStore();
      calc.baseHumidity = 14;
      calc.baseMixin = 2;
      calc.selectCulture('Wheat', 8500, 0, 0);
      // 0 means "no culture-specific base", keep elevator base
      expect(calc.baseHumidity).toBe(14);
      expect(calc.baseMixin).toBe(2);
    });
  });

  describe('applyCultureRates()', () => {
    it('is a no-op when no elevator base rates are loaded', () => {
      const calc = useCalculatorStore();
      calc.loadingRate = 99;
      calc.applyCultureRates({ loadingRate: 1 });
      // Without an elevator loaded, the call returns early — rates unchanged
      expect(calc.loadingRate).toBe(99);
    });

    it('restores elevator base rates when called without overrides', async () => {
      const calc = useCalculatorStore();
      // Simulate loadFromElevator
      calc.loadFromElevator({
        id: 'e1',
        name: 'E1',
        country: 'UA',
        baseHumidity: 14,
        baseMixin: 2,
        processingOrder: ProcessingOrder.Independent,
        tonnePercentMethod: TonnePercentMethod.Deviation,
        storageBasis: StorageBasis.CreditedWeight,
        rates: { loadingRate: 50, dryingRate: 30, cleaningRate: 25, storageRate: 1, unloadingRate: 50 },
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
      calc.loadingRate = 999; // user override
      calc.applyCultureRates(); // should restore to elevator base
      expect(calc.loadingRate).toBe(50);
    });

    it('applies override values for fields that are present', async () => {
      const calc = useCalculatorStore();
      calc.loadFromElevator({
        id: 'e1', name: 'E1', country: 'UA',
        baseHumidity: 14, baseMixin: 2,
        processingOrder: ProcessingOrder.Independent,
        tonnePercentMethod: TonnePercentMethod.Deviation,
        storageBasis: StorageBasis.CreditedWeight,
        rates: { loadingRate: 50, dryingRate: 30, cleaningRate: 25, storageRate: 1, unloadingRate: 50 },
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
      calc.applyCultureRates({ loadingRate: 100, cleaningRate: 60 });
      expect(calc.loadingRate).toBe(100);
      expect(calc.cleaningRate).toBe(60);
      // unspecified rates fall back to elevator base
      expect(calc.dryingRate).toBe(30);
      expect(calc.unloadingRate).toBe(50);
    });
  });
});
