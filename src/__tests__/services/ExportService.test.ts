import { describe, it, expect } from 'vitest';
import { ExportService, computeAllPresetAnalyses, computePriceAnalysis } from '../../services/ExportService';
import {
  ProcessingOrder,
  TonnePercentMethod,
  StorageBasis,
  GrainPriceType,
  ServicePreset,
  SERVICE_PRESET_MAP,
} from '../../domain/interfaces/types';
import type { CalculationInput, CalculationResult } from '../../domain/interfaces/types';

const service = new ExportService();

const mockInput: CalculationInput = {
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
  additionalCosts: 100,
  logisticsRate: 15,
  grainPriceType: GrainPriceType.PhysicalWeight,
  grainPrice: 5000,
};

const mockResult: CalculationResult = {
  humidityLossPercent: 2.33,
  mixinLossPercent: 1.97,
  creditedWeight: 95.7,
  dryingTonnePercents: 233,
  cleaningTonnePercents: 202,
  loadingCost: 5000,
  dryingCost: 6990,
  cleaningCost: 5050,
  storageCost: 5742,
  unloadingCost: 3828,
  logisticsCost: 1500,
  totalCost: 28110,
  weightLoss: 4.3,
  weightLossPercent: 4.3,
  costPerCreditedTonne: 293.76,
  oppositeGrainPrice: 5800.21,
  oppositeGrainPriceLabel: 'credited_weight',
};

describe('ExportService', () => {
  describe('formatAsText — basic', () => {
    it('includes elevator name', () => {
      const text = service.formatAsText(mockInput, mockResult, 'Test Elevator', 'uk');
      expect(text).toContain('Test Elevator');
    });

    it('includes culture name', () => {
      const text = service.formatAsText(mockInput, mockResult, '', 'uk', '', 'Пшениця');
      expect(text).toContain('Пшениця');
    });

    it('includes input weight formatted', () => {
      const text = service.formatAsText(mockInput, mockResult, '', 'uk');
      expect(text).toContain('100.000 т');
    });

    it('includes credited weight', () => {
      const text = service.formatAsText(mockInput, mockResult, '', 'uk');
      expect(text).toContain('95.700');
    });

    it('includes weight loss', () => {
      const text = service.formatAsText(mockInput, mockResult, '', 'uk');
      expect(text).toContain('4.300 т');
      expect(text).toContain('4.30%');
    });

    it('includes total cost formatted', () => {
      const text = service.formatAsText(mockInput, mockResult, '', 'uk');
      expect(text).toContain('28110.00');
    });

    it('includes storage days', () => {
      const text = service.formatAsText(mockInput, mockResult, '', 'uk');
      expect(text).toContain('30');
    });

    it('includes logistics when present', () => {
      const text = service.formatAsText(mockInput, mockResult, '', 'uk');
      expect(text).toContain('Логістика');
      expect(text).toContain('1500.00');
    });

    it('omits logistics when zero', () => {
      const resultNoLogistics = { ...mockResult, logisticsCost: 0 };
      const inputNoLogistics = { ...mockInput, logisticsRate: 0 };
      const text = service.formatAsText(inputNoLogistics, resultNoLogistics, '', 'uk');
      expect(text).not.toContain('Логістика');
    });

    it('includes additional costs when present', () => {
      const text = service.formatAsText(mockInput, mockResult, '', 'uk');
      expect(text).toContain('Додаткові витрати');
      expect(text).toContain('100.00');
    });

    it('omits additional costs when zero', () => {
      const inputNoAdd = { ...mockInput, additionalCosts: 0 };
      const text = service.formatAsText(inputNoAdd, mockResult, '', 'uk');
      expect(text).not.toContain('Додаткові витрати');
    });

    it('omits elevator name line when empty', () => {
      const text = service.formatAsText(mockInput, mockResult, '', 'uk');
      expect(text).not.toContain('Елеватор');
    });

    it('includes currency symbol', () => {
      const text = service.formatAsText(mockInput, mockResult, '', 'uk', 'грн');
      expect(text).toContain('28110.00 грн');
    });
  });

  describe('formatAsText — tariffs', () => {
    it('includes non-zero tariffs', () => {
      const text = service.formatAsText(mockInput, mockResult, '', 'uk', 'грн');
      expect(text).toContain('Тарифи');
      expect(text).toContain('50.00 грн/т');   // loadingRate
      expect(text).toContain('30.00 грн/т/%'); // dryingRate
      expect(text).toContain('25.00 грн/т/%'); // cleaningRate
      expect(text).toContain('2.00 грн/т/добу'); // storageRate
      expect(text).toContain('40.00 грн/т');   // unloadingRate
      expect(text).toContain('15.00 грн/т');   // logisticsRate
    });

    it('omits zero tariffs', () => {
      const inputZeroRates = {
        ...mockInput,
        rates: { loadingRate: 50, dryingRate: 0, cleaningRate: 0, storageRate: 0, unloadingRate: 0 },
        logisticsRate: 0,
        additionalCosts: 0,
      };
      const text = service.formatAsText(inputZeroRates, mockResult, '', 'uk');
      expect(text).toContain('Приймання');
      expect(text).not.toContain('Сушка: 0');
    });
  });

  describe('formatAsText — locales', () => {
    it('works with Russian locale', () => {
      const text = service.formatAsText(mockInput, mockResult, '', 'ru');
      expect(text).toContain('Расчет стоимости');
      expect(text).toContain('Физический вес');
    });

    it('works with Kazakh locale', () => {
      const text = service.formatAsText(mockInput, mockResult, '', 'kk');
      expect(text).toContain('Құнын есептеу');
    });

    it('falls back to Ukrainian for unknown locale', () => {
      const text = service.formatAsText(mockInput, mockResult, '', 'xx');
      expect(text).toContain('Розрахунок вартості');
    });
  });

  describe('formatAsText — preset price analyses', () => {
    const presetAnalyses = computeAllPresetAnalyses(mockInput, mockResult);

    it('includes all three presets when grain price > 0', () => {
      const text = service.formatAsText(mockInput, mockResult, '', 'uk', 'грн', '', presetAnalyses);
      expect(text).toContain('Аналіз ціни');
      expect(text).toContain('З поля');
      expect(text).toContain('Зі зберігання');
      expect(text).toContain('Повний цикл');
    });

    it('includes input price', () => {
      const text = service.formatAsText(mockInput, mockResult, '', 'uk', 'грн', '', presetAnalyses);
      expect(text).toContain('5000.00 грн/т');
    });

    it('omits price analysis when grainPrice is 0', () => {
      const inputNoPrice = { ...mockInput, grainPrice: 0 };
      const text = service.formatAsText(inputNoPrice, mockResult, '', 'uk', '', '', presetAnalyses);
      expect(text).not.toContain('Аналіз ціни');
    });

    it('omits price analysis when not provided', () => {
      const text = service.formatAsText(mockInput, mockResult, '', 'uk');
      expect(text).not.toContain('Аналіз ціни');
    });

    it('each preset shows selected services cost', () => {
      const text = service.formatAsText(mockInput, mockResult, '', 'uk', 'грн', '', presetAnalyses);
      for (const pa of presetAnalyses) {
        if (pa.selectedServicesCost > 0) {
          expect(text).toContain(pa.selectedServicesCost.toFixed(2));
        }
      }
    });
  });

  describe('computePriceAnalysis', () => {
    it('field sale includes only drying + cleaning', () => {
      const pa = computePriceAnalysis(mockInput, mockResult, SERVICE_PRESET_MAP[ServicePreset.FieldSale]);
      expect(pa.selectedServicesCost).toBe(
        mockResult.dryingCost + mockResult.cleaningCost
      );
    });

    it('storage sale includes loading + drying + cleaning + storage + logistics + additional', () => {
      const pa = computePriceAnalysis(mockInput, mockResult, SERVICE_PRESET_MAP[ServicePreset.StorageSale]);
      const expected = mockResult.loadingCost + mockResult.dryingCost + mockResult.cleaningCost
        + mockResult.storageCost + mockResult.logisticsCost + mockInput.additionalCosts;
      expect(pa.selectedServicesCost).toBe(Math.round(expected * 100) / 100);
    });

    it('full cycle includes all services', () => {
      const pa = computePriceAnalysis(mockInput, mockResult, SERVICE_PRESET_MAP[ServicePreset.FullCycle]);
      const expected = mockResult.loadingCost + mockResult.dryingCost + mockResult.cleaningCost
        + mockResult.storageCost + mockResult.unloadingCost + mockResult.logisticsCost + mockInput.additionalCosts;
      expect(pa.selectedServicesCost).toBe(Math.round(expected * 100) / 100);
    });

    it('computes net revenue correctly', () => {
      const pa = computePriceAnalysis(mockInput, mockResult, SERVICE_PRESET_MAP[ServicePreset.FieldSale]);
      const expected = mockInput.inputWeight * mockInput.grainPrice - pa.selectedServicesCost;
      expect(pa.netRevenue).toBe(Math.round(expected * 100) / 100);
    });

    it('storage breakeven is zero when no storage selected', () => {
      const pa = computePriceAnalysis(mockInput, mockResult, SERVICE_PRESET_MAP[ServicePreset.FieldSale]);
      expect(pa.storageBreakevenPrice).toBe(0);
    });

    it('storage breakeven > 0 when storage selected', () => {
      const pa = computePriceAnalysis(mockInput, mockResult, SERVICE_PRESET_MAP[ServicePreset.StorageSale]);
      expect(pa.storageBreakevenPrice).toBeGreaterThan(0);
      expect(pa.storagePriceIncrease).toBeGreaterThan(0);
    });
  });

  describe('computeAllPresetAnalyses', () => {
    it('returns three presets', () => {
      const analyses = computeAllPresetAnalyses(mockInput, mockResult);
      expect(analyses).toHaveLength(3);
      expect(analyses[0].preset).toBe(ServicePreset.FieldSale);
      expect(analyses[1].preset).toBe(ServicePreset.StorageSale);
      expect(analyses[2].preset).toBe(ServicePreset.FullCycle);
    });

    it('field sale cost <= storage sale cost <= full cycle cost', () => {
      const [field, storage, full] = computeAllPresetAnalyses(mockInput, mockResult);
      expect(field.selectedServicesCost).toBeLessThanOrEqual(storage.selectedServicesCost);
      expect(storage.selectedServicesCost).toBeLessThanOrEqual(full.selectedServicesCost);
    });
  });
});
