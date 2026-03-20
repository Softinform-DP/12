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
    grainPrice: 5000,
    ...overrides,
  };
}

describe('UAEngine', () => {
  describe('Credited weight (Duval formula)', () => {
    it('calculates humidity loss percent correctly', () => {
      // 100 * (16 - 14) / (100 - 14) = 200 / 86 = 2.33
      const result = engine.calculate(makeInput());
      expect(result.humidityLossPercent).toBe(2.33);
    });

    it('calculates mixin loss percent correctly', () => {
      // (100 - 2.33) * (3 - 1) / (100 - 1) = 97.67 * 2 / 99 = 1.97
      const result = engine.calculate(makeInput());
      expect(result.mixinLossPercent).toBe(1.97);
    });

    it('calculates credited weight correctly', () => {
      // 100 - 100 * (2.33 + 1.97) / 100 = 100 - 4.30 = 95.7
      const result = engine.calculate(makeInput());
      expect(result.creditedWeight).toBe(95.7);
    });

    it('handles zero moisture difference', () => {
      const result = engine.calculate(makeInput({ inputHumidity: 14 }));
      expect(result.humidityLossPercent).toBe(0);
    });

    it('handles zero mixin difference', () => {
      const result = engine.calculate(makeInput({ inputMixin: 1 }));
      expect(result.mixinLossPercent).toBe(0);
    });

    it('handles high moisture (edge case)', () => {
      // 100 * (50 - 14) / (100 - 14) = 3600 / 86 = 41.86
      const result = engine.calculate(makeInput({ inputHumidity: 50 }));
      expect(result.humidityLossPercent).toBe(41.86);
    });
  });

  describe('Tonne-percents: Independent', () => {
    it('calculates drying TP by Duval', () => {
      // Duval: 100*(16-14)/(100-14) = 2.33 → 2.33 * 100 = 233
      const result = engine.calculate(makeInput({
        processingOrder: ProcessingOrder.Independent,
        tonnePercentMethod: TonnePercentMethod.Duval,
      }));
      expect(result.dryingTonnePercents).toBe(233);
    });

    it('calculates cleaning TP by Duval', () => {
      // Duval: 100*(3-1)/(100-1) = 200/99 = 2.02 → 2.02 * 100 = 202
      const result = engine.calculate(makeInput({
        processingOrder: ProcessingOrder.Independent,
        tonnePercentMethod: TonnePercentMethod.Duval,
      }));
      expect(result.cleaningTonnePercents).toBe(202);
    });

    it('calculates TP by deviation', () => {
      // Deviation: 16-14 = 2 → 2 * 100 = 200
      const result = engine.calculate(makeInput({
        processingOrder: ProcessingOrder.Independent,
        tonnePercentMethod: TonnePercentMethod.Deviation,
      }));
      expect(result.dryingTonnePercents).toBe(200);
      expect(result.cleaningTonnePercents).toBe(200);
    });
  });

  describe('Tonne-percents: Drying after Cleaning', () => {
    it('reduces weight before drying calculation (Duval)', () => {
      const result = engine.calculate(makeInput({
        processingOrder: ProcessingOrder.DryingAfterCleaning,
        tonnePercentMethod: TonnePercentMethod.Duval,
      }));
      // Cleaning TP (Duval): 2.02 * 100 = 202
      expect(result.cleaningTonnePercents).toBe(202);
      // Weight after cleaning uses simple deviation: 100 - (3-1)/100 * 100 = 98
      // Drying TP (Duval): 2.33 * 98 = 228.34
      expect(result.dryingTonnePercents).toBe(228.34);
    });

    it('reduces weight before drying calculation (Deviation)', () => {
      const result = engine.calculate(makeInput({
        processingOrder: ProcessingOrder.DryingAfterCleaning,
        tonnePercentMethod: TonnePercentMethod.Deviation,
      }));
      // Cleaning: (3-1) * 100 = 200
      expect(result.cleaningTonnePercents).toBe(200);
      // Weight after cleaning: 100 - 2/100 * 100 = 98
      // Drying: (16-14) * 98 = 196
      expect(result.dryingTonnePercents).toBe(196);
    });

    it('deviation with Duval writeoff method', () => {
      const result = engine.calculate(makeInput({
        processingOrder: ProcessingOrder.DryingAfterCleaning,
        tonnePercentMethod: TonnePercentMethod.DeviationWithDuvalWriteoff,
      }));
      // Cleaning cost: deviation (3-1) * 100 = 200
      expect(result.cleaningTonnePercents).toBe(200);
      // Weight after cleaning: Duval cleaning % = 2.02, so weight = 100 - 2.02/100*100 = 97.98
      // Drying cost: deviation (16-14) * 97.98 = 195.96
      expect(result.dryingTonnePercents).toBe(195.96);
    });
  });

  describe('Tonne-percents: Cleaning after Drying', () => {
    it('reduces weight before cleaning calculation (Duval)', () => {
      const result = engine.calculate(makeInput({
        processingOrder: ProcessingOrder.CleaningAfterDrying,
        tonnePercentMethod: TonnePercentMethod.Duval,
      }));
      // Drying TP (Duval): 2.33 * 100 = 233
      expect(result.dryingTonnePercents).toBe(233);
      // Weight after drying uses simple deviation: 100 - (16-14)/100 * 100 = 98
      // Cleaning TP (Duval): 2.02 * 98 = 197.96
      expect(result.cleaningTonnePercents).toBe(197.96);
    });
  });

  describe('Storage cost', () => {
    it('calculates on credited weight', () => {
      const result = engine.calculate(makeInput({
        storageBasis: StorageBasis.CreditedWeight,
      }));
      // Weight for storage = 100 - 100*(2.33 + 1.97)/100 = 95.7
      // Storage = 95.7 * 30 * 2 = 5742
      expect(result.storageCost).toBe(5742);
    });

    it('calculates on physical weight', () => {
      const result = engine.calculate(makeInput({
        storageBasis: StorageBasis.PhysicalWeight,
      }));
      // Storage = 100 * 30 * 2 = 6000
      expect(result.storageCost).toBe(6000);
    });

    it('calculates on physical minus drying', () => {
      const result = engine.calculate(makeInput({
        storageBasis: StorageBasis.PhysicalMinusDrying,
      }));
      // Weight = 100 - 100*2.33/100 = 97.67
      // Storage = 97.67 * 30 * 2 = 5860.2
      expect(result.storageCost).toBe(5860.2);
    });
  });

  describe('Total costs', () => {
    it('sums all costs correctly', () => {
      const result = engine.calculate(makeInput({
        storageBasis: StorageBasis.PhysicalWeight,
        additionalCosts: 500,
      }));
      const expected =
        result.loadingCost + result.dryingCost + result.cleaningCost +
        result.storageCost + result.unloadingCost + 500;
      expect(result.totalCost).toBe(engine['round'](expected, 2));
    });

    it('loading cost = inputWeight * loadingRate', () => {
      const result = engine.calculate(makeInput());
      expect(result.loadingCost).toBe(5000); // 100 * 50
    });

    it('unloading cost = creditedWeight * unloadingRate', () => {
      const result = engine.calculate(makeInput());
      expect(result.unloadingCost).toBe(3828); // 95.7 * 40
    });

    it('drying/cleaning costs are clamped to 0', () => {
      // If base > actual, the TP would be negative → cost should be 0
      const result = engine.calculate(makeInput({
        inputHumidity: 12,
        baseHumidity: 14,
        inputMixin: 0.5,
        baseMixin: 1,
      }));
      expect(result.dryingCost).toBe(0);
      expect(result.cleaningCost).toBe(0);
    });
  });

  describe('Opposite grain price', () => {
    it('calculates credited price from physical price', () => {
      const result = engine.calculate(makeInput({
        grainPriceType: GrainPriceType.PhysicalWeight,
        grainPrice: 5000,
        storageBasis: StorageBasis.PhysicalWeight,
      }));
      // oppPrice = (100 * 5000 + totalCost) / 95.7
      expect(result.oppositeGrainPrice).toBeGreaterThan(5000);
      expect(result.oppositeGrainPriceLabel).toBe('credited_weight');
    });

    it('calculates physical price from credited price', () => {
      const result = engine.calculate(makeInput({
        grainPriceType: GrainPriceType.CreditedWeight,
        grainPrice: 5500,
        storageBasis: StorageBasis.PhysicalWeight,
      }));
      // oppPrice = (95.7 * 5500 - totalCost) / 100
      expect(result.oppositeGrainPrice).toBeLessThan(5500);
      expect(result.oppositeGrainPriceLabel).toBe('physical_weight');
    });

    it('returns 0 when grain price is 0', () => {
      const result = engine.calculate(makeInput({ grainPrice: 0 }));
      expect(result.oppositeGrainPrice).toBe(0);
    });
  });

  describe('Validation', () => {
    it('rejects humidity > 100', () => {
      expect(() => engine.calculate(makeInput({ inputHumidity: 101 }))).toThrow();
    });

    it('rejects negative weight', () => {
      expect(() => engine.calculate(makeInput({ inputWeight: -1 }))).toThrow();
    });

    it('rejects base humidity = 100 (division by zero)', () => {
      expect(() => engine.calculate(makeInput({ baseHumidity: 100 }))).toThrow();
    });
  });

  describe('Rounding precision', () => {
    it('round(1.005, 2) = 1.01, not 1.00', () => {
      expect(engine['round'](1.005, 2)).toBe(1.01);
    });

    it('round(2.675, 2) = 2.68, not 2.67', () => {
      expect(engine['round'](2.675, 2)).toBe(2.68);
    });

    it('round(0.1 + 0.2, 2) = 0.3', () => {
      expect(engine['round'](0.1 + 0.2, 2)).toBe(0.3);
    });
  });

  describe('Cross-validation with old calculator', () => {
    /**
     * These test cases reproduce the exact scenarios from the old
     * softinform-calculator index.js to ensure backward compatibility.
     *
     * Old calculator values (from code analysis):
     * - humidity: 16, base: 14, mixin: 3, base: 1, weight: 100
     * - processingType: 1 (independent)
     * - weightPercentsCalculationType: 2 (Duval)
     * - storageType: 1 (credited weight)
     */
    it('matches old calculator: independent + Duval', () => {
      const result = engine.calculate(makeInput({
        processingOrder: ProcessingOrder.Independent,
        tonnePercentMethod: TonnePercentMethod.Duval,
        storageBasis: StorageBasis.CreditedWeight,
      }));

      // Old calculator formulas:
      // humidityLowPercent = round(100*(16-14)/(100-14), 2) = 2.33
      // mixinLowPercent = round((100-2.33)*(3-1)/(100-1), 2) = 1.97
      // creditingWeight = round(100 - 100*(1.97+2.33)/100, 3) = 95.7
      expect(result.humidityLossPercent).toBe(2.33);
      expect(result.mixinLossPercent).toBe(1.97);
      expect(result.creditedWeight).toBe(95.7);
    });
  });
});
