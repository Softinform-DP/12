/**
 * FormulaMatrix.test.ts
 *
 * Exhaustive test of ALL 27 combinations of:
 *   3 TonnePercentMethods × 3 ProcessingOrders × 3 StorageBases
 *
 * Verifies invariants that must hold across ALL combinations,
 * plus specific numerical results for each combination.
 *
 * Test data: inputHumidity=18, baseHumidity=14, inputMixin=5, baseMixin=2,
 *            inputWeight=50, storageTime=20
 */
import { describe, it, expect } from 'vitest';
import { UAEngine } from '../../domain/engines/UAEngine';
import {
  ProcessingOrder,
  TonnePercentMethod,
  StorageBasis,
  GrainPriceType,
} from '../../domain/interfaces/types';
import type { CalculationInput, CalculationResult } from '../../domain/interfaces/types';

const engine = new UAEngine();

function makeInput(overrides: Partial<CalculationInput> = {}): CalculationInput {
  return {
    inputHumidity: 18,
    baseHumidity: 14,
    inputMixin: 5,
    baseMixin: 2,
    inputWeight: 50,
    storageTime: 20,
    processingOrder: ProcessingOrder.Independent,
    tonnePercentMethod: TonnePercentMethod.Duval,
    storageBasis: StorageBasis.CreditedWeight,
    rates: {
      loadingRate: 45,
      dryingRate: 35,
      cleaningRate: 28,
      storageRate: 1.5,
      unloadingRate: 38,
    },
    additionalCosts: 0,
    logisticsRate: 0,
    grainPriceType: GrainPriceType.PhysicalWeight,
    grainPrice: 0,
    ...overrides,
  };
}

const methods = [
  TonnePercentMethod.Deviation,
  TonnePercentMethod.Duval,
  TonnePercentMethod.DeviationWithDuvalWriteoff,
];

const orders = [
  ProcessingOrder.Independent,
  ProcessingOrder.DryingAfterCleaning,
  ProcessingOrder.CleaningAfterDrying,
];

const bases = [
  StorageBasis.CreditedWeight,
  StorageBasis.PhysicalWeight,
  StorageBasis.PhysicalMinusDrying,
];

// Pre-compute all 27 results
const results: Record<string, CalculationResult> = {};
for (const method of methods) {
  for (const order of orders) {
    for (const basis of bases) {
      const key = `${method}|${order}|${basis}`;
      results[key] = engine.calculate(makeInput({
        tonnePercentMethod: method,
        processingOrder: order,
        storageBasis: basis,
      }));
    }
  }
}

// Shared constants (same for all 27 combos):
// H_loss = round(100*(18-14)/(100-14), 2) = 4.65
// M_loss = round((100-4.65)*(5-2)/(100-2), 2) = 2.92
// creditedWeight = round(50 - 50*(4.65+2.92)/100, 3) = 46.215
const EXPECTED_H_LOSS = 4.65;
const EXPECTED_M_LOSS = 2.92;
const EXPECTED_CREDITED = 46.215;
const EXPECTED_LOADING = 2250;   // 50 * 45
const EXPECTED_UNLOADING = 1756.17; // 46.215 * 38

describe('FormulaMatrix — all 27 combinations', () => {

  describe('Universal invariants (hold for ALL 27 combinations)', () => {
    for (const method of methods) {
      for (const order of orders) {
        for (const basis of bases) {
          const key = `${method}|${order}|${basis}`;
          const result = results[key];
          const label = `[${method}, ${order}, ${basis}]`;

          it(`${label} creditedWeight = ${EXPECTED_CREDITED}`, () => {
            expect(result.creditedWeight).toBe(EXPECTED_CREDITED);
          });

          it(`${label} humidityLossPercent = ${EXPECTED_H_LOSS}`, () => {
            expect(result.humidityLossPercent).toBe(EXPECTED_H_LOSS);
          });

          it(`${label} mixinLossPercent = ${EXPECTED_M_LOSS}`, () => {
            expect(result.mixinLossPercent).toBe(EXPECTED_M_LOSS);
          });

          it(`${label} loadingCost = ${EXPECTED_LOADING}`, () => {
            expect(result.loadingCost).toBe(EXPECTED_LOADING);
          });

          it(`${label} unloadingCost = ${EXPECTED_UNLOADING}`, () => {
            expect(result.unloadingCost).toBe(EXPECTED_UNLOADING);
          });

          it(`${label} totalCost = sum of parts`, () => {
            const sum = engine['round'](
              result.loadingCost + result.dryingCost + result.cleaningCost +
              result.storageCost + result.unloadingCost,
              2
            );
            expect(result.totalCost).toBe(sum);
          });

          it(`${label} all numeric values are finite`, () => {
            for (const k of Object.keys(result) as (keyof CalculationResult)[]) {
              if (typeof result[k] === 'number') {
                expect(Number.isFinite(result[k])).toBe(true);
              }
            }
          });

          it(`${label} drying/cleaning costs >= 0`, () => {
            expect(result.dryingCost).toBeGreaterThanOrEqual(0);
            expect(result.cleaningCost).toBeGreaterThanOrEqual(0);
          });
        }
      }
    }
  });

  describe('Storage basis affects only storageCost', () => {
    for (const method of methods) {
      for (const order of orders) {
        const keyCredited = `${method}|${order}|${StorageBasis.CreditedWeight}`;
        const keyPhysical = `${method}|${order}|${StorageBasis.PhysicalWeight}`;
        const keyPMinusD  = `${method}|${order}|${StorageBasis.PhysicalMinusDrying}`;
        const label = `[${method}, ${order}]`;

        it(`${label} drying/cleaning TP are same across storage bases`, () => {
          expect(results[keyCredited].dryingTonnePercents).toBe(results[keyPhysical].dryingTonnePercents);
          expect(results[keyPhysical].dryingTonnePercents).toBe(results[keyPMinusD].dryingTonnePercents);
          expect(results[keyCredited].cleaningTonnePercents).toBe(results[keyPhysical].cleaningTonnePercents);
        });

        it(`${label} PhysicalWeight storage >= CreditedWeight storage`, () => {
          expect(results[keyPhysical].storageCost).toBeGreaterThanOrEqual(
            results[keyCredited].storageCost
          );
        });

        it(`${label} PhysicalMinusDrying storage between Credited and Physical`, () => {
          expect(results[keyPMinusD].storageCost).toBeGreaterThanOrEqual(
            results[keyCredited].storageCost
          );
          expect(results[keyPMinusD].storageCost).toBeLessThanOrEqual(
            results[keyPhysical].storageCost
          );
        });
      }
    }
  });

  describe('Specific storage cost values', () => {
    // CreditedWeight: 46.215 * 20 * 1.5 = 1386.45
    // PhysicalWeight: 50 * 20 * 1.5 = 1500
    // PhysicalMinusDrying: round(50 - 50*4.65/100, 3) = round(47.675, 3) = 47.675
    //                      47.675 * 20 * 1.5 = 1430.25
    it('CreditedWeight storage = 1386.45', () => {
      const key = `${TonnePercentMethod.Duval}|${ProcessingOrder.Independent}|${StorageBasis.CreditedWeight}`;
      expect(results[key].storageCost).toBe(1386.45);
    });

    it('PhysicalWeight storage = 1500', () => {
      const key = `${TonnePercentMethod.Duval}|${ProcessingOrder.Independent}|${StorageBasis.PhysicalWeight}`;
      expect(results[key].storageCost).toBe(1500);
    });

    it('PhysicalMinusDrying storage = 1430.25', () => {
      const key = `${TonnePercentMethod.Duval}|${ProcessingOrder.Independent}|${StorageBasis.PhysicalMinusDrying}`;
      expect(results[key].storageCost).toBe(1430.25);
    });
  });

  describe('Tonne-percent method affects TP values', () => {
    it('Duval TP >= Deviation TP for same order', () => {
      for (const order of orders) {
        const duval = results[`${TonnePercentMethod.Duval}|${order}|${StorageBasis.CreditedWeight}`];
        const deviation = results[`${TonnePercentMethod.Deviation}|${order}|${StorageBasis.CreditedWeight}`];
        expect(duval.dryingTonnePercents).toBeGreaterThanOrEqual(deviation.dryingTonnePercents);
        expect(duval.cleaningTonnePercents).toBeGreaterThanOrEqual(deviation.cleaningTonnePercents);
      }
    });

    it('DeviationWithDuvalWriteoff TP = Deviation TP for Independent', () => {
      const dwdw = results[`${TonnePercentMethod.DeviationWithDuvalWriteoff}|${ProcessingOrder.Independent}|${StorageBasis.CreditedWeight}`];
      const dev = results[`${TonnePercentMethod.Deviation}|${ProcessingOrder.Independent}|${StorageBasis.CreditedWeight}`];
      expect(dwdw.dryingTonnePercents).toBe(dev.dryingTonnePercents);
      expect(dwdw.cleaningTonnePercents).toBe(dev.cleaningTonnePercents);
    });
  });

  describe('Processing order affects TP but not credited weight', () => {
    it('Independent drying TP >= DryingAfterCleaning drying TP (Duval)', () => {
      const ind = results[`${TonnePercentMethod.Duval}|${ProcessingOrder.Independent}|${StorageBasis.CreditedWeight}`];
      const dac = results[`${TonnePercentMethod.Duval}|${ProcessingOrder.DryingAfterCleaning}|${StorageBasis.CreditedWeight}`];
      // Independent uses full weight, DryingAfterCleaning uses reduced weight for drying
      expect(ind.dryingTonnePercents).toBeGreaterThanOrEqual(dac.dryingTonnePercents);
    });

    it('Independent cleaning TP >= CleaningAfterDrying cleaning TP (Duval)', () => {
      const ind = results[`${TonnePercentMethod.Duval}|${ProcessingOrder.Independent}|${StorageBasis.CreditedWeight}`];
      const cad = results[`${TonnePercentMethod.Duval}|${ProcessingOrder.CleaningAfterDrying}|${StorageBasis.CreditedWeight}`];
      expect(ind.cleaningTonnePercents).toBeGreaterThanOrEqual(cad.cleaningTonnePercents);
    });
  });
});
