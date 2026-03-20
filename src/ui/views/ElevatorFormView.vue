<script setup lang="ts">
import { ref, reactive, onMounted, computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';
import { useElevatorStore } from '../stores/useElevatorStore';
import { useSettingsStore } from '../stores/useSettingsStore';
import { useCultureStore } from '../stores/useCultureStore';
import { useToast } from '../composables/useToast';
import { ProcessingOrder, TonnePercentMethod, StorageBasis } from '../../domain/interfaces/types';
import type { ElevatorRates, ElevatorRatesSnapshot } from '../../domain/interfaces/types';
import { useNumberFormat } from '../composables/useNumberFormat';
import AppInput from '../components/AppInput.vue';
import AppSelect from '../components/AppSelect.vue';
import SectionCard from '../components/SectionCard.vue';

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
const cultureRates = reactive<Record<string, Record<string, number | null>>>({});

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
  form.name.trim().length > 0 &&
  form.baseHumidity !== null &&
  form.baseMixin !== null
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
      form.singleTariff = existing.singleTariff !== false;
      form.defaultCultureId = existing.defaultCultureId ?? '';
      ratesHistory.value = existing.ratesHistory ?? [];
      // Load saved culture prices for this elevator
      if (existing.culturePrices) {
        for (const [cId, price] of Object.entries(existing.culturePrices)) {
          culturePrices[cId] = price;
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
    } finally {
      loading.value = false;
    }
  }
});

async function submit() {
  if (!isFormValid.value) return;

  saving.value = true;
  error.value = null;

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

  const payload = {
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
    cultureRates: Object.keys(cr).length > 0 ? cr : undefined,
    singleTariff: form.singleTariff,
    defaultCultureId: form.defaultCultureId || undefined,
    autoUpdateRates: form.autoUpdateRates,
  };

  try {
    if (isEditing.value) {
      await store.update(editId.value!, payload);
    } else {
      await store.save(payload);
    }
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
}

function formatDate(iso: string): string {
  const date = new Date(iso);
  if (isNaN(date.getTime())) return '-';
  return date.toLocaleDateString();
}

function cancel() {
  router.push('/elevators');
}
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
      <!-- Basic info -->
      <SectionCard :title="t('elevators.name')">
        <div class="form-group required">
          <input
            v-model="form.name"
            type="text"
            class="form-input"
            :placeholder="t('elevators.name')"
            required
          />
        </div>
        <div class="input-grid">
          <AppInput
            v-model="form.baseHumidity"
            :label="t('calc.baseHumidity')"
            :min="0" :max="100" :required="true"
            :intDigits="2" :decDigits="2"
            suffix="%"
          />
          <AppInput
            v-model="form.baseMixin"
            :label="t('calc.baseMixin')"
            :min="0" :max="100" :required="true"
            :intDigits="2" :decDigits="2"
            suffix="%"
          />
        </div>
      </SectionCard>

      <!-- Rates — compact 2-column grid with units -->
      <SectionCard :title="t('calc.rates')">
        <div class="input-grid">
          <AppInput v-model="form.loadingRate" :label="t('calc.loadingRate')" :min="0" :intDigits="6" :decDigits="2" :suffix="nf.currencySymbol.value + t('calc.unitPerTonne')" />
          <AppInput v-model="form.dryingRate" :label="t('calc.dryingRate')" :min="0" :intDigits="6" :decDigits="2" :suffix="nf.currencySymbol.value + t('calc.unitPerTonnePercent')" />
        </div>
        <div class="input-grid">
          <AppInput v-model="form.cleaningRate" :label="t('calc.cleaningRate')" :min="0" :intDigits="6" :decDigits="2" :suffix="nf.currencySymbol.value + t('calc.unitPerTonnePercent')" />
          <AppInput v-model="form.storageRate" :label="t('calc.storageRate')" :min="0" :intDigits="6" :decDigits="2" :suffix="nf.currencySymbol.value + t('calc.unitPerTonneDay')" />
        </div>
        <div class="input-grid">
          <AppInput v-model="form.unloadingRate" :label="t('calc.unloadingRate')" :min="0" :intDigits="6" :decDigits="2" :suffix="nf.currencySymbol.value + t('calc.unitPerTonne')" />
          <AppInput v-model="form.logisticsRate" :label="t('calc.logisticsRate')" :min="0" :intDigits="6" :decDigits="2" :suffix="nf.currencySymbol.value + t('calc.unitPerTonne')" />
        </div>
        <div class="input-grid">
          <AppInput v-model="form.additionalCosts" :label="t('calc.additionalCosts')" :min="0" :intDigits="8" :decDigits="2" :suffix="nf.currencySymbol.value" enterkeyhint="done" />
          <div></div>
        </div>
        <label class="auto-update-toggle">
          <input type="checkbox" v-model="form.autoUpdateRates" />
          <span>{{ t('elevators.autoUpdateRates') }}</span>
        </label>
        <label v-if="cultureStore.cultures.length > 0" class="auto-update-toggle">
          <input type="checkbox" v-model="form.singleTariff" />
          <span>{{ t('elevators.singleTariff') }}</span>
        </label>
      </SectionCard>

      <!-- Per-culture rate overrides -->
      <template v-if="!form.singleTariff && cultureStore.cultures.length > 0">
        <SectionCard
          v-for="culture in cultureStore.cultures"
          :key="'rates-' + culture.id"
          :title="culture.name + ' — ' + t('calc.rates')"
          :collapsible="true"
          :collapsed="!cultureRates[culture.id]"
        >
          <div class="culture-rates-hint">{{ t('elevators.cultureRatesHint') }}</div>
          <div class="input-grid">
            <AppInput
              :modelValue="cultureRates[culture.id]?.loadingRate ?? null"
              @update:modelValue="ensureCultureRates(culture.id).loadingRate = $event"
              :label="t('calc.loadingRate')"
              :min="0" :intDigits="6" :decDigits="2"
              :suffix="nf.currencySymbol.value + t('calc.unitPerTonne')"
              :placeholder="String(form.loadingRate ?? 0)"
            />
            <AppInput
              :modelValue="cultureRates[culture.id]?.dryingRate ?? null"
              @update:modelValue="ensureCultureRates(culture.id).dryingRate = $event"
              :label="t('calc.dryingRate')"
              :min="0" :intDigits="6" :decDigits="2"
              :suffix="nf.currencySymbol.value + t('calc.unitPerTonnePercent')"
              :placeholder="String(form.dryingRate ?? 0)"
            />
          </div>
          <div class="input-grid">
            <AppInput
              :modelValue="cultureRates[culture.id]?.cleaningRate ?? null"
              @update:modelValue="ensureCultureRates(culture.id).cleaningRate = $event"
              :label="t('calc.cleaningRate')"
              :min="0" :intDigits="6" :decDigits="2"
              :suffix="nf.currencySymbol.value + t('calc.unitPerTonnePercent')"
              :placeholder="String(form.cleaningRate ?? 0)"
            />
            <AppInput
              :modelValue="cultureRates[culture.id]?.storageRate ?? null"
              @update:modelValue="ensureCultureRates(culture.id).storageRate = $event"
              :label="t('calc.storageRate')"
              :min="0" :intDigits="6" :decDigits="2"
              :suffix="nf.currencySymbol.value + t('calc.unitPerTonneDay')"
              :placeholder="String(form.storageRate ?? 0)"
            />
          </div>
          <div class="input-grid">
            <AppInput
              :modelValue="cultureRates[culture.id]?.unloadingRate ?? null"
              @update:modelValue="ensureCultureRates(culture.id).unloadingRate = $event"
              :label="t('calc.unloadingRate')"
              :min="0" :intDigits="6" :decDigits="2"
              :suffix="nf.currencySymbol.value + t('calc.unitPerTonne')"
              :placeholder="String(form.unloadingRate ?? 0)"
            />
            <div></div>
          </div>
        </SectionCard>
      </template>

      <!-- Culture prices at this elevator -->
      <SectionCard
        v-if="cultureStore.cultures.length > 0"
        :title="t('elevators.culturePrices')"
        :collapsible="true"
        :collapsed="false"
      >
        <div
          v-for="culture in cultureStore.cultures"
          :key="culture.id"
          class="culture-price-row"
          :class="{ 'culture-price-row--default': form.defaultCultureId === culture.id }"
          @click="form.defaultCultureId = form.defaultCultureId === culture.id ? '' : culture.id"
        >
          <div class="culture-price-header">
            <span class="culture-price-name">{{ culture.name }}</span>
            <span v-if="form.defaultCultureId === culture.id" class="elevator-default-badge">{{ t('elevators.defaultCulture') }}</span>
          </div>
          <div class="culture-price-base">
            {{ t('calc.baseHumidity') }}: {{ culture.baseHumidity || '—' }}% · {{ t('calc.baseMixin') }}: {{ culture.baseMixin || '—' }}%
          </div>
          <div class="culture-price-input" @click.stop>
            <input
              :value="culturePrices[culture.id] === null || culturePrices[culture.id] === undefined ? '' : culturePrices[culture.id]"
              type="number"
              class="form-input form-input-sm"
              inputmode="decimal"
              min="0"
              enterkeyhint="next"
              :placeholder="nf.formatMoney(cultureStore.getCurrentPrice(culture))"
              @input="culturePrices[culture.id] = ($event.target as HTMLInputElement).value === '' ? null : parseFloat(($event.target as HTMLInputElement).value)"
            />
            <span class="culture-price-suffix">{{ nf.currencySymbol.value }}/{{ t('calc.unitTonne') }}</span>
          </div>
        </div>
        <div class="culture-price-hint">
          {{ t('elevators.culturePricesHint') }}
        </div>
      </SectionCard>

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

      <!-- Rates history — only in edit mode -->
      <SectionCard
        v-if="isEditing"
        :title="t('elevators.ratesHistory')"
        :collapsible="true"
        :collapsed="true"
      >
        <div v-if="ratesHistory.length === 0" class="rates-history-empty">
          {{ t('elevators.ratesHistoryEmpty') }}
        </div>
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
          </div>
          <button
            class="btn btn-outline btn-sm"
            @click="applyHistoricRates(snapshot)"
          >
            {{ t('elevators.useTheseRates') }}
          </button>
        </div>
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
  padding: 16px;
  padding-bottom: 80px;
}
.input-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0 12px;
}
@media (max-width: 479px) {
  .input-grid {
    grid-template-columns: 1fr;
  }
}
.form-header {
  margin-bottom: 16px;
}
.form-header h2 {
  margin: 0;
  font-size: 20px;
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
  margin-bottom: 12px;
}
.form-label {
  display: block;
  font-size: 13px;
  color: var(--color-text-secondary);
  margin-bottom: 4px;
}
.required .form-label::after {
  content: ' *';
  color: var(--color-error);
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
.culture-price-row {
  padding: 8px;
  margin-bottom: 8px;
  border-radius: 8px;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
  transition: background 0.15s;
}
.culture-price-row--default {
  background: var(--color-primary-alpha);
}
.culture-price-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 2px;
}
.culture-price-name {
  font-size: 15px;
  font-weight: 500;
}
.elevator-default-badge {
  font-size: 10px;
  font-weight: 600;
  color: var(--color-primary);
  text-transform: uppercase;
  letter-spacing: 0.5px;
}
.culture-price-base {
  font-size: 12px;
  color: var(--color-text-secondary);
  margin-bottom: 6px;
}
.culture-price-input {
  display: flex;
  align-items: center;
  gap: 4px;
  max-width: 160px;
}
.form-input-sm {
  padding: 8px 10px;
  font-size: 15px;
}
.culture-price-suffix {
  font-size: 13px;
  color: var(--color-text-secondary);
  white-space: nowrap;
}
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
.culture-price-hint {
  font-size: 12px;
  color: var(--color-text-secondary);
  margin-top: 4px;
}
.culture-rates-hint {
  font-size: 12px;
  color: var(--color-text-secondary);
  margin-bottom: 8px;
}
</style>
