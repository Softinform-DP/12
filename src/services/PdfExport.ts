import type { CalculationInput, CalculationResult } from '../domain/interfaces/types';
import type { PresetAnalysis } from './ExportService';

/**
 * Generates a printable HTML report from calculation results.
 * Opens in a new window for printing/saving as PDF.
 */
export class PdfExport {

  private escapeHtml(str: string): string {
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  generate(
    input: CalculationInput,
    result: CalculationResult,
    elevatorName: string,
    locale: string = 'uk',
    currencySymbol: string = '',
    cultureName: string = '',
    presetAnalyses?: PresetAnalysis[],
  ): void {
    const html = this.buildHtml(input, result, elevatorName, locale, currencySymbol, cultureName, presetAnalyses);
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const printWindow = window.open(url, '_blank');

    if (!printWindow) {
      URL.revokeObjectURL(url);
      return;
    }

    const cleanup = () => { try { URL.revokeObjectURL(url); } catch { /* already revoked */ } };
    printWindow.onload = () => {
      printWindow.print();
      cleanup();
    };
    setTimeout(cleanup, 10000);
  }

  private buildHtml(
    input: CalculationInput,
    result: CalculationResult,
    elevatorName: string,
    locale: string,
    currencySymbol: string,
    cultureName: string,
    presetAnalyses?: PresetAnalysis[],
  ): string {
    const L = this.getLabels(locale);
    const localeTag = locale === 'uk' ? 'uk-UA' : locale === 'ru' ? 'ru-RU' : 'kk-KZ';
    const date = new Date().toLocaleDateString(localeTag);
    const safeName = this.escapeHtml(elevatorName);
    const safeCulture = this.escapeHtml(cultureName);
    const cur = currencySymbol ? ` ${this.escapeHtml(currencySymbol)}` : '';
    const fmt = (n: number, d = 2) => n.toFixed(d);

    const subtitle = [L.title, date, safeName, safeCulture].filter(Boolean).join(' — ');

    // Tariffs section (non-zero rates)
    const tariffRows = [
      input.rates.loadingRate > 0 ? this.row(L.loading, `${fmt(input.rates.loadingRate)}${cur}/${L.tonnes}`) : '',
      input.rates.dryingRate > 0 ? this.row(L.drying, `${fmt(input.rates.dryingRate)}${cur}/${L.tonnePercent}`) : '',
      input.rates.cleaningRate > 0 ? this.row(L.cleaning, `${fmt(input.rates.cleaningRate)}${cur}/${L.tonnePercent}`) : '',
      input.rates.storageRate > 0 ? this.row(L.storage, `${fmt(input.rates.storageRate)}${cur}/${L.tonneDay}`) : '',
      input.rates.unloadingRate > 0 ? this.row(L.unloading, `${fmt(input.rates.unloadingRate)}${cur}/${L.tonnes}`) : '',
      input.logisticsRate > 0 ? this.row(L.logistics, `${fmt(input.logisticsRate)}${cur}/${L.tonnes}`) : '',
      input.additionalCosts > 0 ? this.row(L.additionalCosts, `${fmt(input.additionalCosts)}${cur}`) : '',
    ].filter(Boolean).join('\n');

    const costRows = [
      result.loadingCost > 0 ? this.row(L.loading, `${fmt(result.loadingCost)}${cur}`) : '',
      result.dryingCost > 0 ? this.row(L.drying, `${fmt(result.dryingCost)}${cur}`) : '',
      result.cleaningCost > 0 ? this.row(L.cleaning, `${fmt(result.cleaningCost)}${cur}`) : '',
      result.storageCost > 0 ? this.row(L.storage, `${fmt(result.storageCost)}${cur}`) : '',
      result.unloadingCost > 0 ? this.row(L.unloading, `${fmt(result.unloadingCost)}${cur}`) : '',
      result.logisticsCost > 0 ? this.row(L.logistics, `${fmt(result.logisticsCost)}${cur}`) : '',
      input.additionalCosts > 0 ? this.row(L.additionalCosts, `${fmt(input.additionalCosts)}${cur}`) : '',
      this.row(L.total, `${fmt(result.totalCost)}${cur}`, true),
    ].filter(Boolean).join('\n');

    // Price analysis sections per preset
    let priceSection = '';
    if (presetAnalyses && input.grainPrice > 0) {
      const presetBlocks: string[] = [];

      for (const pa of presetAnalyses) {
        if (pa.selectedServicesCost <= 0) continue;
        const presetLabel = L[`preset_${pa.preset}`] || pa.preset;
        const rows = [
          this.row(L.selectedServices, `${fmt(pa.selectedServicesCost)}${cur}`),
          pa.costPerCreditedTonne > 0 ? this.row(L.costPerCredited, `${fmt(pa.costPerCreditedTonne)}${cur}/${L.tonnes}`) : '',
          pa.serviceCostPercent > 0 ? this.row(L.servicePercent, `${fmt(pa.serviceCostPercent)}%`) : '',
          pa.netRevenue !== 0 ? this.row(L.netRevenue, `${fmt(pa.netRevenue)}${cur}`, true) : '',
          pa.adjustedPricePhysical > 0 ? this.row(L.pricePhysical, `${fmt(pa.adjustedPricePhysical)}${cur}/${L.tonnes}`, true) : '',
          pa.adjustedPriceCredited > 0 ? this.row(L.priceCredited, `${fmt(pa.adjustedPriceCredited)}${cur}/${L.tonnes}`, true) : '',
          pa.storageBreakevenPrice > 0 ? this.row(L.breakeven, `${fmt(pa.storageBreakevenPrice)}${cur}/${L.tonnes}`, true) : '',
          pa.storagePriceIncrease > 0 ? this.row(L.priceIncrease, `+${fmt(pa.storagePriceIncrease)}${cur}/${L.tonnes}`) : '',
        ].filter(Boolean).join('\n');

        presetBlocks.push(`
    <div class="preset-label">${this.escapeHtml(presetLabel)}</div>
    ${rows}`);
      }

      if (presetBlocks.length > 0) {
        priceSection = `
  <div class="section">
    <div class="section-title">${L.priceSection}</div>
    ${this.row(L.inputPrice, `${fmt(input.grainPrice)}${cur}/${L.tonnes}`)}
    ${presetBlocks.join('\n')}
  </div>`;
      }
    }

    return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>GrainCheck — ${L.title}</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body { font-family: -apple-system, 'Segoe UI', Roboto, sans-serif; padding: 40px; color: #333; max-width: 600px; margin: 0 auto; }
    h1 { font-size: 22px; color: #2E7D32; margin-bottom: 4px; }
    .subtitle { color: #666; font-size: 13px; margin-bottom: 24px; }
    .section { margin-bottom: 20px; }
    .section-title { font-size: 14px; font-weight: 600; text-transform: uppercase; color: #2E7D32; border-bottom: 2px solid #2E7D32; padding-bottom: 4px; margin-bottom: 8px; }
    .row { display: flex; justify-content: space-between; padding: 4px 0; font-size: 14px; }
    .row.highlight { background: #f0f7f0; margin: 0 -8px; padding: 6px 8px; border-radius: 4px; font-weight: 600; }
    .row .label { color: #666; }
    .row .value { font-weight: 500; font-variant-numeric: tabular-nums; }
    .preset-label { font-size: 13px; font-weight: 600; color: #2E7D32; margin-top: 12px; margin-bottom: 4px; padding-left: 4px; }
    .footer { margin-top: 32px; padding-top: 12px; border-top: 1px solid #ddd; font-size: 11px; color: #999; text-align: center; }
    @media print { body { padding: 20px; } .footer { position: fixed; bottom: 20px; left: 0; right: 0; } }
  </style>
</head>
<body>
  <h1>GrainCheck</h1>
  <div class="subtitle">${subtitle}</div>

  <div class="section">
    <div class="section-title">${L.inputParams}</div>
    ${this.row(L.humidity, `${input.inputHumidity}% (${L.base}: ${input.baseHumidity}%)`)}
    ${this.row(L.mixin, `${input.inputMixin}% (${L.base}: ${input.baseMixin}%)`)}
    ${this.row(L.weight, `${fmt(input.inputWeight, 3)} ${L.tonnes}`)}
    ${input.storageTime > 0 ? this.row(L.storageDays, `${input.storageTime}`) : ''}
  </div>

  <div class="section">
    <div class="section-title">${L.results}</div>
    ${this.row(L.creditedWeight, `${fmt(result.creditedWeight, 3)} ${L.tonnes}`, true)}
    ${result.weightLoss > 0 ? this.row(L.weightLoss, `${fmt(result.weightLoss, 3)} ${L.tonnes} (${fmt(result.weightLossPercent)}%)`) : ''}
  </div>

  ${tariffRows ? `<div class="section">
    <div class="section-title">${L.tariffs}</div>
    ${tariffRows}
  </div>` : ''}

  <div class="section">
    <div class="section-title">${L.costs}</div>
    ${costRows}
  </div>

  ${priceSection}

  <div class="footer">GrainCheck v1.0.0 — graincheck.app</div>
</body>
</html>`;
  }

  private row(label: string, value: string, highlight = false): string {
    const cls = highlight ? ' highlight' : '';
    return `<div class="row${cls}"><span class="label">${label}</span><span class="value">${value}</span></div>`;
  }

  private getLabels(locale: string): Record<string, string> {
    const all: Record<string, Record<string, string>> = {
      uk: {
        title: 'Розрахунок вартості зерна',
        inputParams: 'Вхідні параметри',
        humidity: 'Вологість',
        mixin: 'Сміттєва домішка',
        weight: 'Фізична вага',
        base: 'базис',
        tonnes: 'т',
        tonnePercent: 'т/%',
        tonneDay: 'т/добу',
        storageDays: 'Зберігання, діб',
        results: 'Результат',
        creditedWeight: 'Умовно-залікова вага',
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
        netRevenue: 'Чиста виручка',
        pricePhysical: 'Ціна за фіз. т',
        priceCredited: 'Ціна за зал. т',
        breakeven: 'Мін. ціна продажу',
        priceIncrease: 'Зростання ціни',
        preset_field_sale: 'З поля',
        preset_storage_sale: 'Зі зберігання',
        preset_full_cycle: 'Повний цикл',
      },
      ru: {
        title: 'Расчет стоимости зерна',
        inputParams: 'Входные параметры',
        humidity: 'Влажность',
        mixin: 'Сорная примесь',
        weight: 'Физический вес',
        base: 'базис',
        tonnes: 'т',
        tonnePercent: 'т/%',
        tonneDay: 'т/сут',
        storageDays: 'Хранение, суток',
        results: 'Результат',
        creditedWeight: 'Условно-зачетный вес',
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
        netRevenue: 'Чистая выручка',
        pricePhysical: 'Цена за физ. т',
        priceCredited: 'Цена за зач. т',
        breakeven: 'Мин. цена продажи',
        priceIncrease: 'Рост цены',
        preset_field_sale: 'С поля',
        preset_storage_sale: 'С хранения',
        preset_full_cycle: 'Полный цикл',
      },
      kk: {
        title: 'Астық құнын есептеу',
        inputParams: 'Кіріс параметрлері',
        humidity: 'Ылғалдылық',
        mixin: 'Арам-қоспа',
        weight: 'Физикалық салмақ',
        base: 'базис',
        tonnes: 'т',
        tonnePercent: 'т/%',
        tonneDay: 'т/тәу',
        storageDays: 'Сақтау, тәулік',
        results: 'Нәтиже',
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
        netRevenue: 'Таза түсім',
        pricePhysical: 'Физ. т бағасы',
        priceCredited: 'Есеп. т бағасы',
        breakeven: 'Мін. сату бағасы',
        priceIncrease: 'Баға өсуі',
        preset_field_sale: 'Даладан',
        preset_storage_sale: 'Қоймадан',
        preset_full_cycle: 'Толық цикл',
      },
    };
    return all[locale] ?? all['uk'];
  }
}

export const pdfExport = new PdfExport();
