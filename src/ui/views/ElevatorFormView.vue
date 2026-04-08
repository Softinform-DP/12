<script setup lang="ts">
import { ref, reactive, onMounted, computed, nextTick, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter, onBeforeRouteLeave } from 'vue-router';
import { useElevatorStore } from '../stores/useElevatorStore';
import { useSettingsStore } from '../stores/useSettingsStore';
import { useCultureStore } from '../stores/useCultureStore';
import { useToast } from '../composables/useToast';
import { ProcessingOrder, TonnePercentMethod, StorageBasis } from '../../domain/interfaces/types';
import type { ElevatorRates, ElevatorRatesSnapshot, CulturePriceEntry } from '../../domain/interfaces/types';
import { useNumberFormat } from '../composables/useNumberFormat';
import AppInput from '../components/AppInput.vue';
import AppSelect from '../components/AppSelect.vue';
import SectionCard from '../components/SectionCard.vue';
import PriceSparkline from '../components/PriceSparkline.vue';

const { t } = useI18n();
const nf = useNumberFormat();
const route = useRoute();
const router = useRouter();
const store = useElevatorStore();
const settings = useSettingsStore();
const cultureStore = useCultureStore();
const toast = useToast();

const editId = computed(() => route.params.id as string | undefined);
const isEditing = computed(() => !!editId.value);
const loading = ref(false);
const saving = ref(false);
const error = ref<string | null>(null);
const ratesHistory = ref<ElevatorRatesSnapshot[]>([]);
const culturePrices = reactive<Record<string, number | null>>({});
const culturePriceHistory = reactive<Record<string, CulturePriceEntry[]>>({});
const cultureBaseIndicators = reactive<Record<string, { baseHumidity: number | null; baseMixin: number | null }>>({});
const cultureRates = reactive<Record<string, Record<string, number | null>>>({});
const excludedCultureIds = ref<Set<string>>(new Set());
const showExcluded = ref(false);
const expandedPriceHistory = ref<string | null>(null);
const showRatesHistory = ref(false);

const linkedCultures = computed(() =>
  cultureStore.cultures.filter(c => !excludedCultureIds.value.has(c.id))
);
const excludedCultures = computed(() =>
  cultureStore.cultures.filter(c => excludedCultureIds.value.has(c.id))
);

function unlinkCulture(id: string) {
  excludedCultureIds.value = new Set([...excludedCultureIds.value, id]);
  if (form.defaultCultureId === id) form.defaultCultureId = '';
}
function relinkCulture(id: string) {
  const next = new Set(excludedCultureIds.value);
  next.delete(id);
  excludedCultureIds.value = next;
}
const editPriceId = ref<string | null>(null);
const editPriceValue = ref<number | null>(null);
// Snapshot of culture prices at load time for rollback on cancel
let _originalCulturePrices: Record<string, number> = {};
const editBaseId = ref<string | null>(null);
const editBaseH = ref<number | null>(null);
const editBaseM = ref<number | null>(null);

function startEditBase(culture: { id: string; baseHumidity: number; baseMixin: number }) {
  editBaseId.value = culture.id;
  editBaseH.value = cultureBaseIndicators[culture.id]?.baseHumidity ?? culture.baseHumidity ?? null;
  editBaseM.value = cultureBaseIndicators[culture.id]?.baseMixin ?? culture.baseMixin ?? null;
}

function saveBase(cultureId: string) {
  cultureBaseIndicators[cultureId] = {
    baseHumidity: editBaseH.value,
    baseMixin: editBaseM.value,
  };
  editBaseId.value = null;
}

function getBaseH(culture: { id: string; baseHumidity: number }) {
  return cultureBaseIndicators[culture.id]?.baseHumidity ?? culture.baseHumidity ?? 0;
}
function getBaseM(culture: { id: string; baseMixin: number }) {
  return cultureBaseIndicators[culture.id]?.baseMixin ?? culture.baseMixin ?? 0;
}

function startEditCulturePrice(culture: { id: string }) {
  editPriceId.value = culture.id;
  editPriceValue.value = culturePrices[culture.id] ?? null;
  nextTick(() => {
    const el = document.getElementById('elev-price-' + culture.id);
    if (el) { (el as HTMLInputElement).focus(); (el as HTMLInputElement).select(); }
  });
}

async function submitEditCulturePrice(cultureId: string) {
  if (editPriceValue.value !== null && editPriceValue.value > 0) {
    culturePrices[cultureId] = editPriceValue.value;
  } else {
    culturePrices[cultureId] = null;
  }
  editPriceId.value = null;
  // Auto-save to DB when editing existing elevator
  if (isEditing.value) {
    const cp: Record<string, number> = {};
    for (const [cId, price] of Object.entries(culturePrices)) {
      if (price !== null && price > 0) cp[cId] = price;
    }
    await store.update(editId.value!, { culturePrices: cp });
  }
}

const form = reactive({
  name: '',
  baseHumidity: null as number | null,
  baseMixin: null as number | null,
  processingOrder: ProcessingOrder.Independent as string,
  tonnePercentMethod: TonnePercentMethod.Deviation as string,
  storageBasis: StorageBasis.CreditedWeight as string,
  loadingRate: null as number | null,
  dryingRate: null as number | null,
  cleaningRate: null as number | null,
  storageRate: null as number | null,
  unloadingRate: null as number | null,
  logisticsRate: null as number | null,
  additionalCosts: null as number | null,
  autoUpdateRates: false,
  autoUpdatePrices: false,
  singleTariff: true,
  defaultCultureId: '' as string,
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

const isKZ = computed(() => settings.country === 'KZ');

const pageTitle = computed(() =>
  isEditing.value ? t('elevators.edit') : t('elevators.add')
);

const isFormValid = computed(() =>
  form.name.trim().length > 0
);

onMounted(async () => {
  await cultureStore.load();

  if (isEditing.value) {
    loading.value = true;
    try {
      await store.load();
      const existing = store.elevators.find(e => e.id === editId.value);
      if (!existing) {
        error.value = t('common.error');
        return;
      }
      form.name = existing.name;
      form.baseHumidity = existing.baseHumidity;
      form.baseMixin = existing.baseMixin;
      form.processingOrder = existing.processingOrder;
      form.tonnePercentMethod = existing.tonnePercentMethod;
      form.storageBasis = existing.storageBasis;
      form.loadingRate = existing.rates.loadingRate;
      form.dryingRate = existing.rates.dryingRate;
      form.cleaningRate = existing.rates.cleaningRate;
      form.storageRate = existing.rates.storageRate;
      form.unloadingRate = existing.rates.unloadingRate;
      form.logisticsRate = existing.logisticsRate ?? null;
      form.additionalCosts = existing.additionalCosts ?? null;
      form.autoUpdateRates = existing.autoUpdateRates ?? false;
      form.autoUpdatePrices = existing.autoUpdatePrices ?? false;
      form.singleTariff = existing.singleTariff !== false;
      form.defaultCultureId = existing.defaultCultureId ?? '';
      ratesHistory.value = existing.ratesHistory ?? [];
      // Load saved culture prices for this elevator
      if (existing.culturePrices) {
        for (const [cId, price] of Object.entries(existing.culturePrices)) {
          culturePrices[cId] = price;
        }
        _originalCulturePrices = { ...existing.culturePrices };
      }
      // Load per-culture base indicators
      if (existing.cultureBaseIndicators) {
        for (const [cId, bi] of Object.entries(existing.cultureBaseIndicators)) {
          cultureBaseIndicators[cId] = { baseHumidity: bi.baseHumidity, baseMixin: bi.baseMixin };
        }
      }
      // Load culture price history
      if (existing.culturePriceHistory) {
        for (const [cId, entries] of Object.entries(existing.culturePriceHistory)) {
          culturePriceHistory[cId] = entries;
        }
      }
      // Load saved culture rate overrides
      if (existing.cultureRates) {
        for (const [cId, rates] of Object.entries(existing.cultureRates)) {
          cultureRates[cId] = {
            loadingRate: rates.loadingRate ?? null,
            dryingRate: rates.dryingRate ?? null,
            cleaningRate: rates.cleaningRate ?? null,
            storageRate: rates.storageRate ?? null,
            unloadingRate: rates.unloadingRate ?? null,
          };
        }
      }
      // Load excluded cultures
      if (existing.excludedCultureIds?.length) {
        excludedCultureIds.value = new Set(existing.excludedCultureIds);
      }
    } finally {
      loading.value = false;
    }
  }
});

const _submitted = ref(false);

function buildPayload() {
  // Build culturePrices — only include cultures that have a price set
  const cp: Record<string, number> = {};
  for (const [cId, price] of Object.entries(culturePrices)) {
    if (price !== null && price > 0) cp[cId] = price;
  }

  // Build cultureRates — only include cultures that have at least one rate override
  const cr: Record<string, Partial<ElevatorRates>> = {};
  if (!form.singleTariff) {
    for (const [cId, rates] of Object.entries(cultureRates)) {
      const partial: Partial<ElevatorRates> = {};
      if (rates.loadingRate !== null && rates.loadingRate !== undefined) partial.loadingRate = rates.loadingRate;
      if (rates.dryingRate !== null && rates.dryingRate !== undefined) partial.dryingRate = rates.dryingRate;
      if (rates.cleaningRate !== null && rates.cleaningRate !== undefined) partial.cleaningRate = rates.cleaningRate;
      if (rates.storageRate !== null && rates.storageRate !== undefined) partial.storageRate = rates.storageRate;
      if (rates.unloadingRate !== null && rates.unloadingRate !== undefined) partial.unloadingRate = rates.unloadingRate;
      if (Object.keys(partial).length > 0) cr[cId] = partial;
    }
  }

  return {
    name: form.name.trim(),
    country: settings.country,
    baseHumidity: form.baseHumidity ?? 0,
    baseMixin: form.baseMixin ?? 0,
    processingOrder: form.processingOrder as ProcessingOrder,
    tonnePercentMethod: form.tonnePercentMethod as TonnePercentMethod,
    storageBasis: settings.country === 'KZ' ? StorageBasis.PhysicalWeight : form.storageBasis as StorageBasis,
    rates: {
      loadingRate: form.loadingRate ?? 0,
      dryingRate: form.dryingRate ?? 0,
      cleaningRate: form.cleaningRate ?? 0,
      storageRate: form.storageRate ?? 0,
      unloadingRate: form.unloadingRate ?? 0,
    },
    logisticsRate: form.logisticsRate ?? 0,
    additionalCosts: form.additionalCosts ?? 0,
    culturePrices: cp,
    cultureBaseIndicators: (() => {
      const cbi: Record<string, { baseHumidity: number; baseMixin: number }> = {};
      for (const [cId, bi] of Object.entries(cultureBaseIndicators)) {
        if (bi.baseHumidity !== null || bi.baseMixin !== null) {
          cbi[cId] = { baseHumidity: bi.baseHumidity ?? 0, baseMixin: bi.baseMixin ?? 0 };
        }
      }
      return Object.keys(cbi).length > 0 ? cbi : undefined;
    })(),
    cultureRates: Object.keys(cr).length > 0 ? cr : undefined,
    singleTariff: form.singleTariff,
    defaultCultureId: form.defaultCultureId || undefined,
    excludedCultureIds: excludedCultureIds.value.size > 0 ? [...excludedCultureIds.value] : undefined,
    autoUpdateRates: form.autoUpdateRates,
    autoUpdatePrices: form.autoUpdatePrices,
  };
}

async function submit() {
  if (!isFormValid.value) return;

  saving.value = true;
  error.value = null;

  const payload = buildPayload();

  try {
    if (isEditing.value) {
      await store.update(editId.value!, payload);
    } else {
      await store.save(payload);
    }
    _submitted.value = true;
    toast.show(t('common.saved'), 'success');
    router.push('/elevators');
  } catch (e) {
    error.value = e instanceof Error ? e.message : t('common.error');
  } finally {
    saving.value = false;
  }
}

function ensureCultureRates(cultureId: string): Record<string, number | null> {
  if (!cultureRates[cultureId]) {
    cultureRates[cultureId] = {
      loadingRate: null, dryingRate: null, cleaningRate: null,
      storageRate: null, unloadingRate: null,
    };
  }
  return cultureRates[cultureId];
}

function applyHistoricRates(snapshot: ElevatorRatesSnapshot) {
  form.loadingRate = snapshot.rates.loadingRate;
  form.dryingRate = snapshot.rates.dryingRate;
  form.cleaningRate = snapshot.rates.cleaningRate;
  form.storageRate = snapshot.rates.storageRate;
  form.unloadingRate = snapshot.rates.unloadingRate;
  form.logisticsRate = snapshot.logisticsRate ?? null;
  form.additionalCosts = snapshot.additionalCosts ?? null;
  // Restore per-culture rates
  for (const key of Object.keys(cultureRates)) {
    delete cultureRates[key];
  }
  if (snapshot.cultureRates) {
    for (const [cId, rates] of Object.entries(snapshot.cultureRates)) {
      cultureRates[cId] = {
        loadingRate: rates.loadingRate ?? null,
        dryingRate: rates.dryingRate ?? null,
        cleaningRate: rates.cleaningRate ?? null,
        storageRate: rates.storageRate ?? null,
        unloadingRate: rates.unloadingRate ?? null,
      };
    }
  }
}

function formatDate(iso: string): string {
  const date = new Date(iso);
  if (isNaN(date.getTime())) return '-';
  return date.toLocaleDateString();
}

// Rate cells for inline editing
const editingName = ref(false);
const nameInputRef = ref<HTMLInputElement | null>(null);

watch(editingName, (val) => {
  if (val) nextTick(() => nameInputRef.value?.focus());
});

const editingRate = ref<string | null>(null);
const mainRateCells = computed(() => [
  { key: 'loadingRate', label: t('calc.loadingRate'), unit: nf.currencySymbol.value + t('calc.unitPerTonne'), model: () => form.loadingRate, set: (v: string) => { form.loadingRate = parseFloat(v.replace(',', '.')) || null; } },
  { key: 'dryingRate', label: t('calc.dryingRate'), unit: nf.currencySymbol.value + t('calc.unitPerTonnePercent'), model: () => form.dryingRate, set: (v: string) => { form.dryingRate = parseFloat(v.replace(',', '.')) || null; } },
  { key: 'cleaningRate', label: t('calc.cleaningRate'), unit: nf.currencySymbol.value + t('calc.unitPerTonnePercent'), model: () => form.cleaningRate, set: (v: string) => { form.cleaningRate = parseFloat(v.replace(',', '.')) || null; } },
  { key: 'storageRate', label: t('calc.storageRate'), unit: nf.currencySymbol.value + t('calc.unitPerTonneDay'), model: () => form.storageRate, set: (v: string) => { form.storageRate = parseFloat(v.replace(',', '.')) || null; } },
  { key: 'unloadingRate', label: t('calc.unloadingRate'), unit: nf.currencySymbol.value + t('calc.unitPerTonne'), model: () => form.unloadingRate, set: (v: string) => { form.unloadingRate = parseFloat(v.replace(',', '.')) || null; } },
  { key: 'logisticsRate', label: t('calc.logisticsRate'), unit: nf.currencySymbol.value + t('calc.unitPerTonne'), model: () => form.logisticsRate, set: (v: string) => { form.logisticsRate = parseFloat(v.replace(',', '.')) || null; } },
  { key: 'additionalCosts', label: t('calc.additionalCosts'), unit: nf.currencySymbol.value, model: () => form.additionalCosts, set: (v: string) => { form.additionalCosts = parseFloat(v.replace(',', '.')) || null; } },
]);

function toggleRateEdit(key: string) {
  if (editingRate.value === key) {
    editingRate.value = null;
    return;
  }
  editingRate.value = key;
  nextTick(() => {
    nextTick(() => {
      const el = document.querySelector(`.rate-cell-input[data-key="${key}"]`) as HTMLInputElement | null;
      if (el) { el.focus(); el.select(); }
    });
  });
}

async function cancel() {
  // Rollback culture prices to original state if editing
  if (isEditing.value) {
    const currentPrices: Record<string, number> = {};
    for (const [cId, price] of Object.entries(culturePrices)) {
      if (price !== null && price > 0) currentPrices[cId] = price;
    }
    if (JSON.stringify(currentPrices) !== JSON.stringify(_originalCulturePrices)) {
      await store.update(editId.value!, { culturePrices: Object.keys(_originalCulturePrices).length > 0 ? _originalCulturePrices : undefined });
    }
  }
  router.push('/elevators');
}

// Auto-save when navigating away from edit page (e.g. back button)
onBeforeRouteLeave(async (_to, _from, next) => {
  if (isEditing.value && isFormValid.value && !saving.value && !_submitted.value) {
    _submitted.value = true;
    saving.value = true;
    try {
      const payload = buildPayload();
      await store.update(editId.value!, payload);
    } catch { /* ignore — best-effort save */ }
    saving.value = false;
  }
  next();
});
</script>

<template>
  <div class="elevator-form-view">
    <div class="form-header">
      <h2>{{ pageTitle }}</h2>
    </div>

    <div v-if="loading" class="loading-state">
      {{ t('common.loading') }}
    </div>

    <template v-else>
      <!-- Elevator name — inline edit -->
      <div class="elevator-name-row" v-if="isEditing && !editingName && form.name.trim()" @click="editingName = true">
        <h3 class="elevator-name-display">{{ form.name }}</h3>
        <svg class="elevator-name-edit-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/>
        </svg>
      </div>
      <div v-if="!isEditing || editingName || !form.name.trim()" class="elevator-name-input-row">
        <input
          ref="nameInputRef"
          v-model="form.name"
          type="text"
          class="form-input"
          :placeholder="t('elevators.name')"
          required
          @keydown.enter="isEditing && form.name.trim() && (editingName = false)"
          @blur="isEditing && form.name.trim() && (editingName = false)"
        />
      </div>

      <!-- Culture prices at this elevator -->
      <SectionCard
        v-if="cultureStore.cultures.length > 0"
        :title="t('elevators.culturePrices')"
        :collapsible="true"
        :collapsed="false"
      >
        <div
          v-for="(culture, cIdx) in linkedCultures"
          :key="culture.id"
          class="ec-card"
          :class="{ 'ec-card--default': form.defaultCultureId === culture.id, 'ec-card--alt': cIdx % 2 === 1 }"
          @click="form.defaultCultureId = form.defaultCultureId === culture.id ? '' : culture.id"
        >
          <span v-if="form.defaultCultureId === culture.id" class="ec-default-badge">{{ t('elevators.defaultCulture') }}</span>
          <!-- Row 1: name + sparkline + price -->
          <div class="ec-header">
            <span class="ec-name">{{ culture.name }}</span>
            <PriceSparkline v-if="(culturePriceHistory[culture.id]?.length ?? 0) >= 2" :prices="culturePriceHistory[culture.id]" :width="60" :height="22" />
            <div v-if="editPriceId === culture.id" class="ec-price-edit" @click.stop>
              <input
                :id="'elev-price-' + culture.id"
                :value="editPriceValue"
                type="number"
                inputmode="decimal"
                min="0"
                class="ec-price-input"
                enterkeyhint="done"
                :placeholder="nf.formatMoney(cultureStore.getCurrentPrice(culture))"
                @input="editPriceValue = ($event.target as HTMLInputElement).value === '' ? null : parseFloat(($event.target as HTMLInputElement).value)"
                @keydown.enter.prevent="submitEditCulturePrice(culture.id)"
                @blur="submitEditCulturePrice(culture.id)"
              />
              <button class="ec-price-ok" @mousedown.prevent @click="submitEditCulturePrice(culture.id)">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
              </button>
            </div>
            <span v-else class="ec-price" :class="{ 'ec-price--fallback': !culturePrices[culture.id] }" @click.stop="startEditCulturePrice(culture)">
              {{ culturePrices[culture.id] ? nf.formatMoney(culturePrices[culture.id]!) : nf.formatMoney(cultureStore.getCurrentPrice(culture)) }}
              <span v-if="!culturePrices[culture.id]" class="ec-price-hint">{{ t('prices.general') }}</span>
            </span>
          </div>
          <!-- Row 2: base indicators as text -->
          <div class="ec-base-info">
            <span>{{ t('calc.baseHumidity') }}: {{ getBaseH(culture) || '—' }}</span>
            <span>{{ t('calc.baseMixin') }}: {{ getBaseM(culture) || '—' }}</span>
            <button class="ec-edit-link" @click.stop="startEditBase(culture)">{{ t('common.edit') }}</button>
          </div>
          <!-- Inline base edit form -->
          <div v-if="editBaseId === culture.id" class="ec-base-form" @click.stop>
            <div class="ec-base-form-row">
              <div class="ec-base-form-field">
                <label class="ec-base-form-label">{{ t('calc.baseHumidity') }}</label>
                <input :value="editBaseH === null ? '' : editBaseH" type="number" inputmode="decimal" min="0" max="100" class="ec-base-form-input"
                  @input="editBaseH = ($event.target as HTMLInputElement).value === '' ? null : parseFloat(($event.target as HTMLInputElement).value)" />
              </div>
              <div class="ec-base-form-field">
                <label class="ec-base-form-label">{{ t('calc.baseMixin') }}</label>
                <input :value="editBaseM === null ? '' : editBaseM" type="number" inputmode="decimal" min="0" max="100" class="ec-base-form-input"
                  @input="editBaseM = ($event.target as HTMLInputElement).value === '' ? null : parseFloat(($event.target as HTMLInputElement).value)" />
              </div>
            </div>
            <div class="ec-base-form-btns">
              <button class="btn btn-sm btn-primary" @click.stop="saveBase(culture.id)">{{ t('common.save') }}</button>
              <button class="btn btn-sm btn-secondary" @click.stop="editBaseId = null">{{ t('common.cancel') }}</button>
            </div>
          </div>
          <!-- Actions row -->
          <div class="ec-actions" @click.stop>
            <button class="ec-history-btn" @click="expandedPriceHistory = expandedPriceHistory === culture.id ? null : culture.id">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
              {{ t('cultures.priceHistory') }}
            </button>
            <button class="ec-unlink-btn" @click="unlinkCulture(culture.id)" :title="t('common.delete')">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2"/>
              </svg>
            </button>
          </div>
          <!-- Price history -->
          <div v-if="expandedPriceHistory === culture.id" class="ec-history" @click.stop>
            <div v-if="!culturePriceHistory[culture.id]?.length" class="ec-history-empty">{{ t('elevators.ratesHistoryEmpty') }}</div>
            <div v-for="(entry, i) in [...(culturePriceHistory[culture.id] || [])].reverse()" :key="i" class="ec-history-row">
              <span class="ec-history-date">{{ formatDate(entry.date) }}</span>
              <span class="ec-history-val">{{ nf.formatMoney(entry.price) }}</span>
            </div>
          </div>
        </div>

        <!-- Excluded cultures -->
        <div v-if="excludedCultures.length > 0" class="ec-excluded-toggle">
          <button class="ec-excluded-btn" @click="showExcluded = !showExcluded">
            {{ showExcluded ? t('prices.hideHidden') : t('prices.showHidden') }} ({{ excludedCultures.length }})
          </button>
        </div>
        <template v-if="showExcluded">
          <div v-for="culture in excludedCultures" :key="'ex-' + culture.id" class="ec-card ec-card--excluded">
            <div class="ec-header">
              <span class="ec-name">{{ culture.name }}</span>
              <button class="ec-relink-btn" @click.stop="relinkCulture(culture.id)">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
                  <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>
                </svg>
              </button>
            </div>
          </div>
        </template>

        <label class="auto-update-toggle">
          <input type="checkbox" v-model="form.autoUpdatePrices" />
          <span>{{ t('elevators.autoUpdatePrices') }}</span>
        </label>
        <div class="ec-hint">{{ t('elevators.culturePricesHint') }}</div>
      </SectionCard>

      <!-- Rates — compact 2-column grid -->
      <SectionCard :title="t('calc.rates')">
        <div class="rate-grid">
          <div v-for="rc in mainRateCells" :key="rc.key" class="rate-cell" :class="{ 'rate-cell--active': (rc.model() ?? 0) > 0 }" @click="toggleRateEdit(rc.key)">
            <span class="rate-cell-name">{{ rc.label }}</span>
            <template v-if="editingRate === rc.key">
              <input type="text" inputmode="decimal" class="rate-cell-input" :data-key="rc.key"
                :value="rc.model() || ''"
                @input="rc.set(($event.target as HTMLInputElement).value)"
                @keydown.enter="editingRate = null"
                @blur="editingRate = null"
                @click.stop
              />
            </template>
            <span v-else class="rate-cell-display">{{ (rc.model() ?? 0) > 0 ? nf.formatNumber(rc.model()!, 2) : '—' }} <span class="rate-cell-unit">{{ rc.unit }}</span></span>
          </div>
        </div>
        <label class="auto-update-toggle">
          <input type="checkbox" v-model="form.autoUpdateRates" />
          <span>{{ t('elevators.autoUpdateRates') }}</span>
        </label>
        <label v-if="cultureStore.cultures.length > 0" class="auto-update-toggle">
          <input type="checkbox" v-model="form.singleTariff" />
          <span>{{ t('elevators.singleTariff') }}</span>
        </label>
        <!-- Rates history inline -->
        <div v-if="isEditing && ratesHistory.length > 0" class="rates-history-inline">
          <button class="ec-history-btn" @click="showRatesHistory = !showRatesHistory">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
            {{ t('elevators.ratesHistory') }}
          </button>
          <div v-if="showRatesHistory" class="rates-history-list">
            <div
              v-for="(snapshot, idx) in [...ratesHistory].reverse()"
              :key="idx"
              class="rates-history-item"
            >
              <div class="rates-history-date">
                {{ t('elevators.ratesFrom', { date: formatDate(snapshot.changedAt) }) }}
              </div>
              <div class="rates-history-grid">
                <div class="rates-history-row">
                  <span>{{ t('calc.loadingRate') }}</span>
                  <span>{{ snapshot.rates.loadingRate }}</span>
                </div>
                <div class="rates-history-row">
                  <span>{{ t('calc.dryingRate') }}</span>
                  <span>{{ snapshot.rates.dryingRate }}</span>
                </div>
                <div class="rates-history-row">
                  <span>{{ t('calc.cleaningRate') }}</span>
                  <span>{{ snapshot.rates.cleaningRate }}</span>
                </div>
                <div class="rates-history-row">
                  <span>{{ t('calc.storageRate') }}</span>
                  <span>{{ snapshot.rates.storageRate }}</span>
                </div>
                <div class="rates-history-row">
                  <span>{{ t('calc.unloadingRate') }}</span>
                  <span>{{ snapshot.rates.unloadingRate }}</span>
                </div>
                <div v-if="snapshot.logisticsRate" class="rates-history-row">
                  <span>{{ t('calc.logisticsRate') }}</span>
                  <span>{{ snapshot.logisticsRate }}</span>
                </div>
                <div v-if="snapshot.additionalCosts" class="rates-history-row">
                  <span>{{ t('calc.additionalCosts') }}</span>
                  <span>{{ snapshot.additionalCosts }}</span>
                </div>
              </div>
              <!-- Per-culture rates in this snapshot -->
              <template v-if="snapshot.cultureRates && Object.keys(snapshot.cultureRates).length > 0">
                <div v-for="(rates, cId) in snapshot.cultureRates" :key="cId" class="rates-history-culture">
                  <div class="rates-history-culture-name">{{ cultureStore.cultures.find(c => c.id === cId)?.name || cId }}</div>
                  <div class="rates-history-grid">
                    <div v-if="rates.loadingRate" class="rates-history-row"><span>{{ t('calc.loadingRate') }}</span><span>{{ rates.loadingRate }}</span></div>
                    <div v-if="rates.dryingRate" class="rates-history-row"><span>{{ t('calc.dryingRate') }}</span><span>{{ rates.dryingRate }}</span></div>
                    <div v-if="rates.cleaningRate" class="rates-history-row"><span>{{ t('calc.cleaningRate') }}</span><span>{{ rates.cleaningRate }}</span></div>
                    <div v-if="rates.storageRate" class="rates-history-row"><span>{{ t('calc.storageRate') }}</span><span>{{ rates.storageRate }}</span></div>
                    <div v-if="rates.unloadingRate" class="rates-history-row"><span>{{ t('calc.unloadingRate') }}</span><span>{{ rates.unloadingRate }}</span></div>
                  </div>
                </div>
              </template>
              <button
                class="btn btn-outline btn-sm"
                @click="applyHistoricRates(snapshot)"
              >
                {{ t('elevators.useTheseRates') }}
              </button>
            </div>
          </div>
        </div>
      </SectionCard>

      <!-- Per-culture rate overrides -->
      <template v-if="!form.singleTariff && linkedCultures.length > 0">
        <SectionCard
          v-for="culture in linkedCultures"
          :key="'rates-' + culture.id"
          :title="culture.name + ' — ' + t('calc.rates')"
          :collapsible="true"
          :collapsed="!cultureRates[culture.id]"
        >
          <div class="culture-rates-hint">{{ t('elevators.cultureRatesHint') }}</div>
          <div class="rate-grid">
            <div v-for="rateKey in ['loadingRate','dryingRate','cleaningRate','storageRate','unloadingRate'] as const" :key="rateKey"
              class="rate-cell" :class="{ 'rate-cell--active': (cultureRates[culture.id]?.[rateKey] ?? 0) > 0 }"
              @click="toggleRateEdit(culture.id + '_' + rateKey)"
            >
              <span class="rate-cell-name">{{ t('calc.' + rateKey) }}</span>
              <template v-if="editingRate === culture.id + '_' + rateKey">
                <input type="text" inputmode="decimal" class="rate-cell-input" :data-key="culture.id + '_' + rateKey"
                  :value="cultureRates[culture.id]?.[rateKey] || ''"
                  @input="ensureCultureRates(culture.id)[rateKey] = parseFloat(($event.target as HTMLInputElement).value.replace(',','.')) || null"
                  @keydown.enter="editingRate = null"
                  @blur="editingRate = null"
                  @click.stop
                />
              </template>
              <span v-else class="rate-cell-display">{{ (cultureRates[culture.id]?.[rateKey] ?? 0) > 0 ? nf.formatNumber(cultureRates[culture.id]![rateKey]!, 2) : String(form[rateKey] ?? '—') }} <span class="rate-cell-unit">{{ rateKey === 'loadingRate' || rateKey === 'unloadingRate' ? nf.currencySymbol.value + t('calc.unitPerTonne') : rateKey === 'storageRate' ? nf.currencySymbol.value + t('calc.unitPerTonneDay') : nf.currencySymbol.value + t('calc.unitPerTonnePercent') }}</span></span>
            </div>
          </div>
        </SectionCard>
      </template>

      <!-- Processing settings — collapsible, rarely changed -->
      <SectionCard :title="t('calc.processingOrder')" :collapsible="true" :collapsed="true">
        <AppSelect
          v-model="form.processingOrder"
          :label="t('calc.processingOrder')"
          :options="processingOrderOptions"
        />
        <AppSelect
          v-model="form.tonnePercentMethod"
          :label="t('calc.tonnePercentMethod')"
          :options="tonnePercentOptions"
        />
        <AppSelect
          v-if="!isKZ"
          v-model="form.storageBasis"
          :label="t('calc.storageBasis')"
          :options="storageBasisOptions"
        />
      </SectionCard>

      <!-- Error -->
      <div v-if="error" class="error-message">
        {{ error }}
      </div>

      <!-- Actions -->
      <div class="actions">
        <button
          class="btn btn-primary"
          :disabled="!isFormValid || saving"
          @click="submit"
        >
          {{ saving ? t('common.loading') : t('common.save') }}
        </button>
        <button class="btn btn-secondary" @click="cancel">
          {{ t('common.cancel') }}
        </button>
      </div>
    </template>
  </div>
</template>

<style scoped>
.elevator-form-view {
  padding: 12px;
  max-width: 100%;
  overflow-x: hidden;
  box-sizing: border-box;
}
.elevator-form-view > * {
  min-width: 0;
}
.form-header {
  margin-bottom: 10px;
}
.form-header h2 {
  margin: 0;
  font-size: 20px;
}
.elevator-name-row {
  display: flex; align-items: center; gap: 8px;
  padding: 8px 0; cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}
.elevator-name-display {
  margin: 0; font-size: 18px; font-weight: 700; color: var(--color-text);
}
.elevator-name-edit-icon {
  color: var(--color-text-secondary); flex-shrink: 0;
}
.elevator-name-row:active .elevator-name-edit-icon { color: var(--color-primary); }
.elevator-name-input-row {
  margin-bottom: 12px;
}
.loading-state {
  text-align: center;
  color: var(--color-text-secondary);
  padding: 40px 16px;
  font-size: 15px;
}
.error-message {
  color: var(--color-error);
  padding: 12px;
  background: var(--color-error-bg);
  border-radius: 8px;
  margin-bottom: 16px;
  font-size: 14px;
}
.actions {
  display: flex;
  gap: 12px;
  position: sticky;
  bottom: 0;
  background: var(--color-bg);
  padding: 12px 0;
  z-index: 10;
}
.btn {
  flex: 1;
  padding: 14px;
  border: none;
  border-radius: 10px;
  font-size: 16px;
  font-weight: 600;
  cursor: pointer;
  transition: opacity 0.2s;
}
.btn:active {
  opacity: 0.8;
}
.btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.btn-primary {
  background: var(--color-primary);
  color: white;
}
.btn-secondary {
  background: var(--color-secondary-bg);
  color: var(--color-text);
}
.form-group {
  margin-bottom: 8px;
}
.form-group:last-child {
  margin-bottom: 0;
}
.form-label {
  display: block;
  font-size: 13px;
  color: var(--color-text-secondary);
  margin-bottom: 4px;
}
.form-input {
  width: 100%;
  padding: 10px 12px;
  font-size: 16px;
  border: 1px solid var(--color-border);
  border-radius: 8px;
  background: var(--color-input-bg);
  color: var(--color-text);
  outline: none;
  transition: border-color 0.2s;
  -webkit-appearance: none;
}
.form-input:focus {
  border-color: var(--color-primary);
  box-shadow: 0 0 0 3px var(--color-primary-alpha);
}
.rates-history-inline { margin-top: 10px; }
.rates-history-list { margin-top: 6px; }
.rates-history-culture { margin-top: 6px; padding-top: 6px; border-top: 1px dashed var(--color-divider); }
.rates-history-culture-name { font-size: 12px; font-weight: 600; color: var(--color-primary); margin-bottom: 2px; }
.rates-history-empty {
  color: var(--color-text-secondary);
  font-size: 14px;
  text-align: center;
  padding: 12px 0;
}
.rates-history-item {
  padding: 12px;
  background: var(--color-secondary-bg);
  border-radius: 8px;
  margin-bottom: 10px;
}
.rates-history-item:last-child {
  margin-bottom: 0;
}
.rates-history-date {
  font-size: 13px;
  font-weight: 600;
  color: var(--color-primary);
  margin-bottom: 8px;
}
.rates-history-grid {
  margin-bottom: 8px;
}
.rates-history-row {
  display: flex;
  justify-content: space-between;
  font-size: 13px;
  padding: 2px 0;
  color: var(--color-text);
}
.rates-history-row span:first-child {
  color: var(--color-text-secondary);
}
.btn-outline {
  background: transparent;
  color: var(--color-primary);
  border: 1px solid var(--color-primary);
  padding: 6px 12px;
  font-size: 13px;
  border-radius: 6px;
  cursor: pointer;
}
.btn-sm {
  padding: 6px 12px;
  font-size: 13px;
}
/* Elevator culture cards */
.ec-card {
  position: relative;
  padding: 8px 0;
  border-bottom: 1px solid var(--color-divider);
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}
.ec-card:last-child { border-bottom: none; }
.ec-card--alt { background: rgba(128, 128, 128, 0.06); margin: 0 -12px; padding: 8px 12px; border-radius: 6px; }
.ec-card--default { background: var(--color-primary-alpha); margin: 0 -12px; padding: 8px 12px; border-radius: 8px; }
.ec-default-badge {
  position: absolute; top: 2px; right: 8px;
  font-size: 10px; font-weight: 600; color: var(--color-primary);
  text-transform: uppercase; letter-spacing: 0.5px;
}
.ec-header {
  display: flex; align-items: center; justify-content: space-between;
  margin-bottom: 4px;
}
.ec-name { font-size: 15px; font-weight: 600; }
.ec-price {
  font-size: 15px; font-weight: 700; color: var(--color-primary);
  cursor: pointer; padding: 4px 8px; border-radius: 6px;
  white-space: nowrap; -webkit-tap-highlight-color: transparent; transition: background 0.15s;
}
.ec-price:active { background: var(--color-primary-alpha); }
.ec-price--fallback { color: var(--color-text-secondary); font-weight: 600; }
.ec-price-hint {
  display: block; font-size: 10px; font-weight: 400;
  color: var(--color-text-secondary); opacity: 0.7; text-align: right;
}
.ec-price-edit { display: flex; align-items: center; gap: 4px; }
.ec-price-input {
  width: 100px; padding: 6px 8px; font-size: 15px; font-weight: 700;
  color: var(--color-primary); border: 2px solid var(--color-primary);
  border-radius: 6px; background: var(--color-input-bg); outline: none;
  text-align: right; -webkit-appearance: none; box-sizing: border-box;
}
.ec-price-ok {
  display: flex; align-items: center; justify-content: center;
  width: 36px; height: 36px; border: none; border-radius: 50%;
  background: var(--color-primary); color: #fff; cursor: pointer;
  flex-shrink: 0; -webkit-tap-highlight-color: transparent;
}
.ec-price-ok:active { opacity: 0.7; }
.ec-base-info {
  display: flex; gap: 12px; font-size: 13px; color: var(--color-text-secondary); margin-bottom: 4px;
}
.ec-edit-link {
  background: none; border: none; color: var(--color-primary); font-size: 13px;
  cursor: pointer; padding: 8px 12px; margin: -8px -12px; text-decoration: underline;
  -webkit-tap-highlight-color: transparent;
}
.ec-edit-link:active { opacity: 0.6; }
.ec-base-form {
  margin-bottom: 8px; padding: 8px; background: var(--color-secondary-bg); border-radius: 8px;
}
.ec-base-form-row { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 8px; margin-bottom: 8px; }
.ec-base-form-field { min-width: 0; }
.ec-base-form-label { display: block; font-size: 12px; color: var(--color-text-secondary); margin-bottom: 2px; }
.ec-base-form-input {
  width: 100%; padding: 8px 10px; font-size: 15px;
  border: 1px solid var(--color-border); border-radius: 8px;
  background: var(--color-input-bg); color: var(--color-text);
  outline: none; -webkit-appearance: none; box-sizing: border-box;
}
.ec-base-form-input:focus { border-color: var(--color-primary); box-shadow: 0 0 0 3px var(--color-primary-alpha); }
.ec-base-form-btns { display: flex; gap: 8px; }
.ec-base-form-btns .btn { flex: 1; }
.ec-actions { display: flex; align-items: center; gap: 4px; margin-top: 2px; }
.ec-history-empty { font-size: 12px; color: var(--color-text-secondary); padding: 4px 0; }
.auto-update-toggle {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 14px;
  color: var(--color-text-secondary);
  margin-top: 8px;
  cursor: pointer;
}
.auto-update-toggle input[type="checkbox"] {
  width: 18px;
  height: 18px;
  accent-color: var(--color-primary);
}
.ec-card--excluded { opacity: 0.5; }
.ec-unlink-btn {
  display: flex; align-items: center; justify-content: center;
  width: 36px; height: 36px; border: none; border-radius: 50%;
  background: none; color: var(--color-text-secondary); cursor: pointer;
  margin-left: auto; -webkit-tap-highlight-color: transparent;
}
.ec-unlink-btn:active { color: var(--color-error); background: rgba(211, 47, 47, 0.1); }
.ec-relink-btn {
  display: flex; align-items: center; justify-content: center;
  width: 32px; height: 32px; border: none; border-radius: 50%;
  background: none; color: var(--color-primary); cursor: pointer;
  margin-left: auto; -webkit-tap-highlight-color: transparent;
}
.ec-relink-btn:active { opacity: 0.6; }
.ec-excluded-toggle { text-align: center; padding: 6px 0; }
.ec-excluded-btn {
  background: none; border: none; color: var(--color-text-secondary);
  font-size: 13px; cursor: pointer; text-decoration: underline; padding: 8px 12px;
  -webkit-tap-highlight-color: transparent;
}
.ec-hint { font-size: 12px; color: var(--color-text-secondary); margin-top: 4px; }
.ec-history-btn {
  display: inline-flex; align-items: center; gap: 4px;
  border: none; background: none; color: var(--color-text-secondary);
  font-size: 12px; cursor: pointer; padding: 4px 0;
  -webkit-tap-highlight-color: transparent;
}
.ec-history-btn:active { color: var(--color-primary); }
.ec-history {
  margin-top: 4px; padding: 4px 8px;
  background: var(--color-secondary-bg); border-radius: 6px;
}
.ec-history-row { display: flex; justify-content: space-between; font-size: 12px; padding: 2px 0; }
.ec-history-date { color: var(--color-text-secondary); }
.ec-history-val { font-weight: 600; color: var(--color-primary); }
.culture-rates-hint {
  font-size: 12px;
  color: var(--color-text-secondary);
  margin-bottom: 8px;
}
.rate-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 6px;
}
.rate-cell {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid var(--color-border);
  background: var(--color-input-bg);
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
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
  font-size: 10px;
  font-weight: 400;
  color: var(--color-text-secondary);
}
.rate-cell-input {
  width: 70px;
  padding: 2px 6px;
  font-size: 14px;
  text-align: right;
  border: 1px solid var(--color-primary);
  border-radius: 6px;
  background: var(--color-card-bg);
  color: var(--color-text);
  outline: none;
  box-sizing: border-box;
  -webkit-appearance: none;
}
</style>
