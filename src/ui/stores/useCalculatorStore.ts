import { defineStore } from 'pinia';
import { ref, computed, watch, nextTick } from 'vue';
import { getEngine } from '../../domain/engines';
import { container } from '../../services/Container';
import { eventBus, AppEvents } from '../../services/EventBus';
import { useSettingsStore } from './useSettingsStore';
import { useElevatorStore } from './useElevatorStore';
import { useCultureStore } from './useCultureStore';
import {
  ProcessingOrder,
  TonnePercentMethod,
  StorageBasis,
  GrainPriceType,
  ServicePreset,
  SERVICE_PRESET_MAP,
} from '../../domain/interfaces/types';
import type { CalculationInput, CalculationResult, CalculationRecord, ElevatorProfile, ServiceSelection } from '../../domain/interfaces/types';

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
  // Per-calculation grain-in-waste %. Initialized from settings default but can
  // be overridden when restoring a record (so historical calc uses historical
  // value, not current global setting). Bug #87-B.
  const grainInWastePercent = ref<number>(settingsStore.grainInWastePercent);

  // Banner state: which record (if any) is currently loaded from history.
  // Cleared on reset() or any user-driven input change. Bug #87-D.
  const loadedFromRecordId = ref<string | null>(null);
  const loadedFromRecordAt = ref<string | null>(null); // ISO timestamp of loaded record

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

  // ─── Price analytics ─────────────────────────────────────────

  /** Gross revenue: weight × price (before service costs) */
  const grossRevenue = computed(() => {
    if (!result.value || grainPrice.value <= 0) return 0;
    const w = grainPriceType.value === GrainPriceType.PhysicalWeight
      ? physicalWeightTonnes.value
      : result.value.creditedWeight;
    return Math.round(w * grainPrice.value * 100) / 100;
  });

  /** Net revenue: gross revenue minus selected services cost */
  const netRevenue = computed(() => {
    if (grossRevenue.value <= 0) return 0;
    return Math.round((grossRevenue.value - selectedServicesCost.value) * 100) / 100;
  });

  /** Selected services cost as percentage of gross revenue */
  const serviceCostPercent = computed(() => {
    if (grossRevenue.value <= 0) return 0;
    return Math.round(selectedServicesCost.value / grossRevenue.value * 10000) / 100;
  });

  /**
   * Price per credited tonne (with services).
   * Physical → (physWeight × price + services) / creditedWeight
   * Credited → entered price (constant)
   */
  const priceCredited = computed(() => {
    if (!result.value || grainPrice.value <= 0) return 0;
    const credW = result.value.creditedWeight;
    if (credW <= 0) return 0;
    if (grainPriceType.value === GrainPriceType.CreditedWeight) {
      return grainPrice.value;
    }
    return Math.round((physicalWeightTonnes.value * grainPrice.value + selectedServicesCost.value) / credW * 100) / 100;
  });

  /**
   * Price per physical tonne (with services).
   * Credited → (creditedWeight × price − services) / physWeight
   * Physical → entered price (constant)
   */
  const pricePhysical = computed(() => {
    if (!result.value || grainPrice.value <= 0) return 0;
    const physW = physicalWeightTonnes.value;
    if (physW <= 0) return 0;
    if (grainPriceType.value === GrainPriceType.PhysicalWeight) {
      return grainPrice.value;
    }
    return Math.round((result.value.creditedWeight * grainPrice.value - selectedServicesCost.value) / physW * 100) / 100;
  });

  /**
   * Minimum sale price per credited tonne to justify storage.
   * Always in credited weight — because after storage you sell by credited weight.
   */
  const storageBreakevenPrice = computed(() => {
    if (!result.value || grainPrice.value <= 0) return 0;
    if (!serviceSelection.value.storage) return 0;
    const r = result.value;
    const credW = r.creditedWeight;
    if (credW <= 0) return 0;

    // Field sale: revenue minus field costs (drying + cleaning + additional)
    const fieldCosts = r.dryingCost + r.cleaningCost + additionalCosts.value;
    // Storage extra costs = all selected services - field costs
    const extraCosts = selectedServicesCost.value - fieldCosts;
    if (extraCosts <= 0) return 0;

    // Current credited price (calculated or entered)
    const currentCredited = priceCredited.value;
    if (currentCredited <= 0) return 0;

    return Math.round((currentCredited + extraCosts / credW) * 100) / 100;
  });

  /** Price increase per credited tonne needed to justify storage */
  const storagePriceIncrease = computed(() => {
    if (storageBreakevenPrice.value <= 0 || priceCredited.value <= 0) return 0;
    return Math.round((storageBreakevenPrice.value - priceCredited.value) * 100) / 100;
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
      grainInWastePercent: grainInWastePercent.value,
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
        cultureName: selectedCultureName.value || undefined,
        input,
        result: result.value,
        note,
        // Persist UI state so loadRecord can fully restore presentation
        // (which services were toggled, which preset was active). Bug #87-A.
        uiState: {
          serviceSelection: { ...serviceSelection.value },
          activePreset: activePreset.value,
          customPresets: { ...customPresets.value },
        },
      });
      eventBus.emit(AppEvents.CALCULATION_SAVED, { input, result: result.value });
      return true;
    } catch {
      error.value = 'Failed to save';
      return false;
    }
  }

  /** Internal flag to suppress banner-clearing watcher during programmatic restore. */
  let _internalRestore = false;

  /**
   * Restore full calculator state from a saved history record.
   *
   * Wraps the entire assignment block in `_skipAutoSave = true` to avoid
   * silently overwriting current elevator rates with archived ones via
   * the rate-watcher (Bug #87-C — was CRITICAL data-loss before fix).
   *
   * Restores: all 19 input fields, selectedCultureName, grainInWastePercent,
   * serviceSelection, activePreset, customPresets (Bugs #87-A, #87-B).
   * Forces autoUpdateElevatorRates=false (Bug #87-F: stale/archived elevator safety).
   * Sets loadedFromRecordId so UI can show "historical view" banner (Bug #87-D).
   *
   * Banner clears automatically when user modifies any input (watch below).
   */
  function restoreFromRecord(record: CalculationRecord): void {
    // Cancel any pending auto-save timer from a recent rate edit. Without
    // this, a setTimeout scheduled BEFORE restoreFromRecord (e.g. user typed
    // a rate <1s ago) would fire AFTER restore completes, reading the now-
    // archived rate values from refs and writing them to the elevator
    // profile — a regression of Bug #87-C through a 1-second timing window.
    if (_autoSaveTimer) {
      clearTimeout(_autoSaveTimer);
      _autoSaveTimer = null;
    }
    _skipAutoSave = true;
    _internalRestore = true;

    const inWeightUnit = settingsStore.weightUnit === 'kg'
      ? record.input.inputWeight * 1000
      : record.input.inputWeight;

    inputHumidity.value = record.input.inputHumidity;
    baseHumidity.value = record.input.baseHumidity;
    inputMixin.value = record.input.inputMixin;
    baseMixin.value = record.input.baseMixin;
    inputWeight.value = inWeightUnit;
    storageTime.value = record.input.storageTime;
    processingOrder.value = record.input.processingOrder;
    tonnePercentMethod.value = record.input.tonnePercentMethod;
    storageBasis.value = record.input.storageBasis;
    loadingRate.value = record.input.rates.loadingRate;
    dryingRate.value = record.input.rates.dryingRate;
    cleaningRate.value = record.input.rates.cleaningRate;
    storageRate.value = record.input.rates.storageRate;
    unloadingRate.value = record.input.rates.unloadingRate;
    additionalCosts.value = record.input.additionalCosts;
    logisticsRate.value = record.input.logisticsRate ?? 0;
    grainPriceType.value = record.input.grainPriceType;
    grainPrice.value = record.input.grainPrice;
    // v72.6 fix — old records (saved before grainInWastePercent feature) lack this field.
    // Falling back to CURRENT settings.grainInWastePercent caused recomputed result to
    // differ from the stored result.totalCost shown in History list. Use 0 instead,
    // which matches the pre-feature calculation behaviour.
    grainInWastePercent.value = record.input.grainInWastePercent ?? 0;
    selectedCultureName.value = record.cultureName ?? '';
    if (record.uiState) {
      serviceSelection.value = { ...record.uiState.serviceSelection };
      activePreset.value = record.uiState.activePreset;
      customPresets.value = { ...record.uiState.customPresets };
    } else {
      serviceSelection.value = { loading: true, drying: true, cleaning: true, storage: true, unloading: true, logistics: true, additionalCosts: true };
      activePreset.value = ServicePreset.FullCycle;
      customPresets.value = {};
    }
    selectedElevatorId.value = record.elevatorId;
    selectedElevatorName.value = record.elevatorName;

    // Bug #87-F: restore autoUpdateElevatorRates from CURRENT elevator profile
    // if it still exists (so user keeps their per-elevator preference).
    // Force false ONLY when elevator was deleted/archived — protects against
    // auto-save attempting to update a non-existent profile.
    const elevatorStore = useElevatorStore();
    const currentElevator = record.elevatorId
      ? elevatorStore.elevators.find(e => e.id === record.elevatorId && !e.archived)
      : null;
    autoUpdateElevatorRates.value = currentElevator ? (currentElevator.autoUpdateRates ?? false) : false;

    loadedFromRecordId.value = record.id;
    loadedFromRecordAt.value = record.createdAt;

    calculate();

    // Release flags on next tick — by that time the rate-watcher microtask
    // has fired for the programmatic assignments and read _skipAutoSave === true.
    // Releasing sync would race the watcher → archived rates would silently
    // overwrite current elevator profile (Bug #87-C original symptom).
    nextTick(() => {
      _skipAutoSave = false;
      _internalRestore = false;
    });
  }

  /** Manually clear "loaded from history" banner without switching baseline.
   *  Used by × button on the banner — for "I just want to view, don't switch". */
  function clearLoadedFromRecord(): void {
    if (loadedFromRecordId.value !== null) {
      loadedFromRecordId.value = null;
      loadedFromRecordAt.value = null;
    }
  }

  /**
   * Bug #87-E: when user touches ANY field while viewing a historical record,
   * switch all tariffs/base/price to the CURRENT elevator+culture state and
   * recalculate. The user's just-typed input is preserved (loadFromElevator +
   * selectCulture only override tariffs/base/price, not input fields).
   *
   * If the source elevator was deleted/archived — there's no "actual" to
   * switch to, so we just clear the banner and leave archived rates in place.
   */
  function switchToActualBaseline(): void {
    if (loadedFromRecordId.value === null) return;
    const elevatorStore = useElevatorStore();
    const cultureStore = useCultureStore();
    const elev = selectedElevatorId.value
      ? elevatorStore.elevators.find(e => e.id === selectedElevatorId.value && !e.archived)
      : null;

    if (!elev) {
      // No actual baseline available — keep archived data, just remove banner
      clearLoadedFromRecord();
      return;
    }

    _internalRestore = true; // suppress this watch from re-firing recursively
    _skipAutoSave = true;    // prevent rate-watcher from writing back during swap

    // loadFromElevator overrides: rates(5), logisticsRate, additionalCosts,
    // baseHumidity, baseMixin, processingOrder, tonnePercentMethod, storageBasis,
    // autoUpdateElevatorRates, selectedElevatorId, selectedElevatorName.
    // Does NOT touch input fields (humidity/mixin/weight/storageTime/grainPrice/etc).
    loadFromElevator(elev);

    // If a culture was selected, refresh price + per-culture base overrides
    if (selectedCultureName.value) {
      const culture = cultureStore.cultures.find(c => c.name === selectedCultureName.value);
      if (culture) {
        const baseOverride = elev.cultureBaseIndicators?.[culture.id];
        const baseH = baseOverride?.baseHumidity ?? elev.baseHumidity;
        const baseM = baseOverride?.baseMixin ?? elev.baseMixin;
        const actualPrice = elev.culturePrices?.[culture.id] ?? cultureStore.getCurrentPrice(culture);
        selectCulture(selectedCultureName.value, actualPrice, baseH, baseM);
      }
    }

    loadedFromRecordId.value = null;
    loadedFromRecordAt.value = null;

    nextTick(() => {
      _skipAutoSave = false;
      _internalRestore = false;
    });
    calculate();
  }

  // Watch user-driven changes to ANY input/UI field while in historical view.
  // First touch swaps tariffs/base/price to actual current elevator state (Bug #87-E).
  // Suppressed during restoreFromRecord/switchToActualBaseline by _internalRestore.
  watch(
    () => [
      inputHumidity.value, baseHumidity.value, inputMixin.value, baseMixin.value,
      inputWeight.value, storageTime.value,
      processingOrder.value, tonnePercentMethod.value, storageBasis.value,
      loadingRate.value, dryingRate.value, cleaningRate.value, storageRate.value, unloadingRate.value,
      additionalCosts.value, logisticsRate.value,
      grainPriceType.value, grainPrice.value,
      selectedCultureName.value, selectedElevatorId.value,
      grainInWastePercent.value, activePreset.value,
    ],
    () => {
      if (_internalRestore) return;
      if (loadedFromRecordId.value !== null) switchToActualBaseline();
    },
  );
  watch(
    () => serviceSelection.value,
    () => {
      if (_internalRestore) return;
      if (loadedFromRecordId.value !== null) switchToActualBaseline();
    },
    { deep: true },
  );

  // Bug #87-B sync: when user changes grainInWastePercent in Settings,
  // propagate it to the active calculator state — but ONLY when not viewing
  // a historical record (the record's own grainInWastePercent must stay).
  watch(
    () => settingsStore.grainInWastePercent,
    (next) => {
      if (loadedFromRecordId.value === null && !_internalRestore) {
        grainInWastePercent.value = next;
      }
    },
  );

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
    // Apply culture base indicators (overrides elevator defaults when culture is selected)
    if (cultureName) {
      if (cultureBaseHumidity !== undefined && cultureBaseHumidity > 0) {
        baseHumidity.value = cultureBaseHumidity;
      }
      if (cultureBaseMixin !== undefined && cultureBaseMixin > 0) {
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
    grainInWastePercent.value = settingsStore.grainInWastePercent;
    loadedFromRecordId.value = null;
    loadedFromRecordAt.value = null;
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
    grossRevenue, priceCredited, pricePhysical,
    netRevenue, serviceCostPercent,
    storageBreakevenPrice, storagePriceIncrease,
    // Bug #87-B: per-calculation grain-in-waste %
    grainInWastePercent,
    // Bug #87-D: historical-view banner state
    loadedFromRecordId, loadedFromRecordAt,
    // Computed
    canCalculate,
    // Result
    result, error,
    // Actions
    buildInput, calculate, saveToHistory, restoreFromRecord, clearLoadedFromRecord,
    switchToActualBaseline,
    loadFromElevator, selectCulture, applyCultureRates, reset,
    applyServicePreset, toggleService, loadPersistedState,
  };
});
