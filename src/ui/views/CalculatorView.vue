<script setup lang="ts">
import { ref, watch, computed, onMounted, onUnmounted } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';
import { useCalculatorStore } from '../stores/useCalculatorStore';
import { useElevatorStore } from '../stores/useElevatorStore';
import { useNumberFormat } from '../composables/useNumberFormat';
import { useToast } from '../composables/useToast';
import { exportService, computeAllPresetAnalyses } from '../../services/ExportService';
import { pdfExport } from '../../services/PdfExport';
import type { PresetAnalysis } from '../../services/ExportService';
import { paywall } from '../../services/Paywall';
import { container } from '../../services/Container';
import { ProcessingOrder, TonnePercentMethod, StorageBasis, GrainPriceType, ServicePreset } from '../../domain/interfaces/types';
import type { Culture } from '../../domain/interfaces/types';
import { useSettingsStore } from '../stores/useSettingsStore';
import { useCultureStore } from '../stores/useCultureStore';
import { useGrainLedgerStore } from '../stores/useGrainLedgerStore';
import AppInput from '../components/AppInput.vue';
import AppSelect from '../components/AppSelect.vue';
import SectionCard from '../components/SectionCard.vue';
import ResultRow from '../components/ResultRow.vue';
import BottomSheet from '../components/BottomSheet.vue';
import InfoTip from '../components/InfoTip.vue';

const { t } = useI18n();
const router = useRouter();
const calc = useCalculatorStore();
const elevatorStore = useElevatorStore();
const toast = useToast();
const nf = useNumberFormat();
const settings = useSettingsStore();
const cultureStore = useCultureStore();
const ledger = useGrainLedgerStore();

// Bug #87-D: format the loaded-from-history timestamp for the banner
function formatLoadedDate(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  return d.toLocaleDateString(settings.language === 'uk' || settings.language === 'ru' ? 'uk-UA' : settings.language, { day: '2-digit', month: '2-digit', year: 'numeric' });
}

// Load elevators, cultures, and restore persisted calculator state
onMounted(async () => {
  await Promise.all([elevatorStore.load(), cultureStore.load(), ledger.load()]);
  const persisted = await calc.loadPersistedState();

  // Restore elevator with current data (rates may have changed)
  // Priority: persisted > default from settings > auto-select single elevator
  const elevatorId = persisted.elevatorId
    ?? (settings.defaultElevatorId && elevatorStore.elevators.some(e => e.id === settings.defaultElevatorId) ? settings.defaultElevatorId : null)
    ?? (elevatorStore.elevators.length === 1 ? elevatorStore.elevators[0].id : null);
  if (elevatorId) {
    const elevator = elevatorStore.elevators.find(e => e.id === elevatorId);
    if (elevator) {
      if (elevator.country && elevator.country !== settings.country) {
        settings.setCountry(elevator.country);
      }
      calc.loadFromElevator(elevator);
    }
  }

  // Restore culture with current price and rates
  if (persisted.cultureName) {
    const culture = cultureStore.cultures.find(c => c.name === persisted.cultureName);
    if (culture) {
      const price = getCulturePrice(culture);
      const bi0 = getCultureBaseIndicators(culture);
      calc.selectCulture(culture.name, price, bi0.baseHumidity, bi0.baseMixin);
      if (elevatorId) {
        const elevator = elevatorStore.elevators.find(e => e.id === elevatorId);
        if (elevator) applyCultureRatesForElevator(elevator, culture.id);
      }
    }
  }
});

const hasElevator = computed(() => !!calc.selectedElevatorId);

function getCultureBaseIndicators(culture: { id: string; baseHumidity: number; baseMixin: number }): { baseHumidity: number; baseMixin: number } {
  if (calc.selectedElevatorId) {
    const elevator = elevatorStore.elevators.find(e => e.id === calc.selectedElevatorId);
    if (elevator?.cultureBaseIndicators?.[culture.id]) {
      const bi = elevator.cultureBaseIndicators[culture.id];
      return {
        baseHumidity: bi.baseHumidity || culture.baseHumidity,
        baseMixin: bi.baseMixin || culture.baseMixin,
      };
    }
  }
  return { baseHumidity: culture.baseHumidity, baseMixin: culture.baseMixin };
}
const showPriceEditor = ref(false);
let priceBeforeEdit = 0;

function togglePriceEditor() {
  if (showPriceEditor.value) {
    // Closing — persist price if changed & setting is on & no elevator
    closePriceEditor();
  } else {
    priceBeforeEdit = calc.grainPrice;
    showPriceEditor.value = true;
  }
}

async function closePriceEditor() {
  showPriceEditor.value = false;
  const price = calc.grainPrice;
  if (price <= 0 || price === priceBeforeEdit) return;
  const culture = cultureStore.cultures.find(c => c.name === calc.selectedCultureName);
  if (!culture) return;

  if (calc.selectedElevatorId) {
    // Update elevator culture price if autoUpdatePrices is on
    const elevator = elevatorStore.elevators.find(e => e.id === calc.selectedElevatorId);
    if (elevator?.autoUpdatePrices) {
      const cp = { ...(elevator.culturePrices ?? {}), [culture.id]: price };
      await elevatorStore.update(elevator.id, { culturePrices: cp });
    }
  } else if (settings.autoUpdateCulturePrices) {
    // Update global culture price
    await cultureStore.addPrice(culture.id, price);
  }
}

const elevatorOptions = computed(() => [
  ...elevatorStore.elevators.map(e => ({ value: e.id, label: e.name })),
]);

function clearElevator() {
  onElevatorChange('');
}

function onElevatorChange(id: string) {
  if (!id) {
    calc.selectedElevatorId = null;
    calc.selectedElevatorName = '';
    calc.applyCultureRates(); // restore base rates
    refreshCulturePrice();
    return;
  }
  const elevator = elevatorStore.elevators.find(e => e.id === id);
  if (elevator) {
    if (elevator.country && elevator.country !== settings.country) {
      settings.setCountry(elevator.country);
    }
    calc.loadFromElevator(elevator);
    // Auto-select default culture if set
    if (elevator.defaultCultureId) {
      const defaultCulture = cultureStore.cultures.find(c => c.id === elevator.defaultCultureId);
      if (defaultCulture) {
        const price = getCulturePrice(defaultCulture);
        const bi1 = getCultureBaseIndicators(defaultCulture);
        calc.selectCulture(defaultCulture.name, price, bi1.baseHumidity, bi1.baseMixin);
        applyCultureRatesForElevator(elevator, defaultCulture.id);
        return;
      }
    }
    refreshCulturePrice();
  }
}

/** Re-apply culture price and rates when elevator changes */
function refreshCulturePrice() {
  if (!calc.selectedCultureName) {
    calc.applyCultureRates(); // restore base rates
    return;
  }
  const culture = cultureStore.cultures.find(c => c.name === calc.selectedCultureName);
  if (culture) {
    const price = getCulturePrice(culture);
    const bi2 = getCultureBaseIndicators(culture);
    calc.selectCulture(culture.name, price, bi2.baseHumidity, bi2.baseMixin);
    // Apply culture-specific rates if available
    if (calc.selectedElevatorId) {
      const elevator = elevatorStore.elevators.find(e => e.id === calc.selectedElevatorId);
      if (elevator) applyCultureRatesForElevator(elevator, culture.id);
    }
  }
}

function applyCultureRatesForElevator(elevator: { singleTariff?: boolean; cultureRates?: Record<string, Partial<import('../../domain/interfaces/types').ElevatorRates>> }, cultureId: string) {
  if (elevator.singleTariff !== false || !elevator.cultureRates?.[cultureId]) {
    calc.applyCultureRates(); // use base rates
  } else {
    calc.applyCultureRates(elevator.cultureRates[cultureId]);
  }
}

function getCulturePrice(culture: Culture): number {
  // If an elevator is selected, use its culture price if available
  if (calc.selectedElevatorId) {
    const elevator = elevatorStore.elevators.find(e => e.id === calc.selectedElevatorId);
    const elevatorPrice = elevator?.culturePrices?.[culture.id];
    if (elevatorPrice !== undefined && elevatorPrice > 0) return elevatorPrice;
  }
  // Fallback to global price
  return cultureStore.getCurrentPrice(culture);
}

const priceTypeShortLabel = computed(() =>
  calc.grainPriceType === GrainPriceType.PhysicalWeight
    ? t('calc.priceTypeShort.physical')
    : t('calc.priceTypeShort.credited')
);

const cultureOptions = computed(() => {
  const elevator = calc.selectedElevatorId ? elevatorStore.elevators.find(e => e.id === calc.selectedElevatorId) : null;
  const excluded = new Set(elevator?.excludedCultureIds ?? []);
  const cultures = excluded.size > 0 ? cultureStore.cultures.filter(c => !excluded.has(c.id)) : cultureStore.cultures;
  return [
    ...cultures.map(c => {
      // For the currently selected culture, mirror the live edited price
      // immediately (calc.grainPrice). Other cultures keep their stored price.
      // The store-side persist still happens via the debounced watcher below.
      const isSelected = c.name === calc.selectedCultureName;
      const price = isSelected && calc.grainPrice > 0 ? calc.grainPrice : getCulturePrice(c);
      return { value: c.id, label: `${c.name} — ${nf.formatMoney(price)} (${priceTypeShortLabel.value.toLowerCase()})` };
    }),
  ];
});

function onCultureChange(id: string) {
  if (!id) {
    calc.selectCulture('', 0);
    calc.applyCultureRates(); // restore base rates
    return;
  }
  const culture = cultureStore.cultures.find(c => c.id === id);
  if (culture) {
    const price = getCulturePrice(culture);
    const bi3 = getCultureBaseIndicators(culture);
    calc.selectCulture(culture.name, price, bi3.baseHumidity, bi3.baseMixin);
    // Apply culture-specific rates if elevator selected
    if (calc.selectedElevatorId) {
      const elevator = elevatorStore.elevators.find(e => e.id === calc.selectedElevatorId);
      if (elevator) applyCultureRatesForElevator(elevator, culture.id);
    }
  }
}

// KZ regulations require physical weight storage — hide selector
const isKZ = computed(() => settings.country === 'KZ');

// Tracks whether the current calc state has been written to history
// since the last input change. Used to avoid duplicate History entries
// when the user does Save → Receive on the same calculation.
const historyDirty = ref(true);

// Debounced auto-calculate on any input change
let calcTimer: ReturnType<typeof setTimeout> | null = null;
watch(
  () => [
    calc.inputHumidity, calc.baseHumidity, calc.inputMixin, calc.baseMixin,
    calc.inputWeight, calc.storageTime, calc.processingOrder, calc.tonnePercentMethod,
    calc.storageBasis, calc.loadingRate, calc.dryingRate, calc.cleaningRate,
    calc.storageRate, calc.unloadingRate, calc.additionalCosts,
    calc.logisticsRate,
    calc.grainPriceType, calc.grainPrice,
    calc.selectedElevatorId, calc.selectedCultureName,
  ],
  () => {
    if (calcTimer) clearTimeout(calcTimer);
    calcTimer = setTimeout(() => calc.calculate(), 150);
    // Any input change invalidates the "already saved" status
    historyDirty.value = true;
  },
  { deep: true }
);

// Debounced auto-persist of grain price to elevator/culture
// (so leaving the screen or switching tabs doesn't lose the edit)
let pricePersistTimer: ReturnType<typeof setTimeout> | null = null;
watch(
  () => calc.grainPrice,
  (newPrice) => {
    if (newPrice <= 0 || !calc.selectedCultureName) return;
    if (pricePersistTimer) clearTimeout(pricePersistTimer);
    pricePersistTimer = setTimeout(async () => {
      const culture = cultureStore.cultures.find(c => c.name === calc.selectedCultureName);
      if (!culture) return;
      if (calc.selectedElevatorId) {
        const elevator = elevatorStore.elevators.find(e => e.id === calc.selectedElevatorId);
        if (elevator?.autoUpdatePrices) {
          const cp = { ...(elevator.culturePrices ?? {}), [culture.id]: newPrice };
          await elevatorStore.update(elevator.id, { culturePrices: cp });
        }
      } else if (settings.autoUpdateCulturePrices) {
        await cultureStore.addPrice(culture.id, newPrice);
      }
    }, 800);
  },
);

onUnmounted(() => {
  if (calcTimer) clearTimeout(calcTimer);
  if (pricePersistTimer) {
    clearTimeout(pricePersistTimer);
    // Flush any pending persist
    if (calc.grainPrice > 0 && calc.selectedCultureName) {
      const culture = cultureStore.cultures.find(c => c.name === calc.selectedCultureName);
      if (culture) {
        if (calc.selectedElevatorId) {
          const elevator = elevatorStore.elevators.find(e => e.id === calc.selectedElevatorId);
          if (elevator?.autoUpdatePrices) {
            const cp = { ...(elevator.culturePrices ?? {}), [culture.id]: calc.grainPrice };
            elevatorStore.update(elevator.id, { culturePrices: cp });
          }
        } else if (settings.autoUpdateCulturePrices) {
          cultureStore.addPrice(culture.id, calc.grainPrice);
        }
      }
    }
  }
});

const processingOrderOptions = computed(() => [
  { value: ProcessingOrder.Independent, label: t('calc.processingOrders.independent') },
  { value: ProcessingOrder.DryingAfterCleaning, label: t('calc.processingOrders.drying_after_cleaning') },
  { value: ProcessingOrder.CleaningAfterDrying, label: t('calc.processingOrders.cleaning_after_drying') },
]);

const tonnePercentOptions = computed(() => [
  { value: TonnePercentMethod.Deviation, label: t('calc.tonnePercentMethods.deviation') },
  { value: TonnePercentMethod.Duval, label: t('calc.tonnePercentMethods.duval') },
  { value: TonnePercentMethod.DeviationWithDuvalWriteoff, label: t('calc.tonnePercentMethods.deviation_with_duval_writeoff') },
]);

const storageBasisOptions = computed(() => [
  { value: StorageBasis.CreditedWeight, label: t('calc.storageBases.credited_weight') },
  { value: StorageBasis.PhysicalWeight, label: t('calc.storageBases.physical_weight') },
  { value: StorageBasis.PhysicalMinusDrying, label: t('calc.storageBases.physical_minus_drying') },
]);

const presetOptions = computed(() => [
  { value: ServicePreset.FieldSale, label: t('calc.presets.fieldSale') },
  { value: ServicePreset.StorageSale, label: t('calc.presets.storageSale') },
  { value: ServicePreset.FullCycle, label: t('calc.presets.fullCycle') },
]);

const serviceToggleList = computed(() => {
  const r = calc.result;
  const all = [
    { key: 'loading' as const, label: t('calc.loadingRate'), cost: r?.loadingCost ?? 0 },
    { key: 'drying' as const, label: t('calc.dryingRate'), cost: r?.dryingCost ?? 0 },
    { key: 'cleaning' as const, label: t('calc.cleaningRate'), cost: r?.cleaningCost ?? 0 },
    { key: 'storage' as const, label: t('calc.storageRate'), cost: r?.storageCost ?? 0 },
    { key: 'unloading' as const, label: t('calc.unloadingRate'), cost: r?.unloadingCost ?? 0 },
    { key: 'logistics' as const, label: t('calc.logisticsRate'), cost: r?.logisticsCost ?? 0 },
    { key: 'additionalCosts' as const, label: t('calc.additionalCosts'), cost: calc.additionalCosts },
  ];
  return all.filter(svc => svc.cost > 0);
});

function fmtWeight(value: number): string {
  if (value === null || value === undefined) return '-';
  return nf.formatWeight(value);
}

function fmtMoney(value: number): string {
  if (value === null || value === undefined) return '-';
  return nf.formatMoney(value);
}

function fmtMoneyPerTonne(value: number): string {
  if (value === null || value === undefined) return '-';
  return nf.formatMoney(value) + '/т';
}

// Rate cells
const rateCells = computed(() => [
  { key: 'loadingRate', label: t('calc.loadingRate'), unit: nf.currencySymbol.value + t('calc.unitPerTonne'), model: () => calc.loadingRate, set: (v: number | null) => { calc.loadingRate = v ?? 0; } },
  { key: 'dryingRate', label: t('calc.dryingRate'), unit: nf.currencySymbol.value + t('calc.unitPerTonnePercent'), model: () => calc.dryingRate, set: (v: number | null) => { calc.dryingRate = v ?? 0; } },
  { key: 'cleaningRate', label: t('calc.cleaningRate'), unit: nf.currencySymbol.value + t('calc.unitPerTonnePercent'), model: () => calc.cleaningRate, set: (v: number | null) => { calc.cleaningRate = v ?? 0; } },
  { key: 'storageRate', label: t('calc.storageRate'), unit: nf.currencySymbol.value + t('calc.unitPerTonneDay'), model: () => calc.storageRate, set: (v: number | null) => { calc.storageRate = v ?? 0; } },
  { key: 'unloadingRate', label: t('calc.unloadingRate'), unit: nf.currencySymbol.value + t('calc.unitPerTonne'), model: () => calc.unloadingRate, set: (v: number | null) => { calc.unloadingRate = v ?? 0; } },
  { key: 'logisticsRate', label: t('calc.logisticsRate'), unit: nf.currencySymbol.value + t('calc.unitPerTonne'), model: () => calc.logisticsRate, set: (v: number | null) => { calc.logisticsRate = v ?? 0; } },
  { key: 'additionalCosts', label: t('calc.additionalCosts'), unit: nf.currencySymbol.value, model: () => calc.additionalCosts, set: (v: number | null) => { calc.additionalCosts = v ?? 0; } },
]);

// Breakdown bottom sheet
const showBreakdown = ref(false);

// Compare with another elevator
const showCompareSheet = ref(false);
const compareElevators = computed(() =>
  elevatorStore.elevators.filter(e => e.id !== calc.selectedElevatorId),
);
function switchToElevator(id: string) {
  showCompareSheet.value = false;
  onElevatorChange(id);
  calc.calculate();
}

function openBreakdown() {
  if (calc.result) showBreakdown.value = true;
}

// ─── TP breakdown details ───────────────────────────────────
function r2(v: number): number {
  return Number(Math.round(parseFloat(v + 'e2')) + 'e-2');
}
function r3(v: number): number {
  return Number(Math.round(parseFloat(v + 'e3')) + 'e-3');
}

const tpDetail = computed(() => {
  if (!calc.result) return null;
  const r = calc.result;
  const W = r.creditedWeight + r.weightLoss; // physical weight in tonnes
  const H = calc.inputHumidity ?? 0;
  const Hb = calc.baseHumidity ?? 0;
  const M = calc.inputMixin ?? 0;
  const Mb = calc.baseMixin ?? 0;
  const method = calc.tonnePercentMethod;
  const order = calc.processingOrder;

  const dryDuval = H > Hb && Hb < 100 ? r2(100 * (H - Hb) / (100 - Hb)) : 0;
  const cleanDuval = M > Mb && Mb < 100 ? r2(100 * (M - Mb) / (100 - Mb)) : 0;
  const dryDev = H > Hb ? r2(H - Hb) : 0;
  const cleanDev = M > Mb ? r2(M - Mb) : 0;

  const isDuval = method === TonnePercentMethod.Duval;
  const isHybrid = method === TonnePercentMethod.DeviationWithDuvalWriteoff;

  const dryPercent = isDuval ? dryDuval : dryDev;
  const cleanPercent = isDuval ? cleanDuval : cleanDev;

  let dryWeight = W;
  let cleanWeight = W;
  let intermediateWeight: number | null = null;
  let intermediateLabel = '';
  let intermediateFormula = '';

  if (order === ProcessingOrder.DryingAfterCleaning) {
    const wp = isHybrid ? cleanDuval : cleanDev;
    intermediateWeight = r3(W - wp / 100 * W);
    intermediateLabel = 'weightAfterCleaning';
    intermediateFormula = `${nf.formatNumber(W, 3)} − ${nf.formatNumber(wp, 2)}% × ${nf.formatNumber(W, 3)} = ${nf.formatNumber(intermediateWeight, 3)}`;
    dryWeight = intermediateWeight;
  } else if (order === ProcessingOrder.CleaningAfterDrying) {
    const wp = isHybrid ? dryDuval : dryDev;
    intermediateWeight = r3(W - wp / 100 * W);
    intermediateLabel = 'weightAfterDrying';
    intermediateFormula = `${nf.formatNumber(W, 3)} − ${nf.formatNumber(wp, 2)}% × ${nf.formatNumber(W, 3)} = ${nf.formatNumber(intermediateWeight, 3)}`;
    cleanWeight = intermediateWeight;
  }

  return {
    dryPercent, cleanPercent,
    dryWeight, cleanWeight,
    intermediateWeight, intermediateLabel, intermediateFormula,
  };
});

const bdOps = computed(() => {
  if (!calc.result || !tpDetail.value) return [];
  const r = calc.result;
  const tp = tpDetail.value;
  const W = r.creditedWeight + r.weightLoss; // physical weight

  const isDuval = calc.tonnePercentMethod === TonnePercentMethod.Duval;
  const H = calc.inputHumidity ?? 0;
  const Hb = calc.baseHumidity ?? 0;
  const M = calc.inputMixin ?? 0;
  const Mb = calc.baseMixin ?? 0;

  const dryPercentFormula = isDuval
    ? `100 × (${H} − ${Hb}) / (100 − ${Hb}) = ${nf.formatNumber(tp.dryPercent, 2)}%`
    : `${H} − ${Hb} = ${nf.formatNumber(tp.dryPercent, 2)}%`;

  const cleanPercentFormula = isDuval
    ? `100 × (${M} − ${Mb}) / (100 − ${Mb}) = ${nf.formatNumber(tp.cleanPercent, 2)}%`
    : `${M} − ${Mb} = ${nf.formatNumber(tp.cleanPercent, 2)}%`;

  // Weight losses in tonnes (Duval-based, always)
  const dryLossTonnes = r3(W * r.humidityLossPercent / 100);
  const cleanLossTonnes = r3(W * r.mixinLossPercent / 100);

  const dryOp = {
    type: 'drying' as const,
    title: t('calc.dryingRate'),
    diffLabel: t('calc.humidityDiff'),
    diff: `${H} − ${Hb} = ${nf.formatNumber(H - Hb, 2)}%`,
    lossLabel: t('calc.humidityLoss'),
    lossPercent: r.humidityLossPercent,
    lossTonnes: dryLossTonnes,
    lossFormula: `${nf.formatNumber(W, 3)} × ${nf.formatNumber(r.humidityLossPercent, 2)}% = ${nf.formatNumber(dryLossTonnes, 3)} т`,
    tpLabel: t('calc.dryingTonnePercents'),
    tp: r.dryingTonnePercents,
    tpPercentFormula: dryPercentFormula,
    tpFormula: `${nf.formatNumber(tp.dryPercent, 2)} × ${nf.formatNumber(tp.dryWeight, 3)} = ${nf.formatNumber(r.dryingTonnePercents, 2)}`,
  };

  const cleanOp = {
    type: 'cleaning' as const,
    title: t('calc.cleaningRate'),
    diffLabel: t('calc.mixinDiff'),
    diff: `${M} − ${Mb} = ${nf.formatNumber(M - Mb, 2)}%`,
    lossLabel: t('calc.mixinLoss'),
    lossPercent: r.mixinLossPercent,
    lossTonnes: cleanLossTonnes,
    lossFormula: `${nf.formatNumber(W, 3)} × ${nf.formatNumber(r.mixinLossPercent, 2)}% = ${nf.formatNumber(cleanLossTonnes, 3)} т`,
    tpLabel: t('calc.cleaningTonnePercents'),
    tp: r.cleaningTonnePercents,
    tpPercentFormula: cleanPercentFormula,
    tpFormula: `${nf.formatNumber(tp.cleanPercent, 2)} × ${nf.formatNumber(tp.cleanWeight, 3)} = ${nf.formatNumber(r.cleaningTonnePercents, 2)}`,
  };

  if (calc.processingOrder === ProcessingOrder.DryingAfterCleaning) {
    return [cleanOp, dryOp];
  }
  return [dryOp, cleanOp];
});

const grainInWasteDetail = computed(() => {
  if (!calc.result) return null;
  const giw = settings.grainInWastePercent;
  const r = calc.result;
  if (giw <= 0 || r.mixinLossPercent <= 0) return null;
  const W = r.creditedWeight + r.weightLoss;
  const wasteWeight = r3(W * r.mixinLossPercent / 100);
  const grainLost = r3(wasteWeight * giw / 100);
  return { giw, wasteWeight, grainLost };
});

function buildPresetAnalyses(): PresetAnalysis[] | undefined {
  if (!calc.result || calc.grainPrice <= 0) return undefined;
  return computeAllPresetAnalyses(calc.buildInput(), calc.result);
}

async function printPdf() {
  if (!calc.result) return;
  if (!paywall.canExport()) {
    toast.show(t('settings.exportLimit'), 'info');
    return;
  }
  try {
    await pdfExport.generate(
      calc.buildInput(),
      calc.result,
      calc.selectedElevatorName,
      settings.language,
      nf.currencySymbol.value,
      calc.selectedCultureName,
      buildPresetAnalyses(),
    );
  } catch (e) {
    console.error('PDF generation failed:', e);
    toast.show(String(e), 'error');
  }
}

// ─── Note prompt for save/receive ───────────────────────
const showNoteSheet = ref(false);
const noteText = ref('');
let _noteAction: 'save' | 'receive' = 'save';

function promptSave() {
  _noteAction = 'save';
  noteText.value = '';
  showNoteSheet.value = true;
}

function promptReceive() {
  _noteAction = 'receive';
  noteText.value = '';
  showNoteSheet.value = true;
}

async function confirmNoteAction() {
  showNoteSheet.value = false;
  const note = noteText.value.trim() || undefined;
  if (_noteAction === 'save') {
    await doSave(note);
  } else {
    await doReceiveGrain(note);
  }
}

async function doSave(note?: string) {
  try {
    const count = await container.historyRepository.count();
    if (!paywall.canViewHistory(count)) {
      toast.show(t('settings.historyLimit'), 'info');
      return;
    }
    const ok = await calc.saveToHistory(note);
    if (ok) historyDirty.value = false;
    toast.show(t(ok ? 'common.saved' : 'common.error'), ok ? 'success' : 'error');
  } catch {
    toast.show(t('common.error'), 'error');
  }
}

// Try to also write a history entry from a Receive action.
// Quiet on failure: receive must succeed even if history write doesn't.
async function maybeAutoSaveHistory(note?: string): Promise<void> {
  if (!historyDirty.value) return; // already saved this exact calc
  try {
    const count = await container.historyRepository.count();
    if (!paywall.canViewHistory(count)) return; // silently skip on limit
    const ok = await calc.saveToHistory(note);
    if (ok) historyDirty.value = false;
  } catch { /* don't surface — the receive itself succeeded */ }
}

const canReceive = computed(() =>
  !!calc.result && !!calc.selectedElevatorId && !!calc.selectedCultureName
);

async function doReceiveGrain(note?: string) {
  if (!calc.result || !calc.selectedElevatorId) return;
  try {
    // Receive writes to Ledger and ALSO to History (deduped) — so the
    // user can later find this calculation in History without having
    // to remember to press Save first. If the user already pressed
    // Save just before Receive, historyDirty is false and we skip the
    // duplicate write inside maybeAutoSaveHistory().

    // Check ledger limit
    if (!paywall.canAddLedgerOperation()) {
      toast.show(t('settings.ledgerLimit'), 'info');
      return;
    }

    // Create ledger receipt
    const input = calc.buildInput();
    const r = calc.result;
    // Bug #88-A: totalValue must use the weight basis matching the price type.
    // Was always creditedWeight, undercounting batches priced per physical tonne.
    const valueWeight = calc.grainPriceType === GrainPriceType.PhysicalWeight ? input.inputWeight : r.creditedWeight;
    // Bug #88-E: serviceCostPerTonne stored WITHOUT storage. Storage is computed
    // dynamically by LedgerView from op.date to today (single source of truth,
    // no double-count). The full breakdown still retains the planned storage
    // cost for audit purposes (Bug #88-D).
    const serviceWithoutStorage = r.creditedWeight > 0
      ? Math.round(((r.loadingCost + r.dryingCost + r.cleaningCost + r.unloadingCost + r.logisticsCost + input.additionalCosts) / r.creditedWeight) * 100) / 100
      : 0;
    const op = await ledger.addReceipt({
      elevatorId: calc.selectedElevatorId,
      elevatorName: calc.selectedElevatorName,
      cultureName: calc.selectedCultureName,
      date: new Date().toISOString().slice(0, 10),
      physicalWeight: input.inputWeight,
      creditedWeight: r.creditedWeight,
      humidity: input.inputHumidity,
      mixin: input.inputMixin,
      baseHumidity: input.baseHumidity,                                         // Bug #88-C
      baseMixin: input.baseMixin,                                               // Bug #88-C
      pricePerTonne: calc.grainPrice > 0 ? calc.grainPrice : undefined,
      priceType: calc.grainPriceType,
      totalValue: calc.grainPrice > 0 ? Math.round(valueWeight * calc.grainPrice * 100) / 100 : undefined,
      serviceCostPerTonne: serviceWithoutStorage > 0 ? serviceWithoutStorage : undefined,
      // Bug #88-D: full per-receipt breakdown for retrospective audit
      breakdown: r.creditedWeight > 0 ? {
        humidityLossPercent: r.humidityLossPercent,
        mixinLossPercent: r.mixinLossPercent,
        dryingTP: r.dryingTonnePercents,
        cleaningTP: r.cleaningTonnePercents,
        costs: {
          loading: r.loadingCost,
          drying: r.dryingCost,
          cleaning: r.cleaningCost,
          storage: r.storageCost,
          unloading: r.unloadingCost,
          logistics: r.logisticsCost,
          additional: input.additionalCosts,
        },
      } : undefined,
      note,
    });
    if (op) {
      // Mirror to history (deduped via historyDirty inside helper)
      await maybeAutoSaveHistory(note);
    }
    toast.show(t(op ? 'ledger.received' : 'common.error'), op ? 'success' : 'error');
  } catch (e) {
    if (import.meta.env.DEV) console.error('[LEDGER] error:', e);
    toast.show(t('common.error'), 'error');
  }
}

async function shareResult() {
  if (!calc.result) return;
  if (!paywall.canExport()) {
    toast.show(t('settings.exportLimit'), 'info');
    return;
  }
  const text = exportService.formatAsText(
    calc.buildInput(),
    calc.result,
    calc.selectedElevatorName,
    settings.language,
    nf.currencySymbol.value,
    calc.selectedCultureName,
    buildPresetAnalyses(),
  );
  await exportService.share(text);
}
</script>

<template>
  <div class="calculator-view" :class="{ 'has-elevator': hasElevator }">
    <!-- Bug #87-D: historical-view banner -->
    <div v-if="calc.loadedFromRecordId" class="historical-banner">
      <span class="historical-banner-icon">📅</span>
      <span class="historical-banner-text">
        {{ t('history.loadedFrom') }} {{ formatLoadedDate(calc.loadedFromRecordAt) }}
      </span>
      <button class="historical-banner-close" @click="calc.clearLoadedFromRecord()" :aria-label="t('common.close')">×</button>
    </div>

    <!-- Setup hints -->
    <div v-if="elevatorStore.elevators.length === 0" class="hint-banner" @click="router.push('/elevators/new')">
      <div class="hint-icon">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 21h18M5 21V7l7-4 7 4v14M9 21v-6h6v6"/></svg>
      </div>
      <div class="hint-text">
        <span class="hint-title">{{ t('hints.addElevator') }}</span>
        <span class="hint-desc">{{ t('hints.addElevatorDesc') }}</span>
      </div>
      <svg class="hint-arrow" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="9 18 15 12 9 6"/></svg>
    </div>

    <div v-if="cultureStore.cultures.length === 0" class="hint-banner" @click="router.push('/cultures')">
      <div class="hint-icon">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2L2 7l10 5 10-5-10-5z"/><path d="M2 17l10 5 10-5"/><path d="M2 12l10 5 10-5"/></svg>
      </div>
      <div class="hint-text">
        <span class="hint-title">{{ t('hints.addCulture') }}</span>
        <span class="hint-desc">{{ t('hints.addCultureDesc') }}</span>
      </div>
      <svg class="hint-arrow" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="9 18 15 12 9 6"/></svg>
    </div>

    <!-- Elevator & culture selectors -->
    <SectionCard class="section-selectors" v-if="elevatorOptions.length > 0 || cultureStore.cultures.length > 0">
      <div v-if="elevatorOptions.length > 0" class="elevator-select-row">
        <AppSelect
          class="elevator-select"
          :modelValue="calc.selectedElevatorId ?? ''"
          :label="t('history.elevator')"
          :options="elevatorOptions"
          :hideLabel="true"
          :placeholder="t('calc.selectElevator')"
          @update:modelValue="onElevatorChange"
        />
        <button
          v-if="hasElevator"
          class="elevator-edit-btn"
          :title="t('elevators.edit')"
          @click="router.push(`/elevators/${calc.selectedElevatorId}`)"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M17 3a2.85 2.85 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/>
          </svg>
        </button>
        <button
          v-if="hasElevator"
          class="elevator-clear-btn"
          @click="clearElevator"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
          </svg>
        </button>
      </div>
      <template v-if="cultureStore.cultures.length > 0">
        <div class="culture-row">
          <AppSelect
            class="culture-select"
            :modelValue="calc.selectedCultureName ? cultureStore.cultures.find(c => c.name === calc.selectedCultureName)?.id ?? '' : ''"
            :label="t('calc.culture')"
            :options="cultureOptions"
            :hideLabel="true"
            :placeholder="t('calc.selectCulture')"
            @update:modelValue="onCultureChange"
          />
          <button
            class="culture-edit-btn"
            :title="t('calc.grainPrice')"
            @click="togglePriceEditor()"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M17 3a2.85 2.85 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/>
            </svg>
          </button>
        </div>
        <div v-if="showPriceEditor" class="price-editor">
          <AppInput
            v-model="calc.grainPrice"
            :label="t('calc.grainPrice')"
            :min="0" :intDigits="8" :decDigits="2"
            :suffix="nf.currencySymbol.value"
          />
          <div class="price-type-seg-wrap">
            <span class="price-type-seg-label">{{ t('calc.grainPriceType') }}</span>
            <div class="price-type-seg">
              <button
                class="price-type-btn"
                :class="{ 'price-type-btn--active': calc.grainPriceType === GrainPriceType.PhysicalWeight }"
                @click="calc.grainPriceType = GrainPriceType.PhysicalWeight"
              >{{ t('calc.priceTypeShort.physical') }}</button>
              <button
                class="price-type-btn"
                :class="{ 'price-type-btn--active': calc.grainPriceType === GrainPriceType.CreditedWeight }"
                @click="calc.grainPriceType = GrainPriceType.CreditedWeight"
              >{{ t('calc.priceTypeShort.credited') }}</button>
            </div>
          </div>
        </div>
      </template>
      <div class="price-only-row" v-else>
        <AppInput
          v-model="calc.grainPrice"
          :label="t('calc.grainPrice')"
          :min="0" :intDigits="8" :decDigits="2"
          :suffix="nf.currencySymbol.value"
        />
        <div class="price-type-seg-wrap">
          <span class="price-type-seg-label">{{ t('calc.grainPriceType') }}</span>
          <div class="price-type-seg">
            <button
              class="price-type-btn"
              :class="{ 'price-type-btn--active': calc.grainPriceType === GrainPriceType.PhysicalWeight }"
              @click="calc.grainPriceType = GrainPriceType.PhysicalWeight"
            >{{ t('calc.priceTypeShort.physical') }}</button>
            <button
              class="price-type-btn"
              :class="{ 'price-type-btn--active': calc.grainPriceType === GrainPriceType.CreditedWeight }"
              @click="calc.grainPriceType = GrainPriceType.CreditedWeight"
            >{{ t('calc.priceTypeShort.credited') }}</button>
          </div>
        </div>
      </div>
    </SectionCard>

    <!-- Input parameters — table layout for quality, grid for weight -->
    <SectionCard class="section-inputs" :title="t('calc.inputParams')">
      <div class="quality-table">
        <div class="quality-table-row">
          <span class="quality-table-label">{{ t('calc.humidity') }}</span>
          <div class="quality-table-cell">
            <AppInput
              v-model="calc.inputHumidity"
              :label="''"
              :placeholder="t('calc.colFact')"
              :min="0" :max="100" :required="true"
              :intDigits="2" :decDigits="2"
              suffix="%"
            />
          </div>
          <div class="quality-table-cell">
            <span v-if="hasElevator" class="quality-base-num">{{ calc.baseHumidity ?? '-' }}%</span>
            <AppInput
              v-else
              v-model="calc.baseHumidity"
              :label="''"
              :placeholder="t('calc.colBase')"
              :min="0" :max="100" :required="true"
              :intDigits="2" :decDigits="2"
              suffix="%"
            />
          </div>
        </div>
        <div class="quality-table-row">
          <span class="quality-table-label">{{ t('calc.mixin') }}</span>
          <div class="quality-table-cell">
            <AppInput
              v-model="calc.inputMixin"
              :label="''"
              :placeholder="t('calc.colFact')"
              :min="0" :max="100" :required="true"
              :intDigits="2" :decDigits="2"
              suffix="%"
            />
          </div>
          <div class="quality-table-cell">
            <span v-if="hasElevator" class="quality-base-num">{{ calc.baseMixin ?? '-' }}%</span>
            <AppInput
              v-else
              v-model="calc.baseMixin"
              :label="''"
              :placeholder="t('calc.colBase')"
              :min="0" :max="100" :required="true"
              :intDigits="2" :decDigits="2"
              suffix="%"
            />
          </div>
        </div>
      </div>
      <div class="input-grid input-grid--weight">
        <AppInput
          v-model="calc.inputWeight"
          :label="settings.weightUnit === 'kg' ? t('calc.inputWeight') : t('calc.inputWeightTonnes')"
          :min="0" :required="true"
          :intDigits="settings.weightUnit === 'kg' ? 9 : 6" :decDigits="settings.weightUnit === 'kg' ? 0 : 3"
          :suffix="settings.weightUnit === 'kg' ? t('calc.unitKg') : t('calc.unitTonne')"
        />
        <AppInput
          v-model="calc.storageTime"
          :label="t('calc.storageTime')"
          :min="0"
          :intDigits="4" :decDigits="0"
        />
      </div>
    </SectionCard>

    <!-- Processing settings — collapsible, secondary -->
    <SectionCard class="section-processing" :title="t('calc.processingOrder')" :collapsible="true" :collapsed="true">
      <div class="field-with-tip">
        <AppSelect
          v-model="calc.processingOrder"
          :label="t('calc.processingOrder')"
          :options="processingOrderOptions"
        />
        <InfoTip :text="t('calc.processingOrderTip')" />
      </div>
      <div class="field-with-tip">
        <AppSelect
          v-model="calc.tonnePercentMethod"
          :label="t('calc.tonnePercentMethod')"
          :options="tonnePercentOptions"
        />
        <InfoTip :text="t('calc.tonnePercentMethodTip')" />
      </div>
      <!-- KZ: storage always on physical weight per regulations, hide selector -->
      <div v-if="!isKZ" class="field-with-tip">
        <AppSelect
          v-model="calc.storageBasis"
          :label="t('calc.storageBasis')"
          :options="storageBasisOptions"
        />
        <InfoTip :text="t('calc.storageBasisTip')" />
      </div>
    </SectionCard>

    <!-- Rates — collapsible -->
    <SectionCard class="section-rates" :title="t('calc.rates')" :collapsible="true" :collapsed="!!calc.selectedElevatorName">
      <div class="elevator-badge" v-if="calc.selectedElevatorName">
        {{ calc.selectedElevatorName }}
      </div>
      <div class="rate-grid">
        <label v-for="rc in rateCells" :key="rc.key" class="rate-cell" :class="{ 'rate-cell--active': rc.model() > 0 }">
          <span class="rate-cell-name">{{ rc.label }}</span>
          <span class="rate-cell-display">{{ rc.model() > 0 ? nf.formatNumber(rc.model(), 2) : '—' }} <span class="rate-cell-unit">{{ rc.unit }}</span></span>
          <input
            type="text"
            inputmode="decimal"
            class="rate-cell-input"
            :value="rc.model() || ''"
            @input="rc.set(parseFloat(($event.target as HTMLInputElement).value.replace(',','.')) || 0)"
            @focus="($event.target as HTMLInputElement).select()"
          />
        </label>
      </div>
    </SectionCard>


    <!-- Results -->
    <div v-if="calc.result" class="results-section">
      <SectionCard :title="t('calc.results')">
        <ResultRow
          :label="t('calc.creditedWeight')"
          :value="fmtWeight(calc.result.creditedWeight)"
          :highlight="true"
          :clickable="true"
          class="clickable-row"
          @click.native="openBreakdown()"
        />
        <ResultRow
          v-if="calc.result.weightLoss > 0"
          :label="t('calc.weightLoss')"
          :value="`${fmtWeight(calc.result.weightLoss)} (${calc.result.weightLossPercent}%)`"
          :clickable="true"
          class="clickable-row"
          @click.native="openBreakdown()"
        />

        <!-- Service impact -->
        <div class="breakeven-divider"></div>
        <div class="subsection-title">{{ t('calc.serviceImpact') }}</div>

        <div class="segment-control">
          <button
            v-for="p in presetOptions"
            :key="p.value"
            class="segment-btn"
            :class="{ 'segment-btn--active': calc.activePreset === p.value }"
            @click="calc.applyServicePreset(p.value)"
          >
            {{ p.label }}
          </button>
        </div>

        <div class="service-buttons">
          <button
            v-for="svc in serviceToggleList"
            :key="svc.key"
            class="svc-btn"
            :class="{ 'svc-btn--active': calc.serviceSelection[svc.key] }"
            @click="calc.toggleService(svc.key)"
          >
            <span class="svc-btn-name">{{ svc.label }}</span>
            <span class="svc-btn-cost">{{ fmtMoney(svc.cost) }}</span>
          </button>
        </div>

        <ResultRow
          :label="t('calc.selectedServicesCost')"
          :value="fmtMoney(calc.selectedServicesCost)"
        />
        <ResultRow
          :label="t('calc.costPerCreditedTonne')"
          :value="fmtMoney(calc.selectedCostPerCreditedTonne)"
        />

        <template v-if="calc.grainPrice > 0">
          <!-- Input price + Revenue -->
          <div class="breakeven-divider"></div>
          <ResultRow
            :label="calc.grainPriceType === 'physical_weight' ? t('calc.pricePerPhysical') : t('calc.pricePerCredited')"
            :value="fmtMoneyPerTonne(calc.grainPrice)"
          />
          <ResultRow
            :label="t('calc.grossRevenue')"
            :value="fmtMoney(calc.grossRevenue)"
          />
          <ResultRow
            :label="t('calc.serviceCostPercent')"
            :value="`${calc.serviceCostPercent}%`"
          />
          <ResultRow
            :label="t('calc.netRevenue')"
            :value="fmtMoney(calc.netRevenue)"
            :highlight="true"
          />

          <!-- Prices per weight type -->
          <div class="breakeven-divider"></div>
          <ResultRow
            v-if="calc.grainPriceType !== 'physical_weight'"
            :label="t('calc.pricePerPhysical')"
            :value="fmtMoneyPerTonne(calc.pricePhysical)"
          />
          <ResultRow
            v-if="calc.grainPriceType !== 'credited_weight'"
            :label="t('calc.pricePerCredited')"
            :value="fmtMoneyPerTonne(calc.priceCredited)"
          />

          <!-- Storage breakeven (always in credited weight) -->
          <template v-if="calc.storagePriceIncrease > 0">
            <div class="breakeven-divider"></div>
            <ResultRow
              :label="t('calc.storageBreakevenPrice')"
              :value="fmtMoneyPerTonne(calc.storageBreakevenPrice)"
              :highlight="true"
            />
            <ResultRow
              :label="t('calc.storagePriceIncrease')"
              :value="'+' + fmtMoneyPerTonne(calc.storagePriceIncrease)"
            />
          </template>
        </template>

        <!-- Toolbar -->
        <div class="breakeven-divider"></div>
        <div class="toolbar">
          <button class="toolbar-btn toolbar-btn--save" @click="promptSave()" :title="t('calc.save')">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/></svg>
          </button>
          <button
            v-if="canReceive"
            class="toolbar-btn toolbar-btn--receive"
            @click="promptReceive()"
            :title="t('ledger.receive')"
          >
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
          </button>
          <button class="toolbar-btn" @click="printPdf()" :title="t('common.share')">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/></svg>
          </button>
          <button class="toolbar-btn toolbar-btn--danger" @click="calc.reset()" :title="t('calc.reset')">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/></svg>
          </button>
        </div>
        <!-- Compare with another elevator -->
        <button
          v-if="elevatorStore.elevators.length > 1 && calc.selectedElevatorId"
          class="btn-compare"
          @click="showCompareSheet = true"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="17 1 21 5 17 9"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><polyline points="7 23 3 19 7 15"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/></svg>
          {{ t('calc.compareElevator') }}
        </button>
      </SectionCard>
    </div>

    <!-- Error -->
    <div v-if="calc.error" class="error-message">
      {{ calc.error }}
    </div>

    <!-- Breakdown bottom sheet -->
    <BottomSheet :open="showBreakdown" :title="t('calc.breakdown')" @close="showBreakdown = false">
      <template v-if="calc.result">
        <div class="bd-section">
          <div class="bd-row">
            <span class="bd-label">{{ t('calc.physicalWeight') }}</span>
            <span class="bd-value">{{ fmtWeight(calc.result.creditedWeight + calc.result.weightLoss) }}</span>
          </div>
        </div>

        <!-- Operations in processing order -->
        <template v-for="(op, idx) in bdOps" :key="op.type">
          <div class="bd-section">
            <div class="bd-section-title">{{ op.title }}</div>
            <div class="bd-row">
              <span class="bd-label">{{ op.diffLabel }}</span>
              <span class="bd-value">{{ op.diff }}</span>
            </div>
            <div class="bd-row">
              <span class="bd-label">{{ op.lossLabel }}</span>
              <span class="bd-value bd-accent">{{ op.lossPercent }}%</span>
            </div>
            <div class="bd-row">
              <span class="bd-label">{{ t('calc.weightLoss') }}</span>
              <span class="bd-value bd-accent">{{ nf.formatWeight(op.lossTonnes) }}</span>
            </div>
            <code class="bd-formula-mini">{{ op.lossFormula }}</code>
            <div class="bd-row bd-tp-row">
              <span class="bd-label bd-tp-label">{{ op.tpLabel }}</span>
              <span class="bd-value bd-tp-value">{{ nf.formatNumber(op.tp, 2) }}</span>
            </div>
          </div>

          <!-- Intermediate weight between sequential operations -->
          <div v-if="idx === 0 && tpDetail && tpDetail.intermediateWeight !== null" class="bd-intermediate">
            <div class="bd-row">
              <span class="bd-label">{{ t('calc.' + tpDetail.intermediateLabel) }}</span>
              <span class="bd-value bd-accent">{{ nf.formatWeight(tpDetail.intermediateWeight) }}</span>
            </div>
            <code class="bd-formula-mini">{{ tpDetail.intermediateFormula }}</code>
          </div>
        </template>

        <!-- Grain in waste -->
        <div v-if="grainInWasteDetail" class="bd-section">
          <div class="bd-section-title">{{ t('calc.grainInWasteLoss') }}</div>
          <div class="bd-row">
            <span class="bd-label">{{ t('settings.grainInWaste') }}</span>
            <span class="bd-value">{{ grainInWasteDetail.giw }}%</span>
          </div>
          <div class="bd-row">
            <span class="bd-label">{{ t('calc.weightLoss') }}</span>
            <span class="bd-value bd-accent">{{ nf.formatWeight(grainInWasteDetail.grainLost) }}</span>
          </div>
          <code class="bd-formula-mini">{{ nf.formatNumber(grainInWasteDetail.wasteWeight, 3) }} × {{ grainInWasteDetail.giw }}% = {{ nf.formatNumber(grainInWasteDetail.grainLost, 3) }} т</code>
        </div>

        <div class="bd-section">
          <div class="bd-section-title">{{ t('calc.results') }}</div>
          <div class="bd-row">
            <span class="bd-label">{{ t('calc.totalLoss') }}</span>
            <span class="bd-value bd-accent">{{ nf.formatNumber(calc.result.humidityLossPercent + calc.result.mixinLossPercent, 2) }}%</span>
          </div>
          <div class="bd-note">{{ t('calc.totalLossNote') }}</div>
          <div class="bd-row bd-highlight">
            <span class="bd-label">{{ t('calc.creditedWeight') }}</span>
            <span class="bd-value bd-primary">{{ fmtWeight(calc.result.creditedWeight) }}</span>
          </div>
          <div class="bd-row bd-highlight" v-if="calc.result.weightLoss > 0">
            <span class="bd-label">{{ t('calc.weightLoss') }}</span>
            <span class="bd-value bd-primary">{{ fmtWeight(calc.result.weightLoss) }} ({{ calc.result.weightLossPercent }}%)</span>
          </div>
        </div>

        <div class="bd-formula">
          <div class="bd-formula-title">{{ t('calc.formula') }}</div>
          <template v-if="grainInWasteDetail">
            <code class="bd-formula-text">W<sub>cred</sub> = W<sub>phys</sub> × (1 − (H<sub>loss</sub> + M<sub>loss</sub>) / 100) − W<sub>grain_waste</sub></code>
            <code class="bd-formula-text">{{ fmtWeight(calc.result.creditedWeight) }} = {{ fmtWeight(calc.result.creditedWeight + calc.result.weightLoss) }} × (1 − {{ nf.formatNumber(calc.result.humidityLossPercent + calc.result.mixinLossPercent, 2) }}%) − {{ nf.formatNumber(grainInWasteDetail.grainLost, 3) }}</code>
          </template>
          <template v-else>
            <code class="bd-formula-text">W<sub>cred</sub> = W<sub>phys</sub> × (1 − (H<sub>loss</sub> + M<sub>loss</sub>) / 100)</code>
            <code class="bd-formula-text">{{ fmtWeight(calc.result.creditedWeight) }} = {{ fmtWeight(calc.result.creditedWeight + calc.result.weightLoss) }} × (1 − {{ nf.formatNumber(calc.result.humidityLossPercent + calc.result.mixinLossPercent, 2) }}%)</code>
          </template>
        </div>
      </template>
    </BottomSheet>

    <!-- Compare elevator picker -->
    <BottomSheet :open="showCompareSheet" :title="t('calc.compareElevator')" @close="showCompareSheet = false">
      <div class="compare-list">
        <button
          v-for="el in compareElevators"
          :key="el.id"
          class="compare-item"
          @click="switchToElevator(el.id)"
        >
          <span class="compare-item-name">{{ el.name }}</span>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>
        </button>
      </div>
    </BottomSheet>

    <!-- Note prompt sheet -->
    <BottomSheet :open="showNoteSheet" :title="t('ledger.note')" @close="showNoteSheet = false">
      <div class="note-sheet">
        <textarea
          v-model="noteText"
          class="note-input"
          rows="2"
          :placeholder="t('ledger.notePlaceholder')"
          @keydown.enter.ctrl.prevent="confirmNoteAction()"
        ></textarea>
        <div class="note-actions">
          <button class="btn btn-secondary btn-sm" @click="showNoteSheet = false">{{ t('common.cancel') }}</button>
          <button class="btn btn-primary btn-sm" @click="confirmNoteAction()">{{ t('common.save') }}</button>
        </div>
      </div>
    </BottomSheet>
  </div>
</template>

<style scoped>
.note-sheet { padding: 0 4px; }
.note-input {
  width: 100%; padding: 10px 12px; font-size: 15px;
  border: 1px solid var(--color-border); border-radius: 8px;
  background: var(--color-input-bg); color: var(--color-text);
  outline: none; resize: none; font-family: inherit;
  -webkit-appearance: none; box-sizing: border-box;
}
.note-input:focus { border-color: var(--color-primary); box-shadow: 0 0 0 3px var(--color-primary-alpha); }
.note-actions { display: flex; gap: 8px; margin-top: 12px; }
.note-actions .btn { flex: 1; padding: 12px; border: none; border-radius: 10px; font-size: 15px; font-weight: 600; cursor: pointer; }
.note-actions .btn-primary { background: var(--color-primary); color: #fff; }
.note-actions .btn-secondary { background: var(--color-secondary-bg); color: var(--color-text); }
.historical-banner {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  margin: 0 0 12px;
  background: #fff8e1;
  border-left: 4px solid #ffc107;
  border-radius: 6px;
  font-size: 14px;
  color: #5d4037;
}
.theme-dark .historical-banner {
  background: rgba(255, 193, 7, 0.12);
  color: #ffe082;
}
.historical-banner-icon { font-size: 18px; line-height: 1; }
.historical-banner-text { flex: 1; }
.historical-banner-close {
  border: none;
  background: transparent;
  font-size: 24px;
  line-height: 1;
  cursor: pointer;
  color: inherit;
  padding: 0 4px;
  min-width: 32px; min-height: 32px;
}
.historical-banner-close:active { opacity: 0.6; }

.calculator-view {
  display: flex;
  flex-direction: column;
  gap: 0;
  padding: 12px;
  max-width: 100%;
  overflow-x: hidden;
  box-sizing: border-box;
}
.calculator-view > * {
  min-width: 0;
}
.hint-banner {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 14px;
  margin-bottom: 8px;
  background: var(--color-primary-alpha);
  border: 1px solid var(--color-primary);
  border-radius: 12px;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}
.hint-banner:active {
  opacity: 0.8;
}
.hint-icon {
  flex-shrink: 0;
  color: var(--color-primary);
}
.hint-text {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.hint-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--color-text);
}
.hint-desc {
  font-size: 12px;
  color: var(--color-text-secondary);
  line-height: 1.3;
}
.hint-arrow {
  flex-shrink: 0;
  color: var(--color-primary);
}
/* When elevator is selected, show results right after inputs */
.has-elevator .section-selectors  { order: 1; }
.has-elevator .section-inputs     { order: 2; }
.has-elevator .results-section    { order: 3; }
.has-elevator .section-processing { order: 4; }
.has-elevator .section-rates      { order: 5; }
.has-elevator .error-message      { order: 6; }
.field-with-tip {
  display: flex;
  align-items: flex-start;
  gap: 0;
}
.field-with-tip :deep(.form-group) {
  flex: 1;
  min-width: 0;
}
.field-with-tip > :last-child {
  margin-top: 1px;
}
.input-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0 12px;
}
.input-grid--weight {
  grid-template-columns: 72px 1fr 1fr;
  gap: 0 6px;
}
.input-grid--weight :deep(.form-group:first-child) {
  grid-column: 1 / 3;
}
.input-grid--weight :deep(.form-group:last-child) {
  grid-column: 3;
}
.input-grid :deep(.form-group) {
  margin-bottom: 0;
}
.elevator-select-row {
  display: flex;
  align-items: center;
  gap: 8px;
}
.elevator-select-row .elevator-select {
  flex: 1;
  min-width: 0;
}
.elevator-select-row .elevator-select :deep(.form-group) {
  margin-bottom: 0;
}
.elevator-edit-btn {
  flex-shrink: 0;
  width: 44px;
  height: 44px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--color-secondary-bg);
  border: 1px solid var(--color-border);
  border-radius: 8px;
  color: var(--color-primary);
  cursor: pointer;
  transition: background 0.15s;
  -webkit-tap-highlight-color: transparent;
}
.elevator-edit-btn:active {
  background: var(--color-primary-alpha);
}
.elevator-clear-btn {
  flex-shrink: 0;
  width: 36px;
  height: 36px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: none;
  border: none;
  border-radius: 50%;
  color: var(--color-text-secondary);
  cursor: pointer;
  opacity: 0.6;
  transition: opacity 0.15s, background 0.15s;
  -webkit-tap-highlight-color: transparent;
}
.elevator-clear-btn:active {
  opacity: 1;
  background: var(--color-secondary-bg);
}
.culture-row {
  display: flex;
  align-items: center;
  gap: 8px;
}
.culture-row .culture-select {
  flex: 1;
  min-width: 0;
}
.culture-row .culture-select :deep(.form-group) {
  margin-bottom: 0;
}
.culture-edit-btn {
  flex-shrink: 0;
  width: 44px;
  height: 44px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--color-secondary-bg);
  border: 1px solid var(--color-border);
  border-radius: 8px;
  color: var(--color-primary);
  cursor: pointer;
  transition: background 0.15s;
  -webkit-tap-highlight-color: transparent;
}
.culture-edit-btn:active {
  background: var(--color-primary-alpha);
}
.price-editor {
  display: flex;
  align-items: flex-end;
  gap: 8px;
  padding: 8px 0 0;
}
.price-editor > :first-child {
  flex: 1;
  min-width: 0;
}
.price-only-row {
  display: flex;
  align-items: flex-end;
  gap: 8px;
}
.price-only-row > :first-child {
  flex: 1;
  min-width: 0;
}
.price-type-seg-wrap {
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  margin-bottom: 6px;
}
.price-type-seg-label {
  font-size: 13px;
  color: var(--color-text-secondary);
  margin-bottom: 4px;
}
.price-type-seg {
  display: flex;
  border-radius: 8px;
  overflow: hidden;
  border: 1px solid var(--color-border);
  height: 44px;
}
.price-type-btn {
  padding: 0 12px;
  font-size: 13px;
  font-weight: 600;
  border: none;
  background: var(--color-input-bg);
  color: var(--color-text-secondary);
  cursor: pointer;
  transition: all 0.15s;
  line-height: 44px;
  -webkit-tap-highlight-color: transparent;
}
.price-type-btn:active {
  opacity: 0.7;
}
.price-type-btn--active {
  background: var(--color-primary);
  color: white;
}
/* Quality table */
.quality-table {
  margin-bottom: 4px;
}
.quality-table-row {
  display: grid;
  grid-template-columns: 72px 1fr 1fr;
  gap: 6px;
  align-items: center;
  margin-bottom: 4px;
}
.quality-table-row:last-child {
  margin-bottom: 0;
}
.quality-table-label {
  font-size: 13px;
  font-weight: 600;
  color: var(--color-text);
  line-height: 1.2;
}
.quality-table-cell {
  min-width: 0;
}
.quality-table-cell :deep(.form-group) {
  margin-bottom: 0;
}
.quality-base-num {
  display: block;
  text-align: center;
  font-size: 16px;
  font-weight: 600;
  color: var(--color-primary);
  padding: 10px 0;
}
.info-badge-field {
  display: flex;
  flex-direction: column;
  margin-bottom: 12px;
}
.info-badge-label {
  font-size: 13px;
  color: var(--color-text-secondary);
  margin-bottom: 4px;
}
.info-badge-value {
  padding: 10px 12px;
  font-size: 16px;
  background: var(--color-primary-alpha);
  color: var(--color-primary);
  border-radius: 8px;
  font-weight: 600;
}
.rate-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
}
.rate-cell {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 10px 12px;
  min-height: 44px;
  box-sizing: border-box;
  border-radius: 8px;
  border: 1px solid var(--color-border);
  background: var(--color-input-bg);
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}
.rate-cell:focus-within {
  border-color: var(--color-primary);
}
.rate-cell:focus-within .rate-cell-display {
  display: none;
}
.rate-cell--active {
  border-color: var(--color-primary);
  background: var(--color-primary-alpha);
}
.rate-cell-name {
  font-size: 12px;
  color: var(--color-text-secondary);
}
.rate-cell--active .rate-cell-name {
  color: var(--color-primary);
  font-weight: 600;
}
.rate-cell-display {
  font-size: 13px;
  font-weight: 600;
  color: var(--color-text);
  font-variant-numeric: tabular-nums;
}
.rate-cell-unit {
  font-size: 12px;
  font-weight: 400;
  color: var(--color-text-secondary);
}
.rate-cell-input {
  /* Hidden but focusable: stays in DOM so <label> can focus it
     synchronously inside the user gesture (Bug 3 fix). NEVER use
     display:none here — that makes the element non-focusable. */
  width: 0;
  padding: 0;
  border: 0;
  font-size: 14px;
  text-align: right;
  background: var(--color-card-bg);
  color: var(--color-text);
  outline: none;
  box-sizing: border-box;
  -webkit-appearance: none;
  opacity: 0;
  flex: 0 0 0;
}
.rate-cell:focus-within .rate-cell-input {
  width: 70px;
  padding: 2px 6px;
  border: 1px solid var(--color-primary);
  border-radius: 6px;
  opacity: 1;
  flex: 0 0 auto;
}
.elevator-badge {
  background: var(--color-primary-alpha);
  color: var(--color-primary);
  padding: 4px 10px;
  border-radius: 6px;
  font-size: 13px;
  margin-bottom: 6px;
  display: inline-block;
}
.results-section :deep(.section-card) {
  border: 2px solid var(--color-primary);
  box-shadow: 0 2px 12px var(--color-primary-alpha);
}
.results-section :deep(.section-title) {
  color: var(--color-primary);
}
.error-message {
  color: var(--color-error);
  padding: 12px;
  background: var(--color-error-bg);
  border-radius: 8px;
  margin-bottom: 16px;
  font-size: 14px;
}
.toolbar {
  display: flex;
  justify-content: center;
  gap: 10px;
  padding: 4px 0;
}
.toolbar-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  border: none;
  border-radius: 12px;
  background: var(--color-secondary-bg);
  color: var(--color-text-secondary);
  cursor: pointer;
  transition: all 0.15s;
  -webkit-tap-highlight-color: transparent;
  box-sizing: border-box;
}
.toolbar-btn:active {
  transform: scale(0.92);
  opacity: 0.8;
}
/* Save: secondary action — outlined ghost so it doesn't compete
   visually with Receive (the committed financial action). */
.toolbar-btn--save {
  background: transparent;
  color: var(--color-primary);
  border: 2px solid var(--color-primary);
}
/* Receive: primary action — solid filled, slightly larger to draw
   attention. This is the committed action that adds to the ledger. */
.toolbar-btn--receive {
  width: 52px;
  height: 52px;
  background: #2e7d32;
  color: white;
  box-shadow: 0 2px 8px rgba(46, 125, 50, 0.35);
}
.toolbar-btn--danger {
  color: var(--color-error);
}
.subsection-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--color-text-secondary);
  margin-bottom: 4px;
}
.segment-control {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  border: 1px solid var(--color-border);
  border-radius: 10px;
  overflow: hidden;
  margin-bottom: 6px;
}
.segment-btn {
  padding: 7px 4px;
  border: none;
  background: transparent;
  font-size: 13px;
  font-weight: 600;
  color: var(--color-text-secondary);
  cursor: pointer;
  transition: all 0.15s;
  text-align: center;
  white-space: nowrap;
}
.segment-btn + .segment-btn {
  border-left: 1px solid var(--color-border);
}
.segment-btn--active {
  background: var(--color-primary);
  color: white;
}
.service-buttons {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 5px;
  margin-bottom: 6px;
}
.svc-btn {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 1px;
  padding: 4px 2px;
  border: 1.5px solid var(--color-border);
  border-radius: 8px;
  background: transparent;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
  transition: all 0.15s;
}
.svc-btn--active {
  background: var(--color-primary-alpha);
  border-color: var(--color-primary);
}
.svc-btn-name {
  font-size: 12px;
  font-weight: 500;
  color: var(--color-text-secondary);
  white-space: nowrap;
}
.svc-btn--active .svc-btn-name {
  color: var(--color-primary);
  font-weight: 600;
}
.svc-btn-cost {
  font-size: 13px;
  font-weight: 700;
  color: var(--color-text);
  font-variant-numeric: tabular-nums;
}
.svc-btn--active .svc-btn-cost {
  color: var(--color-primary);
}
.breakeven-divider {
  border-top: 2px solid var(--color-border);
  margin: 6px 0;
}
.results-section :deep(.result-row) {
  border-bottom: none;
}
/* Clickable result rows */
.clickable-row {
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}
.clickable-row:deep(.result-row) {
  position: relative;
}
.clickable-row:deep(.result-row::after) {
  content: '›';
  font-size: 18px;
  color: var(--color-text-secondary);
  margin-left: 6px;
}
/* Breakdown styles */
.bd-section {
  margin-bottom: 10px;
}
.bd-section-title {
  font-size: 13px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.5px;
  color: var(--color-text-secondary);
  margin-bottom: 6px;
}
.bd-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  min-height: 36px;
  padding: 4px 0;
  border-bottom: 1px solid var(--color-divider);
  gap: 12px;
}
.bd-row:last-child {
  border-bottom: none;
}
.bd-label {
  font-size: 14px;
  color: var(--color-text-secondary);
}
.bd-value {
  font-size: 14px;
  font-weight: 600;
  color: var(--color-text);
  font-variant-numeric: tabular-nums;
  text-align: right;
  white-space: nowrap;
}
.bd-accent {
  color: var(--color-primary);
}
.bd-highlight {
  background: var(--color-highlight-bg);
  margin: 0 -16px;
  padding: 6px 16px;
  border-radius: 8px;
}
.bd-primary {
  font-size: 16px;
  font-weight: 700;
  color: var(--color-primary);
}
.bd-formula {
  background: var(--color-secondary-bg);
  border-radius: 10px;
  padding: 12px;
  margin-top: 8px;
}
.bd-formula-title {
  font-size: 12px;
  font-weight: 600;
  text-transform: uppercase;
  color: var(--color-text-secondary);
  margin-bottom: 6px;
}
.bd-formula-text {
  display: block;
  font-size: 13px;
  color: var(--color-text);
  line-height: 1.6;
  word-break: break-all;
}
.bd-formula-text sub {
  font-size: 10px;
}
.bd-formula-mini {
  display: block;
  font-size: 12px;
  color: var(--color-text-secondary);
  background: var(--color-secondary-bg);
  border-radius: 6px;
  padding: 6px 10px;
  margin-top: 4px;
  font-family: monospace;
}
.bd-tp-row {
  margin-top: 6px;
  padding-top: 6px;
  border-top: 1px dashed var(--color-border);
}
.bd-tp-label,
.bd-tp-value {
  font-size: 13px;
  color: var(--color-text-secondary);
}
.bd-intermediate {
  margin: -8px 0 16px;
  padding: 8px 12px;
  background: var(--color-primary-alpha);
  border-radius: 8px;
}
.bd-note {
  font-size: 12px;
  color: var(--color-text-secondary);
  font-style: italic;
  margin: -2px 0 8px;
  line-height: 1.4;
}
/* Compare elevator */
.btn-compare {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  width: 100%;
  padding: 10px 16px;
  margin-top: 8px;
  border: 1.5px dashed var(--color-border);
  border-radius: 10px;
  background: transparent;
  color: var(--color-text-secondary);
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}
.btn-compare:active {
  background: var(--color-secondary-bg);
  border-color: var(--color-primary);
  color: var(--color-primary);
}
.compare-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.compare-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 14px 16px;
  border: none;
  border-radius: 10px;
  background: var(--color-secondary-bg);
  color: var(--color-text);
  font-size: 15px;
  font-weight: 600;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}
.compare-item:active {
  background: var(--color-primary-alpha);
}
.compare-item svg {
  color: var(--color-text-secondary);
}
</style>
