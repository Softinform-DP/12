import type { CalculationInput, CalculationResult, ServiceSelection } from '../domain/interfaces/types';
import { GrainPriceType, SERVICE_PRESET_MAP, ServicePreset } from '../domain/interfaces/types';

/** Price analysis for a single service preset scenario */
export interface PriceAnalysis {
  selectedServicesCost: number;
  costPerCreditedTonne: number;
  grossRevenue: number;
  netRevenue: number;
  serviceCostPercent: number;
  priceCredited: number;
  pricePhysical: number;
  storageBreakevenPrice: number;
  storagePriceIncrease: number;
}

/** Price analysis with preset label for export */
export interface PresetAnalysis extends PriceAnalysis {
  preset: ServicePreset;
}

/**
 * Compute price analysis for a given service selection.
 * Pure function — mirrors the logic from useCalculatorStore computed properties.
 */
export function computePriceAnalysis(
  input: CalculationInput,
  result: CalculationResult,
  selection: ServiceSelection,
): PriceAnalysis {
  const r = result;
  const s = selection;

  let selectedServicesCost = 0;
  if (s.loading) selectedServicesCost += r.loadingCost;
  if (s.drying) selectedServicesCost += r.dryingCost;
  if (s.cleaning) selectedServicesCost += r.cleaningCost;
  if (s.storage) selectedServicesCost += r.storageCost;
  if (s.unloading) selectedServicesCost += r.unloadingCost;
  if (s.logistics) selectedServicesCost += r.logisticsCost ?? 0;
  if (s.additionalCosts) selectedServicesCost += input.additionalCosts;
  selectedServicesCost = Math.round(selectedServicesCost * 100) / 100;

  const costPerCreditedTonne = r.creditedWeight > 0
    ? Math.round(selectedServicesCost / r.creditedWeight * 100) / 100
    : 0;

  const w = input.grainPriceType === GrainPriceType.PhysicalWeight
    ? input.inputWeight
    : r.creditedWeight;

  const grossRevenue = input.grainPrice > 0
    ? Math.round(w * input.grainPrice * 100) / 100 : 0;
  const netRevenue = grossRevenue > 0
    ? Math.round((grossRevenue - selectedServicesCost) * 100) / 100 : 0;

  const serviceCostPercent = grossRevenue > 0
    ? Math.round(selectedServicesCost / grossRevenue * 10000) / 100
    : 0;

  // Price per credited tonne
  let priceCredited = 0;
  if (input.grainPrice > 0 && r.creditedWeight > 0) {
    priceCredited = input.grainPriceType === GrainPriceType.CreditedWeight
      ? input.grainPrice
      : Math.round((input.inputWeight * input.grainPrice + selectedServicesCost) / r.creditedWeight * 100) / 100;
  }

  // Price per physical tonne
  let pricePhysical = 0;
  if (input.grainPrice > 0 && input.inputWeight > 0) {
    pricePhysical = input.grainPriceType === GrainPriceType.PhysicalWeight
      ? input.grainPrice
      : Math.round((r.creditedWeight * input.grainPrice - selectedServicesCost) / input.inputWeight * 100) / 100;
  }

  // Storage breakeven — always in credited weight
  let storageBreakevenPrice = 0;
  let storagePriceIncrease = 0;
  if (input.grainPrice > 0 && s.storage && r.creditedWeight > 0 && priceCredited > 0) {
    const fieldCosts = r.dryingCost + r.cleaningCost + input.additionalCosts;
    const extraCosts = selectedServicesCost - fieldCosts;
    if (extraCosts > 0) {
      storageBreakevenPrice = Math.round((priceCredited + extraCosts / r.creditedWeight) * 100) / 100;
      storagePriceIncrease = Math.round((storageBreakevenPrice - priceCredited) * 100) / 100;
    }
  }

  return {
    selectedServicesCost,
    costPerCreditedTonne,
    grossRevenue,
    netRevenue,
    serviceCostPercent,
    priceCredited,
    pricePhysical,
    storageBreakevenPrice,
    storagePriceIncrease,
  };
}

/** Compute price analysis for all three presets */
export function computeAllPresetAnalyses(
  input: CalculationInput,
  result: CalculationResult,
): PresetAnalysis[] {
  return [
    ServicePreset.FieldSale,
    ServicePreset.StorageSale,
    ServicePreset.FullCycle,
  ].map(preset => ({
    preset,
    ...computePriceAnalysis(input, result, SERVICE_PRESET_MAP[preset]),
  }));
}

export class ExportService {

  formatAsText(
    input: CalculationInput,
    result: CalculationResult,
    elevatorName: string,
    locale: string = 'uk',
    currencySymbol: string = '',
    cultureName: string = '',
    presetAnalyses?: PresetAnalysis[],
  ): string {
    const L = this.getLabels(locale);
    const cur = currencySymbol ? ` ${currencySymbol}` : '';
    const fmt = (n: number, d = 2) => n.toFixed(d);

    const lines: (string | false)[] = [
      `📊 GrainCheck — ${L.title}`,
      '',
      !!elevatorName && `${L.elevator}: ${elevatorName}`,
      !!cultureName && `${L.culture}: ${cultureName}`,
      `${L.inputWeight}: ${fmt(input.inputWeight, 3)} ${L.tonnes}`,
      `${L.humidity}: ${input.inputHumidity}% (${L.base}: ${input.baseHumidity}%)`,
      `${L.mixin}: ${input.inputMixin}% (${L.base}: ${input.baseMixin}%)`,
      input.storageTime > 0 && `${L.storageDays}: ${input.storageTime}`,
      '',
      `${L.creditedWeight}: ${fmt(result.creditedWeight, 3)} ${L.tonnes}`,
      result.weightLoss > 0 && `${L.weightLoss}: ${fmt(result.weightLoss, 3)} ${L.tonnes} (${fmt(result.weightLossPercent)}%)`,
      '',
      // Tariffs
      `${L.tariffs}:`,
      input.rates.loadingRate > 0 && `  ${L.loading}: ${fmt(input.rates.loadingRate)}${cur}/${L.tonnes}`,
      input.rates.dryingRate > 0 && `  ${L.drying}: ${fmt(input.rates.dryingRate)}${cur}/${L.tonnePercent}`,
      input.rates.cleaningRate > 0 && `  ${L.cleaning}: ${fmt(input.rates.cleaningRate)}${cur}/${L.tonnePercent}`,
      input.rates.storageRate > 0 && `  ${L.storage}: ${fmt(input.rates.storageRate)}${cur}/${L.tonneDay}`,
      input.rates.unloadingRate > 0 && `  ${L.unloading}: ${fmt(input.rates.unloadingRate)}${cur}/${L.tonnes}`,
      input.logisticsRate > 0 && `  ${L.logistics}: ${fmt(input.logisticsRate)}${cur}/${L.tonnes}`,
      input.additionalCosts > 0 && `  ${L.additionalCosts}: ${fmt(input.additionalCosts)}${cur}`,
      '',
      `${L.costs}:`,
      result.loadingCost > 0 && `  ${L.loading}: ${fmt(result.loadingCost)}${cur}`,
      result.dryingCost > 0 && `  ${L.drying}: ${fmt(result.dryingCost)}${cur}`,
      result.cleaningCost > 0 && `  ${L.cleaning}: ${fmt(result.cleaningCost)}${cur}`,
      result.storageCost > 0 && `  ${L.storage}: ${fmt(result.storageCost)}${cur}`,
      result.unloadingCost > 0 && `  ${L.unloading}: ${fmt(result.unloadingCost)}${cur}`,
      result.logisticsCost > 0 && `  ${L.logistics}: ${fmt(result.logisticsCost)}${cur}`,
      input.additionalCosts > 0 && `  ${L.additionalCosts}: ${fmt(input.additionalCosts)}${cur}`,
      `  ${L.total}: ${fmt(result.totalCost)}${cur}`,
    ];

    // Price analysis per preset (when grain price is set)
    if (presetAnalyses && input.grainPrice > 0) {
      lines.push('', `${L.priceSection}:`);
      lines.push(`  ${L.inputPrice}: ${fmt(input.grainPrice)}${cur}/${L.tonnes}`);

      for (const pa of presetAnalyses) {
        // Skip presets with zero cost (no relevant services)
        if (pa.selectedServicesCost <= 0) continue;
        const presetLabel = L[`preset_${pa.preset}`] || pa.preset;
        lines.push(
          '',
          `  ▸ ${presetLabel}`,
          `    ${L.selectedServices}: ${fmt(pa.selectedServicesCost)}${cur}`,
          pa.costPerCreditedTonne > 0 && `    ${L.costPerCredited}: ${fmt(pa.costPerCreditedTonne)}${cur}/${L.tonnes}`,
          pa.grossRevenue > 0 && `    ${L.grossRevenue || 'Gross'}: ${fmt(pa.grossRevenue)}${cur}`,
          pa.serviceCostPercent > 0 && `    ${L.servicePercent}: ${fmt(pa.serviceCostPercent)}%`,
          pa.netRevenue !== 0 && `    ${L.netRevenue}: ${fmt(pa.netRevenue)}${cur}`,
          pa.pricePhysical > 0 && input.grainPriceType !== GrainPriceType.PhysicalWeight && `    ${L.pricePhysical}: ${fmt(pa.pricePhysical)}${cur}/${L.tonnes}`,
          pa.priceCredited > 0 && input.grainPriceType !== GrainPriceType.CreditedWeight && `    ${L.priceCredited}: ${fmt(pa.priceCredited)}${cur}/${L.tonnes}`,
          pa.storageBreakevenPrice > 0 && `    ${L.breakeven}: ${fmt(pa.storageBreakevenPrice)}${cur}/${L.tonnes}`,
          pa.storagePriceIncrease > 0 && `    ${L.priceIncrease}: +${fmt(pa.storagePriceIncrease)}${cur}/${L.tonnes}`,
        );
      }
    }

    return lines.filter((l): l is string => l !== false && l !== '').join('\n')
      // collapse multiple blank lines
      .replace(/\n{3,}/g, '\n\n');
  }

  async share(text: string, title: string = 'GrainCheck'): Promise<boolean> {
    // Try native Capacitor Share first
    try {
      const { Capacitor } = await import('@capacitor/core');
      if (Capacitor.isNativePlatform()) {
        const { Share } = await import('@capacitor/share');
        await Share.share({ title, text, dialogTitle: title });
        return true;
      }
    } catch { /* fallback to web */ }

    // Web fallback
    if (navigator.share) {
      try {
        await navigator.share({ title, text });
        return true;
      } catch {
        return false;
      }
    }
    return this.copyToClipboard(text);
  }

  async copyToClipboard(text: string): Promise<boolean> {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      const success = document.execCommand('copy');
      document.body.removeChild(textarea);
      return success;
    }
  }

  private getLabels(locale: string): Record<string, string> {
    const labels: Record<string, Record<string, string>> = {
      uk: {
        title: 'Розрахунок вартості',
        elevator: 'Елеватор',
        culture: 'Культура',
        inputWeight: 'Фізична вага',
        humidity: 'Вологість',
        mixin: 'Сміттєва домішка',
        base: 'базис',
        tonnes: 'т',
        tonnePercent: 'т/%',
        tonneDay: 'т/добу',
        storageDays: 'Зберігання, діб',
        creditedWeight: 'Залікова вага',
        weightLoss: 'Втрата ваги',
        tariffs: 'Тарифи',
        costs: 'Вартість послуг',
        loading: 'Приймання',
        drying: 'Сушка',
        cleaning: 'Очистка',
        storage: 'Зберігання',
        unloading: 'Відвантаження',
        logistics: 'Логістика',
        additionalCosts: 'Додаткові витрати',
        total: 'РАЗОМ',
        priceSection: 'Аналіз ціни',
        inputPrice: 'Вхідна ціна',
        selectedServices: 'Обрані послуги',
        costPerCredited: 'На 1 т залікової',
        servicePercent: 'Частка послуг',
        grossRevenue: 'Валова виручка',
        netRevenue: 'Чиста виручка',
        pricePhysical: 'Ціна за фіз. т',
        priceCredited: 'Ціна за зал. т',
        breakeven: 'Мін. ціна продажу (зал.)',
        priceIncrease: 'Зростання ціни',
        preset_field_sale: 'З поля',
        preset_storage_sale: 'Зі зберігання',
        preset_full_cycle: 'Повний цикл',
      },
      ru: {
        title: 'Расчет стоимости',
        elevator: 'Элеватор',
        culture: 'Культура',
        inputWeight: 'Физический вес',
        humidity: 'Влажность',
        mixin: 'Сорная примесь',
        base: 'базис',
        tonnes: 'т',
        tonnePercent: 'т/%',
        tonneDay: 'т/сут',
        storageDays: 'Хранение, суток',
        creditedWeight: 'Зачетный вес',
        weightLoss: 'Потеря веса',
        tariffs: 'Тарифы',
        costs: 'Стоимость услуг',
        loading: 'Приемка',
        drying: 'Сушка',
        cleaning: 'Очистка',
        storage: 'Хранение',
        unloading: 'Отгрузка',
        logistics: 'Логистика',
        additionalCosts: 'Доп. расходы',
        total: 'ИТОГО',
        priceSection: 'Анализ цены',
        inputPrice: 'Входная цена',
        selectedServices: 'Выбранные услуги',
        costPerCredited: 'На 1 т зачетного',
        servicePercent: 'Доля услуг',
        grossRevenue: 'Валовая выручка',
        netRevenue: 'Чистая выручка',
        pricePhysical: 'Цена за физ. т',
        priceCredited: 'Цена за зач. т',
        breakeven: 'Мин. цена продажи (зач.)',
        priceIncrease: 'Рост цены',
        preset_field_sale: 'С поля',
        preset_storage_sale: 'С хранения',
        preset_full_cycle: 'Полный цикл',
      },
      kk: {
        title: 'Құнын есептеу',
        elevator: 'Элеватор',
        culture: 'Дақыл',
        inputWeight: 'Физикалық салмақ',
        humidity: 'Ылғалдылық',
        mixin: 'Арам-қоспа',
        base: 'базис',
        tonnes: 'т',
        tonnePercent: 'т/%',
        tonneDay: 'т/тәу',
        storageDays: 'Сақтау, тәулік',
        creditedWeight: 'Есептік салмақ',
        weightLoss: 'Салмақ жоғалтуы',
        tariffs: 'Тарифтер',
        costs: 'Қызмет құны',
        loading: 'Қабылдау',
        drying: 'Кептіру',
        cleaning: 'Тазалау',
        storage: 'Сақтау',
        unloading: 'Жөнелту',
        logistics: 'Логистика',
        additionalCosts: 'Қосымша шығындар',
        total: 'БАРЛЫҒЫ',
        priceSection: 'Баға талдауы',
        inputPrice: 'Кіріс бағасы',
        selectedServices: 'Таңдалған қызметтер',
        costPerCredited: '1 т есептікке',
        servicePercent: 'Қызмет үлесі',
        grossRevenue: 'Жалпы түсім',
        netRevenue: 'Таза түсім',
        pricePhysical: 'Физ. т бағасы',
        priceCredited: 'Есеп. т бағасы',
        breakeven: 'Мін. сату бағасы (есеп.)',
        priceIncrease: 'Баға өсуі',
        preset_field_sale: 'Даладан',
        preset_storage_sale: 'Қоймадан',
        preset_full_cycle: 'Толық цикл',
      },
    };

    return labels[locale] ?? labels['uk'];
  }
}

export const exportService = new ExportService();
