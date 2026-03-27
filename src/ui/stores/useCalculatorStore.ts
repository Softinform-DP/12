import { defineStore } from 'pinia';
import { ref, computed, watch } from 'vue';
import { getEngine } from '../../domain/engines';
import { container } from '../../services/Container';
import { eventBus, AppEvents } from '../../services/EventBus';
import { useSettingsStore } from './useSettingsStore';
import {
  ProcessingOrder,
  TonnePercentMethod,
  StorageBasis,
  GrainPriceType,
  ServicePreset,
  SERVICE_PRESET_MAP,
} from '../../domain/interfaces/types';
import type { CalculationInput, CalculationResult, ElevatorProfile, ServiceSelection } from '../../domain/interfaces/types';

export const useCalculatorStore = defineStore('calculator', () => {
  const settingsStore = useSettingsStore();

  // Input fields
  const inputHumidity = ref<number | null>(null);
  const baseHumidity = ref<number | null>(null);
  const inputMixin = ref<number | null>(null);
  const baseMixin = ref<number | null>(null);
  const inputWeight = ref<number | null>(null);
  const storageTime = ref<number>(0);
  const processingOrder = ref<ProcessingOrder>(settingsStore.defaultProcessingOrder as ProcessingOrder);
  const tonnePercentMethod = ref<TonnePercentMethod>(settingsStore.defaultTonnePercentMethod as TonnePercentMethod);
  const storageBasis = ref<StorageBasis>(settingsStore.defaultStorageBasis as StorageBasis);
  const loadingRate = ref<number>(0);
  const dryingRate = ref<number>(0);
  const cleaningRate = ref<number>(0);
  const storageRate = ref<number>(0);
  const unloadingRate = ref<number>(0);
  const additionalCosts = ref<number>(0);
  const logisticsRate = ref<number>(0);
  const grainPriceType = ref<GrainPriceType>(settingsStore.defaultGrainPriceType as GrainPriceType);
  const grainPrice = ref<number>(0);

  // Selected elevator
  const selectedElevatorId = ref<string | null>(null);
  const selectedElevatorName = ref<string>('');
  const selectedCultureName = ref<string>('');
  const autoUpdateElevatorRates = ref(false);

  // Service impact on grain price
  const serviceSelection = ref<ServiceSelection>({
    loading: true, drying: true, cleaning: true, storage: true, unloading: true,
    logistics: true, additionalCosts: true,
  });
  const activePreset = ref<ServicePreset | null>(ServicePreset.FullCycle);

  // Custom service selections per preset (user overrides)
  const customPresets = ref<Partial<Record<ServicePreset, ServiceSelection>>>({});

  // Result
  const result = ref<CalculationResult | null>(null);
  const error = ref<string | null>(null);

  /** Physical weight converted to tonnes (handles kg/tonnes setting) */
  const physicalWeightTonnes = computed(() => {
    const w = inputWeight.value ?? 0;
    return settingsStore.weightUnit === 'kg' ? w / 1000 : w;
  });

  const canCalculate = computed(() => {
    return (
      inputHumidity.value !== null && inputHumidity.value >= 0 && inputHumidity.value <= 100 &&
      baseHumidity.value !== null && baseHumidity.value > 0 && baseHumidity.value < 100 &&
      inputMixin.value !== null && inputMixin.value >= 0 && inputMixin.value <= 100 &&
      baseMixin.value !== null && baseMixin.value >= 0 && baseMixin.value < 100 &&
      inputWeight.value !== null && inputWeight.value > 0
    );
  });

  const selectedServicesCost = computed(() => {
    if (!result.value) return 0;
    const r = result.value;
    const s = serviceSelection.value;
    let sum = 0;
    if (s.loading) sum += r.loadingCost;
    if (s.drying) sum += r.dryingCost;
    if (s.cleaning) sum += r.cleaningCost;
    if (s.storage) sum += r.storageCost;
    if (s.unloading) sum += r.unloadingCost;
    if (s.logistics) sum += r.logisticsCost ?? 0;
    if (s.additionalCosts) sum += additionalCosts.value;
    return Math.round(sum * 100) / 100;
  });

  /** Selected services cost per 1 tonne of credited weight */
  const selectedCostPerCreditedTonne = computed(() => {
    if (!result.value || result.value.creditedWeight <= 0) return 0;
    return Math.round(selectedServicesCost.value / result.value.creditedWeight * 100) / 100;
  });

  /** Net batch revenue: gross revenue minus selected services cost */
  const netBatchRevenue = computed(() => {
    if (!result.value || grainPrice.value <= 0) return 0;
    const r = result.value;
    const w = grainPriceType.value === GrainPriceType.PhysicalWeight
      ? physicalWeightTonnes.value
      : r.creditedWeight;
    return w * grainPrice.value - selectedServicesCost.value;
  });

  /** Adjusted grain price per 1 tonne of physical weight */
  const adjustedPricePhysical = computed(() => {
    const physW = physicalWeightTonnes.value;
    if (physW <= 0 || netBatchRevenue.value === 0) return 0;
    return Math.round(netBatchRevenue.value / physW * 100) / 100;
  });

  /** Adjusted grain price per 1 tonne of credited weight */
  const adjustedPriceCredited = computed(() => {
    if (!result.value || result.value.creditedWeight <= 0 || netBatchRevenue.value === 0) return 0;
    return Math.round(netBatchRevenue.value / result.value.creditedWeight * 100) / 100;
  });

  /** Keep backward-compatible adjustedGrainPrice (price in same unit as input) */
  const adjustedGrainPrice = computed(() => {
    return grainPriceType.value === GrainPriceType.PhysicalWeight
      ? adjustedPricePhysical.value
      : adjustedPriceCredited.value;
  });

  /** Net revenue for the batch: revenue minus selected services cost */
  const netRevenue = computed(() => {
    return Math.round(netBatchRevenue.value * 100) / 100;
  });

  /** Selected services cost as percentage of gross revenue */
  const serviceCostPercent = computed(() => {
    if (!result.value || grainPrice.value <= 0) return 0;
    const r = result.value;
    const w = grainPriceType.value === GrainPriceType.PhysicalWeight
      ? physicalWeightTonnes.value
      : r.creditedWeight;
    const revenue = w * grainPrice.value;
    if (revenue <= 0) return 0;
    return Math.round(selectedServicesCost.value / revenue * 10000) / 100;
  });

  /**
   * Minimum selling price to break even vs selling from field now.
   * Compares currently selected services vs field sale (drying + cleaning only).
   * Only meaningful when selected services include storage.
   */
  const storageBreakevenPrice = computed(() => {
    if (!result.value || grainPrice.value <= 0) return 0;
    if (!serviceSelection.value.storage) return 0; // no storage = no breakeven
    const r = result.value;
    // Field sale costs: drying + cleaning (+ additional)
    const fieldCosts = r.dryingCost + r.cleaningCost + additionalCosts.value;
    // Extra costs = selected services - field costs
    const extraCosts = selectedServicesCost.value - fieldCosts;
    if (extraCosts <= 0) return 0;

    const w = grainPriceType.value === GrainPriceType.PhysicalWeight
      ? physicalWeightTonnes.value
      : r.creditedWeight;
    if (w <= 0) return 0;
    return Math.round((grainPrice.value + extraCosts / w) * 100) / 100;
  });

  /** Price increase per tonne needed to justify storage */
  const storagePriceIncrease = computed(() => {
    if (storageBreakevenPrice.value <= 0 || grainPrice.value <= 0) return 0;
    return Math.round((storageBreakevenPrice.value - grainPrice.value) * 100) / 100;
  });

  function applyServicePreset(preset: ServicePreset) {
    activePreset.value = preset;
    // Use custom selection if user previously modified this preset, otherwise default
    const custom = customPresets.value[preset];
    serviceSelection.value = custom ? { ...custom } : { ...SERVICE_PRESET_MAP[preset] };
  }

  function toggleService(key: keyof ServiceSelection) {
    serviceSelection.value = {
      ...serviceSelection.value,
      [key]: !serviceSelection.value[key],
    };
    // Save custom selection for the active preset
    if (activePreset.value) {
      customPresets.value = {
        ...customPresets.value,
        [activePreset.value]: { ...serviceSelection.value },
      };
    }
  }

  function buildInput(): CalculationInput {
    return {
      inputHumidity: inputHumidity.value ?? 0,
      baseHumidity: baseHumidity.value ?? 0,
      inputMixin: inputMixin.value ?? 0,
      baseMixin: baseMixin.value ?? 0,
      inputWeight: physicalWeightTonnes.value,
      storageTime: storageTime.value,
      processingOrder: processingOrder.value,
      tonnePercentMethod: tonnePercentMethod.value,
      storageBasis: storageBasis.value,
      rates: {
        loadingRate: loadingRate.value,
        dryingRate: dryingRate.value,
        cleaningRate: cleaningRate.value,
        storageRate: storageRate.value,
        unloadingRate: unloadingRate.value,
      },
      additionalCosts: additionalCosts.value,
      logisticsRate: logisticsRate.value,
      grainPriceType: grainPriceType.value,
      grainPrice: grainPrice.value,
      grainInWastePercent: settingsStore.grainInWastePercent,
    };
  }

  function calculate() {
    error.value = null;

    if (!canCalculate.value) {
      result.value = null;
      return;
    }

    try {
      const engine = getEngine(settingsStore.country);
      const input = buildInput();
      result.value = engine.calculate(input);
    } catch (e) {
      error.value = e instanceof Error ? e.message : String(e);
      result.value = null;
    }
  }

  async function saveToHistory(note?: string): Promise<boolean> {
    if (!result.value) return false;

    try {
      const input = buildInput();
      await container.historyRepository.save({
        elevatorId: selectedElevatorId.value,
        elevatorName: selectedElevatorName.value || '-',
        input,
        result: result.value,
        note,
      });
      eventBus.emit(AppEvents.CALCULATION_SAVED, { input, result: result.value });
      return true;
    } catch {
      error.value = 'Failed to save';
      return false;
    }
  }

  let _skipAutoSave = false;

  function loadFromElevator(elevator: ElevatorProfile) {
    _skipAutoSave = true;
    selectedElevatorId.value = elevator.id;
    selectedElevatorName.value = elevator.name;
    autoUpdateElevatorRates.value = elevator.autoUpdateRates ?? false;
    baseHumidity.value = elevator.baseHumidity;
    baseMixin.value = elevator.baseMixin;
    processingOrder.value = elevator.processingOrder;
    tonnePercentMethod.value = elevator.tonnePercentMethod;
    storageBasis.value = elevator.storageBasis;
    loadingRate.value = elevator.rates.loadingRate;
    dryingRate.value = elevator.rates.dryingRate;
    cleaningRate.value = elevator.rates.cleaningRate;
    storageRate.value = elevator.rates.storageRate;
    unloadingRate.value = elevator.rates.unloadingRate;
    logisticsRate.value = elevator.logisticsRate ?? 0;
    additionalCosts.value = elevator.additionalCosts ?? 0;
    _elevatorBaseRates.value = { ...elevator.rates };
    _skipAutoSave = false;
  }

  // Auto-save rates back to elevator when changed in calculator
  let _autoSaveTimer: ReturnType<typeof setTimeout> | null = null;
  watch(
    () => [loadingRate.value, dryingRate.value, cleaningRate.value, storageRate.value, unloadingRate.value, logisticsRate.value, additionalCosts.value],
    () => {
      if (_skipAutoSave || !autoUpdateElevatorRates.value || !selectedElevatorId.value) return;
      if (_autoSaveTimer) clearTimeout(_autoSaveTimer);
      _autoSaveTimer = setTimeout(async () => {
        await container.elevatorRepository.update(selectedElevatorId.value!, {
          rates: {
            loadingRate: loadingRate.value,
            dryingRate: dryingRate.value,
            cleaningRate: cleaningRate.value,
            storageRate: storageRate.value,
            unloadingRate: unloadingRate.value,
          },
          logisticsRate: logisticsRate.value,
          additionalCosts: additionalCosts.value,
        });
      }, 1000);
    },
  );

  // Store base rates from elevator for restoring when culture changes
  const _elevatorBaseRates = ref<ElevatorProfile['rates'] | null>(null);

  function selectCulture(cultureName: string, price: number, cultureBaseHumidity?: number, cultureBaseMixin?: number) {
    selectedCultureName.value = cultureName;
    if (cultureName && price > 0) {
      grainPrice.value = price;
    }
    // Apply base indicators:
    // - If elevator is selected and has non-zero bases → keep elevator bases
    // - If elevator bases are 0 or no elevator → use culture bases as fallback
    if (cultureName) {
      const elevatorHasHumidity = selectedElevatorId.value && baseHumidity.value > 0;
      const elevatorHasMixin = selectedElevatorId.value && baseMixin.value > 0;
      if (!elevatorHasHumidity && cultureBaseHumidity !== undefined && cultureBaseHumidity > 0) {
        baseHumidity.value = cultureBaseHumidity;
      }
      if (!elevatorHasMixin && cultureBaseMixin !== undefined && cultureBaseMixin > 0) {
        baseMixin.value = cultureBaseMixin;
      }
    }
  }

  /** Apply per-culture rate overrides from elevator, or restore base rates */
  function applyCultureRates(cultureRatesOverride?: Partial<ElevatorProfile['rates']>) {
    const base = _elevatorBaseRates.value;
    if (!base) return;
    _skipAutoSave = true;
    loadingRate.value = cultureRatesOverride?.loadingRate ?? base.loadingRate;
    dryingRate.value = cultureRatesOverride?.dryingRate ?? base.dryingRate;
    cleaningRate.value = cultureRatesOverride?.cleaningRate ?? base.cleaningRate;
    storageRate.value = cultureRatesOverride?.storageRate ?? base.storageRate;
    unloadingRate.value = cultureRatesOverride?.unloadingRate ?? base.unloadingRate;
    _skipAutoSave = false;
  }

  // ─── Persistence ─────────────────────────────────────────────
  const STORAGE_KEY = 'calculator_state';

  async function loadPersistedState(): Promise<{ elevatorId?: string; cultureName?: string }> {
    try {
      const raw = await container.storage.get(STORAGE_KEY);
      if (!raw) return {};
      const state = JSON.parse(raw);
      // Restore service selection & custom presets
      if (state.serviceSelection) {
        serviceSelection.value = state.serviceSelection;
        activePreset.value = state.activePreset ?? null;
      }
      if (state.customPresets) {
        customPresets.value = state.customPresets;
      }
      // Restore price & additional costs (always persisted)
      if (state.grainPriceType !== undefined) grainPriceType.value = state.grainPriceType;
      if (state.grainPrice !== undefined) grainPrice.value = state.grainPrice;
      if (state.additionalCosts !== undefined) additionalCosts.value = state.additionalCosts;
      if (state.logisticsRate !== undefined) logisticsRate.value = state.logisticsRate;
      // Backward compat: restore from old manual block if top-level not present
      if (state.manual) {
        const m = state.manual;
        baseHumidity.value = m.baseHumidity ?? null;
        baseMixin.value = m.baseMixin ?? null;
        processingOrder.value = m.processingOrder ?? ProcessingOrder.Independent;
        tonnePercentMethod.value = m.tonnePercentMethod ?? TonnePercentMethod.Duval;
        storageBasis.value = m.storageBasis ?? StorageBasis.CreditedWeight;
        loadingRate.value = m.loadingRate ?? 0;
        dryingRate.value = m.dryingRate ?? 0;
        cleaningRate.value = m.cleaningRate ?? 0;
        storageRate.value = m.storageRate ?? 0;
        unloadingRate.value = m.unloadingRate ?? 0;
        // Backward compat: old format stored these in manual
        if (state.grainPriceType === undefined && m.grainPriceType !== undefined) {
          grainPriceType.value = m.grainPriceType;
        }
        if (state.grainPrice === undefined && m.grainPrice !== undefined) {
          grainPrice.value = m.grainPrice;
        }
        if (state.additionalCosts === undefined && m.additionalCosts !== undefined) {
          additionalCosts.value = m.additionalCosts;
        }
      }
      return {
        elevatorId: state.selectedElevatorId ?? undefined,
        cultureName: state.selectedCultureName ?? undefined,
      };
    } catch { return {}; }
  }

  let _persistTimer: ReturnType<typeof setTimeout> | null = null;
  function schedulePersist() {
    if (_persistTimer) clearTimeout(_persistTimer);
    _persistTimer = setTimeout(async () => {
      const state: Record<string, unknown> = {
        serviceSelection: serviceSelection.value,
        activePreset: activePreset.value,
        customPresets: customPresets.value,
        selectedElevatorId: selectedElevatorId.value,
        selectedCultureName: selectedCultureName.value,
        // Always persist price & additional costs (independent of elevator)
        grainPriceType: grainPriceType.value,
        grainPrice: grainPrice.value,
        additionalCosts: additionalCosts.value,
        logisticsRate: logisticsRate.value,
      };
      // Persist base/rate inputs only when no elevator is selected
      if (!selectedElevatorId.value) {
        state.manual = {
          baseHumidity: baseHumidity.value,
          baseMixin: baseMixin.value,
          processingOrder: processingOrder.value,
          tonnePercentMethod: tonnePercentMethod.value,
          storageBasis: storageBasis.value,
          loadingRate: loadingRate.value,
          dryingRate: dryingRate.value,
          cleaningRate: cleaningRate.value,
          storageRate: storageRate.value,
          unloadingRate: unloadingRate.value,
        };
      }
      await container.storage.set(STORAGE_KEY, JSON.stringify(state));
    }, 500);
  }

  // Watch all persistable state
  watch(
    () => [
      serviceSelection.value, activePreset.value,
      selectedElevatorId.value, selectedCultureName.value,
      baseHumidity.value, baseMixin.value,
      processingOrder.value, tonnePercentMethod.value, storageBasis.value,
      loadingRate.value, dryingRate.value, cleaningRate.value,
      storageRate.value, unloadingRate.value, additionalCosts.value,
      logisticsRate.value,
      grainPriceType.value, grainPrice.value,
    ],
    () => schedulePersist(),
    { deep: true },
  );

  function reset() {
    inputHumidity.value = null;
    baseHumidity.value = null;
    inputMixin.value = null;
    baseMixin.value = null;
    inputWeight.value = null;
    storageTime.value = 0;
    processingOrder.value = settingsStore.defaultProcessingOrder as ProcessingOrder;
    tonnePercentMethod.value = settingsStore.defaultTonnePercentMethod as TonnePercentMethod;
    storageBasis.value = settingsStore.defaultStorageBasis as StorageBasis;
    loadingRate.value = 0;
    dryingRate.value = 0;
    cleaningRate.value = 0;
    storageRate.value = 0;
    unloadingRate.value = 0;
    additionalCosts.value = 0;
    logisticsRate.value = 0;
    grainPriceType.value = settingsStore.defaultGrainPriceType as GrainPriceType;
    grainPrice.value = 0;
    selectedElevatorId.value = null;
    selectedElevatorName.value = '';
    selectedCultureName.value = '';
    autoUpdateElevatorRates.value = false;
    _elevatorBaseRates.value = null;
    serviceSelection.value = { loading: true, drying: true, cleaning: true, storage: true, unloading: true, logistics: true, additionalCosts: true };
    activePreset.value = ServicePreset.FullCycle;
    customPresets.value = {};
    result.value = null;
    error.value = null;
    container.storage.remove(STORAGE_KEY);
  }

  return {
    // Inputs
    inputHumidity, baseHumidity, inputMixin, baseMixin,
    inputWeight, storageTime,
    processingOrder, tonnePercentMethod, storageBasis,
    loadingRate, dryingRate, cleaningRate, storageRate, unloadingRate,
    additionalCosts, logisticsRate, grainPriceType, grainPrice,
    selectedElevatorId, selectedElevatorName, selectedCultureName, autoUpdateElevatorRates,
    // Service selection
    serviceSelection, activePreset,
    selectedServicesCost, selectedCostPerCreditedTonne,
    adjustedGrainPrice, adjustedPricePhysical, adjustedPriceCredited,
    netRevenue, serviceCostPercent,
    storageBreakevenPrice, storagePriceIncrease,
    // Computed
    canCalculate,
    // Result
    result, error,
    // Actions
    buildInput, calculate, saveToHistory, loadFromElevator, selectCulture, applyCultureRates, reset,
    applyServicePreset, toggleService, loadPersistedState,
  };
});
