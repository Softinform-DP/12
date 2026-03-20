import { describe, it, expect } from 'vitest';
import { UAEngine } from '../../domain/engines/UAEngine';
import {
  ProcessingOrder,
  TonnePercentMethod,
  StorageBasis,
  GrainPriceType,
} from '../../domain/interfaces/types';
import type { CalculationInput } from '../../domain/interfaces/types';

const engine = new UAEngine();

/**
 * Minimal valid default input. Tests override only what they need.
 */
function makeInput(overrides: Partial<CalculationInput> = {}): CalculationInput {
  return {
    inputHumidity: 16,
    baseHumidity: 14,
    inputMixin: 3,
    baseMixin: 1,
    inputWeight: 100,
    storageTime: 30,
    processingOrder: ProcessingOrder.Independent,
    tonnePercentMethod: TonnePercentMethod.Duval,
    storageBasis: StorageBasis.CreditedWeight,
    rates: {
      loadingRate: 50,
      dryingRate: 30,
      cleaningRate: 25,
      storageRate: 2,
      unloadingRate: 40,
    },
    additionalCosts: 0,
    logisticsRate: 0,
    grainPriceType: GrainPriceType.PhysicalWeight,
    grainPrice: 0,
    ...overrides,
  };
}

describe('UAEngine – edge cases', () => {

  // ── 1. Zero weight ───────────────────────────────────────────────
  describe('1. Zero weight input', () => {
    it('returns all-zero monetary results without throwing', () => {
      const result = engine.calculate(makeInput({ inputWeight: 0 }));
      expect(result.creditedWeight).toBe(0);
      expect(result.loadingCost).toBe(0);
      expect(result.dryingCost).toBe(0);
      expect(result.cleaningCost).toBe(0);
      expect(result.storageCost).toBe(0);
      expect(result.unloadingCost).toBe(0);
      expect(result.totalCost).toBe(0);
    });

    it('returns zero tonne-percents for zero weight', () => {
      const result = engine.calculate(makeInput({ inputWeight: 0 }));
      expect(result.dryingTonnePercents).toBe(0);
      expect(result.cleaningTonnePercents).toBe(0);
    });
  });

  // ── 2. Very small weight ─────────────────────────────────────────
  describe('2. Very small weight (0.001 tonnes)', () => {
    it('calculates without throwing and produces consistent results', () => {
      const result = engine.calculate(makeInput({ inputWeight: 0.001 }));
      // humidityLossPercent = round(100*(16-14)/(100-14), 2) = 2.33
      // mixinLossPercent = round((100-2.33)*(3-1)/(100-1), 2) = 1.97
      // creditedWeight = round(0.001 - 0.001*(2.33+1.97)/100, 3) = round(0.001 - 0.0000430, 3) = round(0.000957, 3) = 0.001
      expect(result.creditedWeight).toBeGreaterThanOrEqual(0);
      expect(result.creditedWeight).toBeLessThanOrEqual(0.001);
      expect(result.loadingCost).toBeCloseTo(0.001 * 50, 5);
    });
  });

  // ── 3. Very large weight ─────────────────────────────────────────
  describe('3. Very large weight (999999 tonnes)', () => {
    it('scales proportionally from a 100-tonne baseline', () => {
      const base = engine.calculate(makeInput({ inputWeight: 100 }));
      const large = engine.calculate(makeInput({ inputWeight: 999999 }));
      const factor = 999999 / 100;

      // Loading cost scales linearly with input weight
      expect(large.loadingCost).toBeCloseTo(base.loadingCost * factor, 1);
      // Credited weight scales linearly too
      expect(large.creditedWeight).toBeCloseTo(base.creditedWeight * factor, 1);
    });

    it('does not produce NaN or Infinity for large weight', () => {
      const result = engine.calculate(makeInput({ inputWeight: 999999 }));
      for (const key of Object.keys(result) as (keyof typeof result)[]) {
        const val = result[key];
        if (typeof val === 'number') {
          expect(Number.isFinite(val)).toBe(true);
        }
      }
    });
  });

  // ── 4. Humidity equals base humidity ────────────────────────────
  describe('4. Humidity equals base humidity (no drying needed)', () => {
    it('produces zero humidity loss percent', () => {
      const result = engine.calculate(makeInput({ inputHumidity: 14, baseHumidity: 14 }));
      expect(result.humidityLossPercent).toBe(0);
    });

    it('produces zero drying tonne-percents', () => {
      const result = engine.calculate(makeInput({ inputHumidity: 14, baseHumidity: 14 }));
      expect(result.dryingTonnePercents).toBe(0);
    });

    it('produces zero drying cost', () => {
      const result = engine.calculate(makeInput({ inputHumidity: 14, baseHumidity: 14 }));
      expect(result.dryingCost).toBe(0);
    });
  });

  // ── 5. Mixin equals base mixin ───────────────────────────────────
  describe('5. Mixin equals base mixin (no cleaning needed)', () => {
    it('produces zero mixin loss percent', () => {
      const result = engine.calculate(makeInput({ inputMixin: 1, baseMixin: 1 }));
      expect(result.mixinLossPercent).toBe(0);
    });

    it('produces zero cleaning tonne-percents', () => {
      const result = engine.calculate(makeInput({ inputMixin: 1, baseMixin: 1 }));
      expect(result.cleaningTonnePercents).toBe(0);
    });

    it('produces zero cleaning cost', () => {
      const result = engine.calculate(makeInput({ inputMixin: 1, baseMixin: 1 }));
      expect(result.cleaningCost).toBe(0);
    });
  });

  // ── 6. Humidity less than base (negative Duval → clamp to 0) ────
  describe('6. Humidity below base (negative drying cost clamped to 0)', () => {
    it('clamps drying cost to 0 when inputHumidity < baseHumidity', () => {
      const result = engine.calculate(makeInput({ inputHumidity: 10, baseHumidity: 14 }));
      expect(result.dryingCost).toBe(0);
    });

    it('clamps cleaning cost to 0 when inputMixin < baseMixin', () => {
      const result = engine.calculate(makeInput({ inputMixin: 0.5, baseMixin: 1 }));
      expect(result.cleaningCost).toBe(0);
    });

    it('does not throw and total cost is non-negative', () => {
      const result = engine.calculate(makeInput({
        inputHumidity: 10,
        baseHumidity: 14,
        inputMixin: 0.5,
        baseMixin: 1,
      }));
      expect(result.totalCost).toBeGreaterThanOrEqual(0);
    });
  });

  // ── 7. Storage time = 0 ──────────────────────────────────────────
  describe('7. Storage time = 0 (no storage cost)', () => {
    it('produces zero storage cost', () => {
      const result = engine.calculate(makeInput({ storageTime: 0 }));
      expect(result.storageCost).toBe(0);
    });

    it('total cost still contains loading, drying, cleaning and unloading', () => {
      const result = engine.calculate(makeInput({ storageTime: 0 }));
      const expectedTotal = engine['round'](
        result.loadingCost + result.dryingCost + result.cleaningCost + result.unloadingCost,
        2
      );
      expect(result.totalCost).toBe(expectedTotal);
    });
  });

  // ── 8. All rates = 0 ─────────────────────────────────────────────
  describe('8. All rates = 0 (total cost = 0 + additionalCosts)', () => {
    const zeroRates = {
      loadingRate: 0,
      dryingRate: 0,
      cleaningRate: 0,
      storageRate: 0,
      unloadingRate: 0,
    };

    it('total cost equals additionalCosts when all rates are 0 and no extras', () => {
      const result = engine.calculate(makeInput({ rates: zeroRates }));
      expect(result.totalCost).toBe(0);
    });

    it('total cost equals additionalCosts when all rates are 0', () => {
      const result = engine.calculate(makeInput({ rates: zeroRates, additionalCosts: 500 }));
      expect(result.totalCost).toBe(500);
    });
  });

  // ── 9. Boundary humidity values ──────────────────────────────────
  describe('9. Boundary humidity values', () => {
    it('handles inputHumidity = 0 without throwing', () => {
      // 0 < baseHumidity → humidity loss will be negative → clamped to 0
      const result = engine.calculate(makeInput({ inputHumidity: 0, baseHumidity: 14 }));
      expect(result.dryingCost).toBe(0);
    });

    it('handles inputHumidity = 99.99 without throwing', () => {
      const result = engine.calculate(makeInput({ inputHumidity: 99.99, baseHumidity: 14 }));
      expect(result.humidityLossPercent).toBeGreaterThan(0);
      expect(result.creditedWeight).toBeGreaterThanOrEqual(0);
    });

    it('handles inputHumidity = 100 (max allowed) without throwing', () => {
      // 100 is <= 100 so passes validation; baseHumidity must be < 100
      const result = engine.calculate(makeInput({ inputHumidity: 100, baseHumidity: 14 }));
      expect(result.humidityLossPercent).toBeGreaterThan(0);
    });

    it('rejects inputHumidity > 100', () => {
      expect(() => engine.calculate(makeInput({ inputHumidity: 100.01 }))).toThrow();
    });

    it('rejects baseHumidity = 100 (division by zero guard)', () => {
      expect(() => engine.calculate(makeInput({ baseHumidity: 100 }))).toThrow();
    });
  });

  // ── 10. Round-trip consistency ───────────────────────────────────
  describe('10. Round-trip: creditedWeight < inputWeight when humidity and mixin are above base', () => {
    it('credited weight is less than input weight for normal above-base conditions', () => {
      // inputHumidity > baseHumidity AND inputMixin > baseMixin → losses > 0
      const result = engine.calculate(makeInput({
        inputHumidity: 18,
        baseHumidity: 14,
        inputMixin: 3,
        baseMixin: 1,
        inputWeight: 100,
      }));
      expect(result.creditedWeight).toBeLessThan(100);
    });

    it('credited weight equals input weight when actual = base for both humidity and mixin', () => {
      const result = engine.calculate(makeInput({
        inputHumidity: 14,
        baseHumidity: 14,
        inputMixin: 1,
        baseMixin: 1,
        inputWeight: 100,
      }));
      expect(result.creditedWeight).toBe(100);
    });

    it('totalCost is consistent sum of its parts', () => {
      const result = engine.calculate(makeInput({ additionalCosts: 250 }));
      const sum = engine['round'](
        result.loadingCost + result.dryingCost + result.cleaningCost +
        result.storageCost + result.unloadingCost + 250,
        2
      );
      expect(result.totalCost).toBe(sum);
    });
  });

  // ── 11. Validation: negative values and boundary guards ─────────
  describe('11. Validation guards', () => {
    it('rejects negative inputHumidity', () => {
      expect(() => engine.calculate(makeInput({ inputHumidity: -1 }))).toThrow();
    });

    it('rejects negative baseHumidity', () => {
      expect(() => engine.calculate(makeInput({ baseHumidity: -1 }))).toThrow();
    });

    it('rejects negative inputMixin', () => {
      expect(() => engine.calculate(makeInput({ inputMixin: -1 }))).toThrow();
    });

    it('rejects negative baseMixin', () => {
      expect(() => engine.calculate(makeInput({ baseMixin: -1 }))).toThrow();
    });

    it('rejects baseMixin >= 100 (division by zero guard)', () => {
      expect(() => engine.calculate(makeInput({ baseMixin: 100 }))).toThrow();
    });

    it('rejects inputMixin > 100', () => {
      expect(() => engine.calculate(makeInput({ inputMixin: 101 }))).toThrow();
    });

    it('rejects negative storageTime', () => {
      expect(() => engine.calculate(makeInput({ storageTime: -1 }))).toThrow();
    });

    it('rejects negative inputWeight', () => {
      expect(() => engine.calculate(makeInput({ inputWeight: -0.001 }))).toThrow();
    });
  });

  // ── 12. DeviationWithDuvalWriteoff method ──────────────────────
  describe('12. DeviationWithDuvalWriteoff – Independent processing', () => {
    it('TP uses deviation percent, not Duval', () => {
      const result = engine.calculate(makeInput({
        processingOrder: ProcessingOrder.Independent,
        tonnePercentMethod: TonnePercentMethod.DeviationWithDuvalWriteoff,
      }));
      // Deviation: (16-14) * 100 = 200
      expect(result.dryingTonnePercents).toBe(200);
      // Deviation: (3-1) * 100 = 200
      expect(result.cleaningTonnePercents).toBe(200);
    });

    it('credited weight still uses Duval (not deviation)', () => {
      const result = engine.calculate(makeInput({
        processingOrder: ProcessingOrder.Independent,
        tonnePercentMethod: TonnePercentMethod.DeviationWithDuvalWriteoff,
      }));
      // Duval-based credited weight is same regardless of TP method
      expect(result.humidityLossPercent).toBe(2.33);
      expect(result.mixinLossPercent).toBe(1.97);
      expect(result.creditedWeight).toBe(95.7);
    });
  });

  // ── 13. DeviationWithDuvalWriteoff + CleaningAfterDrying ───────
  describe('13. DeviationWithDuvalWriteoff + CleaningAfterDrying', () => {
    it('drying TP uses deviation, weight reduction uses Duval', () => {
      const result = engine.calculate(makeInput({
        processingOrder: ProcessingOrder.CleaningAfterDrying,
        tonnePercentMethod: TonnePercentMethod.DeviationWithDuvalWriteoff,
      }));
      // Drying: deviation (16-14) * 100 = 200
      expect(result.dryingTonnePercents).toBe(200);
      // Weight after drying: Duval H_loss = 2.33, so weight = 100 - 2.33/100*100 = 97.67
      // Cleaning: deviation (3-1) * 97.67 = 195.34
      expect(result.cleaningTonnePercents).toBe(195.34);
    });
  });

  // ── 14. Opposite grain price edge cases ────────────────────────
  describe('14. Opposite grain price edge cases', () => {
    it('returns 0 when creditedWeight = 0 and priceType is PhysicalWeight', () => {
      const result = engine.calculate(makeInput({
        inputWeight: 0,
        grainPrice: 5000,
        grainPriceType: GrainPriceType.PhysicalWeight,
      }));
      // creditedWeight is 0 → division by zero guard should return 0
      expect(result.oppositeGrainPrice).toBe(0);
    });

    it('returns 0 when inputWeight = 0 and priceType is CreditedWeight', () => {
      const result = engine.calculate(makeInput({
        inputWeight: 0,
        grainPrice: 5000,
        grainPriceType: GrainPriceType.CreditedWeight,
      }));
      expect(result.oppositeGrainPrice).toBe(0);
    });

    it('returns 0 when grainPrice is negative', () => {
      // grainPrice <= 0 → returns 0
      const result = engine.calculate(makeInput({ grainPrice: -100 }));
      expect(result.oppositeGrainPrice).toBe(0);
    });

    it('PhysicalWeight → CreditedWeight price conversion is correct', () => {
      // No losses: inputH = baseH, inputM = baseM → creditedWeight = inputWeight
      const result = engine.calculate(makeInput({
        inputHumidity: 14,
        inputMixin: 1,
        inputWeight: 100,
        grainPrice: 5000,
        grainPriceType: GrainPriceType.PhysicalWeight,
      }));
      // creditedWeight = 100 (no losses)
      // oppositePrice = (100 * 5000 + totalCost) / 100 = 5000 + totalCost/100
      expect(result.creditedWeight).toBe(100);
      expect(result.oppositeGrainPrice).toBe(
        engine['round']((100 * 5000 + result.totalCost) / 100, 2)
      );
      // Credited price must be >= physical price (adds costs)
      expect(result.oppositeGrainPrice).toBeGreaterThanOrEqual(5000);
    });

    it('CreditedWeight → PhysicalWeight price conversion is correct', () => {
      const result = engine.calculate(makeInput({
        inputHumidity: 14,
        inputMixin: 1,
        inputWeight: 100,
        grainPrice: 6000,
        grainPriceType: GrainPriceType.CreditedWeight,
      }));
      // creditedWeight = 100, totalCost > 0
      // oppositePrice = (100 * 6000 - totalCost) / 100 = 6000 - totalCost/100
      expect(result.creditedWeight).toBe(100);
      expect(result.oppositeGrainPrice).toBe(
        engine['round']((100 * 6000 - result.totalCost) / 100, 2)
      );
      // Physical price must be <= credited price (subtracts costs)
      expect(result.oppositeGrainPrice).toBeLessThanOrEqual(6000);
    });

    it('round-trip: Physical→Credited→Physical gives original price', () => {
      // With losses, the round-trip should be approximately equal
      const input1 = makeInput({
        inputHumidity: 20,
        inputMixin: 5,
        inputWeight: 100,
        grainPrice: 5000,
        grainPriceType: GrainPriceType.PhysicalWeight,
      });
      const result1 = engine.calculate(input1);
      const creditedPrice = result1.oppositeGrainPrice;

      // Now reverse: use credited price to get physical
      const input2 = makeInput({
        inputHumidity: 20,
        inputMixin: 5,
        inputWeight: 100,
        grainPrice: creditedPrice,
        grainPriceType: GrainPriceType.CreditedWeight,
      });
      const result2 = engine.calculate(input2);
      // Should get back ~5000 (within rounding tolerance)
      expect(Math.abs(result2.oppositeGrainPrice - 5000)).toBeLessThan(0.1);
    });
  });

  // ── 15. Storage PhysicalMinusDrying when humidity <= base ──────
  describe('15. Storage PhysicalMinusDrying when no drying needed', () => {
    it('equals PhysicalWeight when inputHumidity = baseHumidity', () => {
      const result = engine.calculate(makeInput({
        inputHumidity: 14,
        baseHumidity: 14,
        storageBasis: StorageBasis.PhysicalMinusDrying,
      }));
      // No humidity loss → PhysicalMinusDrying = PhysicalWeight
      expect(result.storageCost).toBe(100 * 30 * 2); // 6000
    });

    it('equals PhysicalWeight when inputHumidity < baseHumidity', () => {
      const result = engine.calculate(makeInput({
        inputHumidity: 10,
        baseHumidity: 14,
        storageBasis: StorageBasis.PhysicalMinusDrying,
      }));
      // Duval returns 0 when actual < base → weight = inputWeight
      expect(result.storageCost).toBe(100 * 30 * 2); // 6000
    });
  });

  // ── 16. All processing orders produce same credited weight ─────
  describe('16. Credited weight invariant across processing orders', () => {
    it('all three processing orders yield identical creditedWeight', () => {
      const orders = [
        ProcessingOrder.Independent,
        ProcessingOrder.DryingAfterCleaning,
        ProcessingOrder.CleaningAfterDrying,
      ];
      const results = orders.map(order =>
        engine.calculate(makeInput({ processingOrder: order }))
      );
      expect(results[0].creditedWeight).toBe(results[1].creditedWeight);
      expect(results[1].creditedWeight).toBe(results[2].creditedWeight);
    });

    it('humidity and mixin loss percents are same regardless of processing order', () => {
      const orders = [
        ProcessingOrder.Independent,
        ProcessingOrder.DryingAfterCleaning,
        ProcessingOrder.CleaningAfterDrying,
      ];
      const results = orders.map(order =>
        engine.calculate(makeInput({ processingOrder: order }))
      );
      expect(results[0].humidityLossPercent).toBe(results[1].humidityLossPercent);
      expect(results[0].mixinLossPercent).toBe(results[2].mixinLossPercent);
    });
  });

  // ── 17. Extreme humidity (near 100%) ───────────────────────────
  describe('17. Extreme humidity near 100%', () => {
    it('creditedWeight approaches 0 with very high humidity and mixin', () => {
      const result = engine.calculate(makeInput({
        inputHumidity: 99,
        baseHumidity: 14,
        inputMixin: 99,
        baseMixin: 1,
      }));
      expect(result.creditedWeight).toBeGreaterThanOrEqual(0);
      expect(result.creditedWeight).toBeLessThan(5);
    });

    it('does not produce NaN or Infinity', () => {
      const result = engine.calculate(makeInput({
        inputHumidity: 99.99,
        baseHumidity: 14,
        inputMixin: 99,
        baseMixin: 1,
      }));
      for (const key of Object.keys(result) as (keyof typeof result)[]) {
        const val = result[key];
        if (typeof val === 'number') {
          expect(Number.isFinite(val)).toBe(true);
        }
      }
    });
  });

  // ── 18. Additional costs only ──────────────────────────────────
  describe('18. Additional costs only (all inputs minimal, additionalCosts = 1000)', () => {
    it('total cost includes the flat additional cost', () => {
      const result = engine.calculate(makeInput({
        inputHumidity: 14,
        baseHumidity: 14,
        inputMixin: 1,
        baseMixin: 1,
        inputWeight: 0,
        storageTime: 0,
        rates: {
          loadingRate: 0,
          dryingRate: 0,
          cleaningRate: 0,
          storageRate: 0,
          unloadingRate: 0,
        },
        additionalCosts: 1000,
      }));
      expect(result.totalCost).toBe(1000);
    });

    it('adds additionalCosts on top of service costs', () => {
      const withoutExtra = engine.calculate(makeInput({ additionalCosts: 0 }));
      const withExtra = engine.calculate(makeInput({ additionalCosts: 1000 }));
      expect(withExtra.totalCost).toBe(
        engine['round'](withoutExtra.totalCost + 1000, 2)
      );
    });
  });

});
