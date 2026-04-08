import { jsPDF } from 'jspdf';
import { GrainPriceType } from '../domain/interfaces/types';
import type { CalculationInput, CalculationResult } from '../domain/interfaces/types';
import type { PresetAnalysis } from './ExportService';
import fontUrl from '../assets/DejaVuSans.ttf?url';

/**
 * Generates a real PDF report and shares it via native share or downloads.
 */
export class PdfExport {
  private fontBase64: string | null = null;

  private async loadFont(): Promise<string> {
    if (this.fontBase64) return this.fontBase64;
    const response = await fetch(fontUrl);
    const buffer = await response.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    let binary = '';
    for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
    this.fontBase64 = btoa(binary);
    return this.fontBase64;
  }

  private async initFont(doc: jsPDF): Promise<void> {
    const base64 = await this.loadFont();
    doc.addFileToVFS('DejaVuSans.ttf', base64);
    // Register for both styles so any 'bold' lookup doesn't fall back to Helvetica
    doc.addFont('DejaVuSans.ttf', 'DejaVuSans', 'normal');
    doc.addFont('DejaVuSans.ttf', 'DejaVuSans', 'bold');
    doc.setFont('DejaVuSans', 'normal');
  }

  async generate(
    input: CalculationInput,
    result: CalculationResult,
    elevatorName: string,
    locale: string = 'uk',
    currencySymbol: string = '',
    cultureName: string = '',
    presetAnalyses?: PresetAnalysis[],
  ): Promise<void> {
    const doc = new jsPDF({ unit: 'mm', format: 'a4' });
    await this.initFont(doc);

    const L = this.getLabels(locale);
    const cur = currencySymbol ? ` ${currencySymbol}` : '';
    const fmt = (n: number, d = 2) => n.toFixed(d);
    const pageW = 190;
    let y = 15;

    const addTitle = (text: string) => {
      doc.setFontSize(26);
      doc.setTextColor(46, 125, 50);
      doc.text('GrainCheck', 10, y);
      y += 8;
      doc.setFontSize(12);
      doc.setTextColor(120, 120, 120);
      doc.text(text, 10, y);
      y += 12;
    };

    const addSection = (title: string) => {
      if (y > 260) { doc.addPage(); y = 15; }
      y += 3;
      doc.setFontSize(14);
      doc.setTextColor(46, 125, 50);
      doc.text(title.toUpperCase(), 10, y);
      doc.setDrawColor(46, 125, 50);
      doc.setLineWidth(0.5);
      doc.line(10, y + 2, 10 + pageW, y + 2);
      y += 10;
    };

    const addRow = (label: string, value: string, highlight = false) => {
      if (y > 275) { doc.addPage(); y = 15; }
      if (highlight) {
        doc.setFillColor(240, 247, 240);
        doc.rect(10, y - 5.5, pageW, 9, 'F');
      }
      doc.setFontSize(14);
      doc.setTextColor(highlight ? 33 : 100, highlight ? 33 : 100, highlight ? 33 : 100);
      doc.text(label, 12, y);
      doc.setTextColor(33, 33, 33);
      doc.text(value, 10 + pageW - 2, y, { align: 'right' });
      y += 9;
    };

    const addPresetLabel = (text: string) => {
      if (y > 268) { doc.addPage(); y = 15; }
      y += 3;
      doc.setFontSize(14);
      doc.setTextColor(46, 125, 50);
      doc.text(`▸ ${text}`, 12, y);
      y += 9;
    };

    // ─── Build PDF ───

    const localeTag = locale === 'uk' ? 'uk-UA' : locale === 'ru' ? 'ru-RU' : 'kk-KZ';
    const date = new Date().toLocaleDateString(localeTag);
    const subtitle = [L.title, date, elevatorName, cultureName].filter(Boolean).join(' — ');
    addTitle(subtitle);

    // Input params
    addSection(L.inputParams);
    addRow(L.humidity, `${input.inputHumidity}% (${L.base}: ${input.baseHumidity}%)`);
    addRow(L.mixin, `${input.inputMixin}% (${L.base}: ${input.baseMixin}%)`);
    addRow(L.weight, `${fmt(input.inputWeight, 3)} ${L.tonnes}`);
    if (input.storageTime > 0) addRow(L.storageDays, `${input.storageTime}`);

    // Results
    addSection(L.results);
    addRow(L.creditedWeight, `${fmt(result.creditedWeight, 3)} ${L.tonnes}`, true);
    if (result.weightLoss > 0) {
      addRow(L.weightLoss, `${fmt(result.weightLoss, 3)} ${L.tonnes} (${fmt(result.weightLossPercent)}%)`);
    }

    // Tariffs
    const hasTariffs = input.rates.loadingRate > 0 || input.rates.dryingRate > 0 ||
      input.rates.cleaningRate > 0 || input.rates.storageRate > 0 || input.rates.unloadingRate > 0;
    if (hasTariffs) {
      addSection(L.tariffs);
      if (input.rates.loadingRate > 0) addRow(L.loading, `${fmt(input.rates.loadingRate)}${cur}/${L.tonnes}`);
      if (input.rates.dryingRate > 0) addRow(L.drying, `${fmt(input.rates.dryingRate)}${cur}/${L.tonnePercent}`);
      if (input.rates.cleaningRate > 0) addRow(L.cleaning, `${fmt(input.rates.cleaningRate)}${cur}/${L.tonnePercent}`);
      if (input.rates.storageRate > 0) addRow(L.storage, `${fmt(input.rates.storageRate)}${cur}/${L.tonneDay}`);
      if (input.rates.unloadingRate > 0) addRow(L.unloading, `${fmt(input.rates.unloadingRate)}${cur}/${L.tonnes}`);
      if (input.logisticsRate > 0) addRow(L.logistics, `${fmt(input.logisticsRate)}${cur}/${L.tonnes}`);
      if (input.additionalCosts > 0) addRow(L.additionalCosts, `${fmt(input.additionalCosts)}${cur}`);
    }

    // Costs
    addSection(L.costs);
    if (result.loadingCost > 0) addRow(L.loading, `${fmt(result.loadingCost)}${cur}`);
    if (result.dryingCost > 0) addRow(L.drying, `${fmt(result.dryingCost)}${cur}`);
    if (result.cleaningCost > 0) addRow(L.cleaning, `${fmt(result.cleaningCost)}${cur}`);
    if (result.storageCost > 0) addRow(L.storage, `${fmt(result.storageCost)}${cur}`);
    if (result.unloadingCost > 0) addRow(L.unloading, `${fmt(result.unloadingCost)}${cur}`);
    if (result.logisticsCost > 0) addRow(L.logistics, `${fmt(result.logisticsCost)}${cur}`);
    if (input.additionalCosts > 0) addRow(L.additionalCosts, `${fmt(input.additionalCosts)}${cur}`);
    addRow(L.total, `${fmt(result.totalCost)}${cur}`, true);

    // Price analysis
    if (presetAnalyses && input.grainPrice > 0) {
      addSection(L.priceSection);
      const priceTypeLabel = input.grainPriceType === GrainPriceType.PhysicalWeight ? L.pricePhysical : L.priceCredited;
      addRow(`${L.inputPrice} (${priceTypeLabel})`, `${fmt(input.grainPrice)}${cur}/${L.tonnes}`);

      for (const pa of presetAnalyses) {
        if (pa.selectedServicesCost <= 0) continue;
        const presetLabel = L[`preset_${pa.preset}`] || pa.preset;
        addPresetLabel(presetLabel);
        addRow(L.selectedServices, `${fmt(pa.selectedServicesCost)}${cur}`);
        if (pa.costPerCreditedTonne > 0) addRow(L.costPerCredited, `${fmt(pa.costPerCreditedTonne)}${cur}/${L.tonnes}`);
        if (pa.grossRevenue > 0) addRow(L.grossRevenue, `${fmt(pa.grossRevenue)}${cur}`);
        if (pa.serviceCostPercent > 0) addRow(L.servicePercent, `${fmt(pa.serviceCostPercent)}%`);
        if (pa.netRevenue !== 0) addRow(L.netRevenue, `${fmt(pa.netRevenue)}${cur}`, true);
        if (pa.pricePhysical > 0 && input.grainPriceType !== GrainPriceType.PhysicalWeight) {
          addRow(L.pricePhysical, `${fmt(pa.pricePhysical)}${cur}/${L.tonnes}`, true);
        }
        if (pa.priceCredited > 0 && input.grainPriceType !== GrainPriceType.CreditedWeight) {
          addRow(L.priceCredited, `${fmt(pa.priceCredited)}${cur}/${L.tonnes}`, true);
        }
        if (pa.storageBreakevenPrice > 0) addRow(L.breakeven, `${fmt(pa.storageBreakevenPrice)}${cur}/${L.tonnes}`, true);
        if (pa.storagePriceIncrease > 0) addRow(L.priceIncrease, `+${fmt(pa.storagePriceIncrease)}${cur}/${L.tonnes}`);
      }
    }

    // Footer
    doc.setFontSize(8);
    doc.setTextColor(180, 180, 180);
    doc.text('GrainCheck — graincheck.app', 105, 290, { align: 'center' });

    // ─── Share or download ───
    const pdfBlob = doc.output('blob');
    await this.sharePdf(pdfBlob);
  }

  private async sharePdf(blob: Blob): Promise<void> {
    try {
      const { Capacitor, registerPlugin } = await import('@capacitor/core');
      if (Capacitor.isNativePlatform()) {
        const { Filesystem, Directory } = await import('@capacitor/filesystem');

        const arrayBuffer = await blob.arrayBuffer();
        const bytes = new Uint8Array(arrayBuffer);
        let binary = '';
        for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
        const base64 = btoa(binary);

        const fileName = 'GrainCheck.pdf';
        await Filesystem.deleteFile({ path: fileName, directory: Directory.Cache }).catch(() => {});

        const result = await Filesystem.writeFile({
          path: fileName,
          data: base64,
          directory: Directory.Cache,
        });

        if (Capacitor.getPlatform() === 'android') {
          // Android: custom plugin with startActivity (Telegram freezes with startActivityForResult)
          const SimpleShare = registerPlugin<{
            shareFile(opts: { path: string; mimeType: string }): Promise<void>;
          }>('SimpleShare');
          const path = result.uri.replace('file://', '');
          await SimpleShare.shareFile({ path, mimeType: 'application/pdf' });
        } else {
          // iOS: standard Capacitor Share works fine
          const { Share } = await import('@capacitor/share');
          await Share.share({ title: 'GrainCheck', url: result.uri });
        }
        return;
      }
    } catch (e) {
      console.error('Native share failed:', e);
    }

    // Web fallback: download
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'GrainCheck.pdf';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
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
    return all[locale] ?? all['uk'];
  }
}

export const pdfExport = new PdfExport();
