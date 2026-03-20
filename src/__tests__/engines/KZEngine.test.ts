import { describe, it, expect } from 'vitest';
import { KZEngine } from '../../domain/engines/KZEngine';
import {
  ProcessingOrder,
  TonnePercentMethod,
  StorageBasis,
  GrainPriceType,
} from '../../domain/interfaces/types';
import type { CalculationInput } from '../../domain/interfaces/types';

const engine = new KZEngine();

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

describe('KZEngine', () => {
  it('uses same Duval formula as UA for credited weight', () => {
    const result = engine.calculate(makeInput());
    // Same as UAEngine: H_loss=2.33, M_loss=1.97, credited=95.7
    expect(result.humidityLossPercent).toBe(2.33);
    expect(result.mixinLossPercent).toBe(1.97);
    expect(result.creditedWeight).toBe(95.7);
  });

  describe('Storage cost — always on physical weight per KZ regulations', () => {
    it('ignores CreditedWeight storageBasis, uses physical weight', () => {
      const result = engine.calculate(makeInput({
        storageBasis: StorageBasis.CreditedWeight,
      }));
      // Should be: 100 (physical) × 30 (days) × 2 (rate) = 6000
      expect(result.storageCost).toBe(6000);
    });

    it('ignores PhysicalMinusDrying storageBasis, uses physical weight', () => {
      const result = engine.calculate(makeInput({
        storageBasis: StorageBasis.PhysicalMinusDrying,
      }));
      // Should still be: 100 × 30 × 2 = 6000
      expect(result.storageCost).toBe(6000);
    });

    it('PhysicalWeight storageBasis gives same result', () => {
      const result = engine.calculate(makeInput({
        storageBasis: StorageBasis.PhysicalWeight,
      }));
      // 100 × 30 × 2 = 6000
      expect(result.storageCost).toBe(6000);
    });

    it('all three storage bases produce identical result', () => {
      const results = [
        StorageBasis.CreditedWeight,
        StorageBasis.PhysicalWeight,
        StorageBasis.PhysicalMinusDrying,
      ].map(basis => engine.calculate(makeInput({ storageBasis: basis })));

      expect(results[0].storageCost).toBe(results[1].storageCost);
      expect(results[1].storageCost).toBe(results[2].storageCost);
    });
  });

  it('country code is KZ', () => {
    expect(engine.country).toBe('KZ');
  });

  describe('KZ processing orders — tonne-percents work correctly', () => {
    it('DryingAfterCleaning reduces weight before drying', () => {
      const result = engine.calculate(makeInput({
        processingOrder: ProcessingOrder.DryingAfterCleaning,
        tonnePercentMethod: TonnePercentMethod.Duval,
      }));
      // Cleaning TP (Duval): 100*(3-1)/(100-1) = 2.02 → 2.02 * 100 = 202
      expect(result.cleaningTonnePercents).toBe(202);
      // Weight after cleaning: 100 - (3-1)/100*100 = 98
      // Drying TP (Duval): 2.33 * 98 = 228.34
      expect(result.dryingTonnePercents).toBe(228.34);
    });

    it('CleaningAfterDrying reduces weight before cleaning', () => {
      const result = engine.calculate(makeInput({
        processingOrder: ProcessingOrder.CleaningAfterDrying,
        tonnePercentMethod: TonnePercentMethod.Duval,
      }));
      // Drying TP (Duval): 2.33 * 100 = 233
      expect(result.dryingTonnePercents).toBe(233);
      // Weight after drying: 100 - (16-14)/100*100 = 98
      // Cleaning TP (Duval): 2.02 * 98 = 197.96
      expect(result.cleaningTonnePercents).toBe(197.96);
    });

    it('Deviation method works the same as UA', () => {
      const result = engine.calculate(makeInput({
        processingOrder: ProcessingOrder.Independent,
        tonnePercentMethod: TonnePercentMethod.Deviation,
      }));
      // Deviation: (16-14) * 100 = 200
      expect(result.dryingTonnePercents).toBe(200);
      // Deviation: (3-1) * 100 = 200
      expect(result.cleaningTonnePercents).toBe(200);
    });
  });

  describe('KZ credited weight matches UA exactly', () => {
    it('credited weight is identical to UAEngine for same inputs', () => {
      const result = engine.calculate(makeInput({
        inputHumidity: 18,
        baseHumidity: 14,
        inputMixin: 5,
        baseMixin: 2,
        inputWeight: 50,
      }));
      // Same Duval formula as UA: H_loss=4.65, M_loss=2.92, credited=46.215
      expect(result.humidityLossPercent).toBe(4.65);
      expect(result.mixinLossPercent).toBe(2.92);
      expect(result.creditedWeight).toBe(46.215);
    });
  });

  describe('KZ storage with zero/edge values', () => {
    it('storage cost is 0 when storageTime is 0', () => {
      const result = engine.calculate(makeInput({ storageTime: 0 }));
      expect(result.storageCost).toBe(0);
    });

    it('storage cost is 0 when storageRate is 0', () => {
      const result = engine.calculate(makeInput({
        rates: {
          loadingRate: 50,
          dryingRate: 30,
          cleaningRate: 25,
          storageRate: 0,
          unloadingRate: 40,
        },
      }));
      expect(result.storageCost).toBe(0);
    });
  });
});
