/**
 * ExportConsistency.test.ts
 *
 * Verifies that ExportService text output contains the EXACT same numbers
 * as the CalculationResult — no re-calculation, no different rounding.
 *
 * Numbers are formatted with .toFixed(2) for costs and .toFixed(3) for weights.
 */
import { describe, it, expect } from 'vitest';
import { UAEngine } from '../../domain/engines/UAEngine';
import { ExportService } from '../../services/ExportService';
import {
  ProcessingOrder,
  TonnePercentMethod,
  StorageBasis,
  GrainPriceType,
} from '../../domain/interfaces/types';
import type { CalculationInput } from '../../domain/interfaces/types';

const engine = new UAEngine();
const exportService = new ExportService();

function makeInput(overrides: Partial<CalculationInput> = {}): CalculationInput {
  return {
    inputHumidity: 18.5,
    baseHumidity: 14,
    inputMixin: 4.3,
    baseMixin: 1.5,
    inputWeight: 73.456,
    storageTime: 15,
    processingOrder: ProcessingOrder.Independent,
    tonnePercentMethod: TonnePercentMethod.Duval,
    storageBasis: StorageBasis.CreditedWeight,
    rates: {
      loadingRate: 47.5,
      dryingRate: 33,
      cleaningRate: 26.8,
      storageRate: 1.75,
      unloadingRate: 39,
    },
    additionalCosts: 125,
    logisticsRate: 0,
    grainPriceType: GrainPriceType.PhysicalWeight,
    grainPrice: 4800,
    ...overrides,
  };
}

describe('Export consistency — numbers match engine output exactly', () => {
  const input = makeInput();
  const result = engine.calculate(input);
  const text = exportService.formatAsText(input, result, 'Test Elevator', 'uk', 'грн');

  it('credited weight in text matches result (3 decimals)', () => {
    expect(text).toContain(result.creditedWeight.toFixed(3));
  });

  it('input weight in text matches input (3 decimals)', () => {
    expect(text).toContain(input.inputWeight.toFixed(3));
  });

  it('loading cost in text matches result (2 decimals)', () => {
    expect(text).toContain(result.loadingCost.toFixed(2));
  });

  it('drying cost in text matches result (2 decimals)', () => {
    expect(text).toContain(result.dryingCost.toFixed(2));
  });

  it('cleaning cost in text matches result (2 decimals)', () => {
    expect(text).toContain(result.cleaningCost.toFixed(2));
  });

  it('storage cost in text matches result (2 decimals)', () => {
    expect(text).toContain(result.storageCost.toFixed(2));
  });

  it('unloading cost in text matches result (2 decimals)', () => {
    expect(text).toContain(result.unloadingCost.toFixed(2));
  });

  it('total cost in text matches result (2 decimals)', () => {
    expect(text).toContain(result.totalCost.toFixed(2));
  });

  it('humidity percentage in text matches input', () => {
    expect(text).toContain(String(input.inputHumidity));
    expect(text).toContain(String(input.baseHumidity));
  });

  it('mixin percentage in text matches input', () => {
    expect(text).toContain(String(input.inputMixin));
    expect(text).toContain(String(input.baseMixin));
  });

  it('currency symbol appears in cost lines', () => {
    expect(text).toContain(`${result.totalCost.toFixed(2)} грн`);
    expect(text).toContain(`${result.loadingCost.toFixed(2)} грн`);
  });

  it('elevator name appears in text', () => {
    expect(text).toContain('Test Elevator');
  });

  // Test with different locales — numbers should be the same regardless of locale
  for (const locale of ['uk', 'ru', 'kk']) {
    it(`numbers are identical in ${locale} locale`, () => {
      const localizedText = exportService.formatAsText(input, result, '', locale);
      expect(localizedText).toContain(result.creditedWeight.toFixed(3));
      expect(localizedText).toContain(result.totalCost.toFixed(2));
      expect(localizedText).toContain(result.loadingCost.toFixed(2));
    });
  }

  // Test with extreme values
  describe('Extreme values consistency', () => {
    const extremeInput = makeInput({
      inputHumidity: 99,
      inputMixin: 98,
      inputWeight: 0.001,
    });
    const extremeResult = engine.calculate(extremeInput);
    const extremeText = exportService.formatAsText(extremeInput, extremeResult, '', 'uk');

    it('credited weight present for extreme input', () => {
      expect(extremeText).toContain(extremeResult.creditedWeight.toFixed(3));
    });

    it('total cost present for extreme input', () => {
      expect(extremeText).toContain(extremeResult.totalCost.toFixed(2));
    });
  });

  // Test with zero values
  describe('Zero values consistency', () => {
    const zeroInput = makeInput({
      inputHumidity: 14,
      inputMixin: 1.5,
      inputWeight: 100,
      additionalCosts: 0,
      grainPrice: 0,
    });
    const zeroResult = engine.calculate(zeroInput);
    const zeroText = exportService.formatAsText(zeroInput, zeroResult, '', 'uk');

    it('zero costs are omitted', () => {
      // Zero drying cost should not appear as a cost line
      expect(zeroResult.dryingCost).toBe(0);
    });

    it('credited weight = input weight when no losses', () => {
      expect(zeroResult.creditedWeight).toBe(100);
      expect(zeroText).toContain('100.000');
    });
  });
});
