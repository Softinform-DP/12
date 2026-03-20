/**
 * CrossValidation.test.ts
 *
 * Reproduces EXACT calculations from the old softinform-calculator index.js
 * to verify the new UAEngine produces identical results.
 *
 * Old calculator field → new engine field mapping:
 *   processingType '1' (independent)          → ProcessingOrder.Independent
 *   processingType '2' (drying after cleaning) → ProcessingOrder.DryingAfterCleaning
 *   processingType '3' (cleaning after drying) → ProcessingOrder.CleaningAfterDrying
 *   weightPercentsCalculationType '1' (deviation) → TonnePercentMethod.Deviation
 *   weightPercentsCalculationType '2' (Duval)     → TonnePercentMethod.Duval
 *   storageType '1' (credited weight basis)    → StorageBasis.CreditedWeight
 *
 * Test data (mirrors old calculator inputs):
 *   inputHumidity: 18, baseHumidity: 14
 *   inputMixin:  5,  baseMixin:  2
 *   inputWeight: 50 tonnes
 *   loadingRate: 45, dryingRate: 35, cleaningRate: 28
 *   storageRate: 1.5, unloadingRate: 38
 *   storageTime: 20 days, storageBasis: CreditedWeight
 *   additionalCosts: 0
 *
 * All expected values are derived step-by-step from the old calculator's
 * own round() function: round(n, p) = Math.round(n * 10^p) / 10^p
 */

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

/** Shared input matching old calculator's test scenario. */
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

// ─── Shared derivations (same for all processing orders) ────────────────────
//
// humidityLowPercent = round(100*(18-14)/(100-14), 2)
//                    = round(400/86, 2) = round(4.6511…, 2) = 4.65
//
// mixinLowPercent    = round((100-4.65)*(5-2)/(100-2), 2)
//                    = round(95.35*3/98, 2) = round(2.9189…, 2) = 2.92
//
// creditedWeight     = round(50 - 50*(4.65+2.92)/100, 3)
//                    = round(50 - 3.785, 3) = 46.215
//
// loadingCost        = round(50*45, 2) = 2250
// unloadingCost      = round(46.215*38, 2) = round(1756.17, 2) = 1756.17
//
// Storage (CreditedWeight basis):
//   drying% for storage = round(100*(18-14)/(100-14), 2) = 4.65
//   storageWeight = round(50 - 50*(4.65+2.92)/100, 3) = 46.215
//   storageCost = round(46.215*20*1.5, 2) = round(1386.45, 2) = 1386.45

describe('CrossValidation – UAEngine vs old softinform-calculator', () => {

  // ── Shared credited weight ─────────────────────────────────────────────────
  describe('Credited weight calculation (all processing orders)', () => {
    it('humidityLowPercent = round(100*(18-14)/(100-14), 2) = 4.65', () => {
      const result = engine.calculate(makeInput());
      expect(result.humidityLossPercent).toBe(4.65);
    });

    it('mixinLowPercent = round((100-4.65)*(5-2)/(100-2), 2) = 2.92', () => {
      const result = engine.calculate(makeInput());
      expect(result.mixinLossPercent).toBe(2.92);
    });

    it('creditedWeight = round(50 - 50*(4.65+2.92)/100, 3) = 46.215', () => {
      const result = engine.calculate(makeInput());
      expect(result.creditedWeight).toBe(46.215);
    });
  });

  // ── Storage cost ────────────────────────────────────────────────────────────
  describe('Storage cost (CreditedWeight basis)', () => {
    it('storageCost = round(46.215 * 20 * 1.5, 2) = 1386.45', () => {
      const result = engine.calculate(makeInput());
      expect(result.storageCost).toBe(1386.45);
    });
  });

  // ── Type1 / case '1': Independent + Deviation ──────────────────────────────
  //
  // Old calculateCostsType1, weightPercentsCalculationType='1':
  //   dryingWeightPercents   = round((18-14)*50, 2)  = round(200, 2)  = 200
  //   cleaningWeightPercents = round((5-2)*50,  2)   = round(150, 2)  = 150
  //
  // dryingCost   = round(200 * 35, 2) = 7000
  // cleaningCost = round(150 * 28, 2) = 4200
  // totalCost    = round(2250 + 7000 + 4200 + 1386.45 + 1756.17, 2)
  //              = round(16592.62, 2) = 16592.62
  describe('calculateCostsType1 – case "1" (deviation / Independent + Deviation)', () => {
    it('dryingTonnePercents = (18-14) * 50 = 200', () => {
      const result = engine.calculate(makeInput({
        processingOrder: ProcessingOrder.Independent,
        tonnePercentMethod: TonnePercentMethod.Deviation,
      }));
      expect(result.dryingTonnePercents).toBe(200);
    });

    it('cleaningTonnePercents = (5-2) * 50 = 150', () => {
      const result = engine.calculate(makeInput({
        processingOrder: ProcessingOrder.Independent,
        tonnePercentMethod: TonnePercentMethod.Deviation,
      }));
      expect(result.cleaningTonnePercents).toBe(150);
    });

    it('dryingCost = round(200 * 35, 2) = 7000', () => {
      const result = engine.calculate(makeInput({
        processingOrder: ProcessingOrder.Independent,
        tonnePercentMethod: TonnePercentMethod.Deviation,
      }));
      expect(result.dryingCost).toBe(7000);
    });

    it('cleaningCost = round(150 * 28, 2) = 4200', () => {
      const result = engine.calculate(makeInput({
        processingOrder: ProcessingOrder.Independent,
        tonnePercentMethod: TonnePercentMethod.Deviation,
      }));
      expect(result.cleaningCost).toBe(4200);
    });

    it('loadingCost = round(50 * 45, 2) = 2250', () => {
      const result = engine.calculate(makeInput({
        processingOrder: ProcessingOrder.Independent,
        tonnePercentMethod: TonnePercentMethod.Deviation,
      }));
      expect(result.loadingCost).toBe(2250);
    });

    it('unloadingCost = round(46.215 * 38, 2) = 1756.17', () => {
      const result = engine.calculate(makeInput({
        processingOrder: ProcessingOrder.Independent,
        tonnePercentMethod: TonnePercentMethod.Deviation,
      }));
      expect(result.unloadingCost).toBe(1756.17);
    });

    it('totalCost = round(2250 + 7000 + 4200 + 1386.45 + 1756.17, 2) = 16592.62', () => {
      const result = engine.calculate(makeInput({
        processingOrder: ProcessingOrder.Independent,
        tonnePercentMethod: TonnePercentMethod.Deviation,
      }));
      expect(result.totalCost).toBe(16592.62);
    });
  });

  // ── Type1 / case '2': Independent + Duval ──────────────────────────────────
  //
  // Old calculateCostsType1, weightPercentsCalculationType='2':
  //   dryingWeightPercents   = round(round(100*(18-14)/(100-14), 2) * 50, 2)
  //                          = round(4.65 * 50, 2) = round(232.5, 2) = 232.5
  //   cleaningWeightPercents = round(round(100*(5-2)/(100-2), 2) * 50, 2)
  //                          = round(round(3.0612…, 2) * 50, 2)
  //                          = round(3.06 * 50, 2) = round(153, 2) = 153
  //
  // dryingCost   = round(232.5 * 35, 2) = round(8137.5, 2) = 8137.5
  // cleaningCost = round(153   * 28, 2) = round(4284,   2) = 4284
  // totalCost    = round(2250 + 8137.5 + 4284 + 1386.45 + 1756.17, 2)
  //              = round(17814.12, 2) = 17814.12
  describe('calculateCostsType1 – case "2" (Duval / Independent + Duval)', () => {
    it('dryingTonnePercents = round(4.65 * 50, 2) = 232.5', () => {
      const result = engine.calculate(makeInput({
        processingOrder: ProcessingOrder.Independent,
        tonnePercentMethod: TonnePercentMethod.Duval,
      }));
      expect(result.dryingTonnePercents).toBe(232.5);
    });

    it('cleaningTonnePercents = round(3.06 * 50, 2) = 153', () => {
      const result = engine.calculate(makeInput({
        processingOrder: ProcessingOrder.Independent,
        tonnePercentMethod: TonnePercentMethod.Duval,
      }));
      expect(result.cleaningTonnePercents).toBe(153);
    });

    it('dryingCost = round(232.5 * 35, 2) = 8137.5', () => {
      const result = engine.calculate(makeInput({
        processingOrder: ProcessingOrder.Independent,
        tonnePercentMethod: TonnePercentMethod.Duval,
      }));
      expect(result.dryingCost).toBe(8137.5);
    });

    it('cleaningCost = round(153 * 28, 2) = 4284', () => {
      const result = engine.calculate(makeInput({
        processingOrder: ProcessingOrder.Independent,
        tonnePercentMethod: TonnePercentMethod.Duval,
      }));
      expect(result.cleaningCost).toBe(4284);
    });

    it('totalCost = round(2250 + 8137.5 + 4284 + 1386.45 + 1756.17, 2) = 17814.12', () => {
      const result = engine.calculate(makeInput({
        processingOrder: ProcessingOrder.Independent,
        tonnePercentMethod: TonnePercentMethod.Duval,
      }));
      expect(result.totalCost).toBe(17814.12);
    });
  });

  // ── Type2 / case '2': DryingAfterCleaning + Duval ──────────────────────────
  //
  // Old calculateCostsType2, weightPercentsCalculationType='2':
  //   cleaningPercent        = round(100*(5-2)/(100-2), 2) = round(3.0612…, 2) = 3.06
  //   cleaningWeightPercents = round(3.06 * 50, 3)  = round(153, 3)    = 153
  //   dryPercent             = round(100*(18-14)/(100-14), 2)           = 4.65
  //   weightAfterCleaning    = round(50 - (5-2)/100 * 50, 3)
  //                          = round(50 - 1.5, 3)                       = 48.5
  //   dryingWeightPercents   = round(4.65 * 48.5, 3) = round(225.525, 3) = 225.525
  //
  // dryingCost   = round(225.525 * 35, 2) = round(7893.375, 2) = 7893.38
  // cleaningCost = round(153     * 28, 2) = round(4284,     2) = 4284
  // totalCost    = round(2250 + 7893.38 + 4284 + 1386.45 + 1756.17, 2)
  //              = round(17570, 2) = 17570
  describe('calculateCostsType2 – case "2" (Duval / DryingAfterCleaning + Duval)', () => {
    it('cleaningTonnePercents = round(3.06 * 50, 3) = 153', () => {
      const result = engine.calculate(makeInput({
        processingOrder: ProcessingOrder.DryingAfterCleaning,
        tonnePercentMethod: TonnePercentMethod.Duval,
      }));
      expect(result.cleaningTonnePercents).toBe(153);
    });

    it('weightAfterCleaning uses deviation: 50 - (5-2)/100*50 = 48.5', () => {
      // Verify via the drying TP: round(4.65 * 48.5, 3) = 225.525
      const result = engine.calculate(makeInput({
        processingOrder: ProcessingOrder.DryingAfterCleaning,
        tonnePercentMethod: TonnePercentMethod.Duval,
      }));
      expect(result.dryingTonnePercents).toBe(225.525);
    });

    it('dryingCost = round(225.525 * 35, 2) = 7893.38', () => {
      const result = engine.calculate(makeInput({
        processingOrder: ProcessingOrder.DryingAfterCleaning,
        tonnePercentMethod: TonnePercentMethod.Duval,
      }));
      expect(result.dryingCost).toBe(7893.38);
    });

    it('cleaningCost = round(153 * 28, 2) = 4284', () => {
      const result = engine.calculate(makeInput({
        processingOrder: ProcessingOrder.DryingAfterCleaning,
        tonnePercentMethod: TonnePercentMethod.Duval,
      }));
      expect(result.cleaningCost).toBe(4284);
    });

    it('totalCost = round(2250 + 7893.38 + 4284 + 1386.45 + 1756.17, 2) = 17570', () => {
      const result = engine.calculate(makeInput({
        processingOrder: ProcessingOrder.DryingAfterCleaning,
        tonnePercentMethod: TonnePercentMethod.Duval,
      }));
      expect(result.totalCost).toBe(17570);
    });
  });

  // ── Type3 / case '2': CleaningAfterDrying + Duval ──────────────────────────
  //
  // Old calculateCostsType3, weightPercentsCalculationType='2':
  //   dryingPercent          = round(100*(18-14)/(100-14), 2)            = 4.65
  //   dryingWeightPercents   = round(4.65 * 50, 3)   = round(232.5, 3)  = 232.5
  //   cleaningPercent        = round(100*(5-2)/(100-2), 2)               = 3.06
  //   weightAfterDrying      = round(50 - (18-14)/100 * 50, 3)
  //                          = round(50 - 2, 3)                          = 48
  //   cleaningWeightPercents = round(3.06 * 48, 3)   = round(146.88, 3) = 146.88
  //
  // dryingCost   = round(232.5  * 35, 2) = round(8137.5,  2) = 8137.5
  // cleaningCost = round(146.88 * 28, 2) = round(4112.64, 2) = 4112.64
  // totalCost    = round(2250 + 8137.5 + 4112.64 + 1386.45 + 1756.17, 2)
  //              = round(17642.76, 2) = 17642.76
  describe('calculateCostsType3 – case "2" (Duval / CleaningAfterDrying + Duval)', () => {
    it('dryingTonnePercents = round(4.65 * 50, 3) = 232.5', () => {
      const result = engine.calculate(makeInput({
        processingOrder: ProcessingOrder.CleaningAfterDrying,
        tonnePercentMethod: TonnePercentMethod.Duval,
      }));
      expect(result.dryingTonnePercents).toBe(232.5);
    });

    it('weightAfterDrying uses deviation: 50 - (18-14)/100*50 = 48', () => {
      // Verify via the cleaning TP: round(3.06 * 48, 3) = 146.88
      const result = engine.calculate(makeInput({
        processingOrder: ProcessingOrder.CleaningAfterDrying,
        tonnePercentMethod: TonnePercentMethod.Duval,
      }));
      expect(result.cleaningTonnePercents).toBe(146.88);
    });

    it('dryingCost = round(232.5 * 35, 2) = 8137.5', () => {
      const result = engine.calculate(makeInput({
        processingOrder: ProcessingOrder.CleaningAfterDrying,
        tonnePercentMethod: TonnePercentMethod.Duval,
      }));
      expect(result.dryingCost).toBe(8137.5);
    });

    it('cleaningCost = round(146.88 * 28, 2) = 4112.64', () => {
      const result = engine.calculate(makeInput({
        processingOrder: ProcessingOrder.CleaningAfterDrying,
        tonnePercentMethod: TonnePercentMethod.Duval,
      }));
      expect(result.cleaningCost).toBe(4112.64);
    });

    it('totalCost = round(2250 + 8137.5 + 4112.64 + 1386.45 + 1756.17, 2) = 17642.76', () => {
      const result = engine.calculate(makeInput({
        processingOrder: ProcessingOrder.CleaningAfterDrying,
        tonnePercentMethod: TonnePercentMethod.Duval,
      }));
      expect(result.totalCost).toBe(17642.76);
    });
  });

  // ── Shared cost invariants across all scenarios ────────────────────────────
  describe('Invariants that hold across all scenarios', () => {
    const scenarios: Array<{ name: string; overrides: Partial<CalculationInput> }> = [
      {
        name: 'Independent + Deviation',
        overrides: { processingOrder: ProcessingOrder.Independent, tonnePercentMethod: TonnePercentMethod.Deviation },
      },
      {
        name: 'Independent + Duval',
        overrides: { processingOrder: ProcessingOrder.Independent, tonnePercentMethod: TonnePercentMethod.Duval },
      },
      {
        name: 'DryingAfterCleaning + Duval',
        overrides: { processingOrder: ProcessingOrder.DryingAfterCleaning, tonnePercentMethod: TonnePercentMethod.Duval },
      },
      {
        name: 'CleaningAfterDrying + Duval',
        overrides: { processingOrder: ProcessingOrder.CleaningAfterDrying, tonnePercentMethod: TonnePercentMethod.Duval },
      },
    ];

    for (const scenario of scenarios) {
      it(`[${scenario.name}] loadingCost is always 2250 (inputWeight * loadingRate)`, () => {
        const result = engine.calculate(makeInput(scenario.overrides));
        expect(result.loadingCost).toBe(2250);
      });

      it(`[${scenario.name}] unloadingCost is always 1756.17 (creditedWeight * unloadingRate)`, () => {
        const result = engine.calculate(makeInput(scenario.overrides));
        expect(result.unloadingCost).toBe(1756.17);
      });

      it(`[${scenario.name}] storageCost is always 1386.45`, () => {
        const result = engine.calculate(makeInput(scenario.overrides));
        expect(result.storageCost).toBe(1386.45);
      });

      it(`[${scenario.name}] totalCost = sum of all parts`, () => {
        const result = engine.calculate(makeInput(scenario.overrides));
        const sum = engine['round'](
          result.loadingCost + result.dryingCost + result.cleaningCost +
          result.storageCost + result.unloadingCost,
          2
        );
        expect(result.totalCost).toBe(sum);
      });

      it(`[${scenario.name}] creditedWeight < inputWeight`, () => {
        const result = engine.calculate(makeInput(scenario.overrides));
        expect(result.creditedWeight).toBeLessThan(50);
      });
    }
  });

});
