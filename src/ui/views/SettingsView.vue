<script setup lang="ts">
import { ref, computed, onMounted } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';
import { useSettingsStore } from '../stores/useSettingsStore';
import { useElevatorStore } from '../stores/useElevatorStore';
import { useGrainLedgerStore } from '../stores/useGrainLedgerStore';
import { useConfirmSheet } from '../composables/useConfirmSheet';
import { useToast } from '../composables/useToast';
import { hapticLight, hapticSuccess, hapticError } from '../../services/Haptics';
import { paywall } from '../../services/Paywall';
import AppSelect from '../components/AppSelect.vue';
import { SUPPORTED_LOCALES } from '../../i18n';
import { GrainPriceType, ProcessingOrder, TonnePercentMethod, StorageBasis } from '../../domain/interfaces/types';
import type { CountryCode } from '../../domain/interfaces/types';
import type { SupportedLocale } from '../../i18n';
import type { ThemeMode, WeightUnit, CurrencySetting, ValuationMethod } from '../stores/useSettingsStore';

const { t } = useI18n();
const router = useRouter();
const settings = useSettingsStore();
const elevatorStore = useElevatorStore();
const ledgerStore = useGrainLedgerStore();
const { confirm } = useConfirmSheet();
const toast = useToast();

onMounted(() => elevatorStore.load());

/**
 * Task #30 — intercept valuation method change to warn about locked pools.
 *
 * Existing pools are locked at first dispatch (`op.valuationMethodUsed`).
 * Changing settings.valuationMethod won't affect those pools — only:
 *   • pools with no dispatch yet
 *   • newly created pools going forward
 *
 * If any locked pool exists, show a confirm dialog explaining this.
 */

/** Task #T8.1 — force AppSelect to re-sync to store value when user cancels.
 *  Native <select :value="modelValue"> keeps internal DOM state after user clicks
 *  an option; if the parent never updates modelValue, Vue sees no diff and won't
 *  reset the DOM value → user sees the new option «selected» visually even though
 *  the store still has the old method. Bumping `:key` forces remount → DOM resets. */
const valuationSelectKey = ref(0);

async function onValuationMethodChange(newMethod: ValuationMethod) {
  if (newMethod === settings.valuationMethod) {
    return;
  }
  // Note: AppSelect already fires hapticSelection on actual value change.

  // Defensive load — ensure ledger ops are available for counting.
  try {
    await ledgerStore.load();
  } catch (e) {
    console.error('[settings.valuationChange] failed to load ledger:', e);
    toast.show(t('common.error'), 'error');
    valuationSelectKey.value++; // visual revert
    return;
  }

  const { lockedCount, totalCount } = ledgerStore.getValuationMethodLockStats();

  // No locked pools — switch silently (no warning needed).
  if (lockedCount === 0) {
    try {
      await settings.setValuationMethod(newMethod);
    } catch (e) {
      console.error('[settings.valuationChange] save failed:', e);
      toast.show(t('common.error'), 'error');
      valuationSelectKey.value++;
    }
    return;
  }

  // BEFORE showing the dialog — immediately revert the dropdown to the OLD store value.
  // Native <select> already shows the new option in DOM; we don't want the user reading
  // the dialog while the dropdown displays a value that hasn't been committed yet.
  valuationSelectKey.value++;

  const ok = await confirm({
    title: t('settings.valuationChangeTitle'),
    message: t('settings.valuationChangeMessage', { locked: lockedCount, total: totalCount }),
    confirmLabel: t('settings.valuationChangeConfirm'),
  });
  if (!ok) return; // already visually reverted above

  try {
    await settings.setValuationMethod(newMethod);
    toast.show(t('settings.valuationChangeSuccess'), 'success');
  } catch (e) {
    console.error('[settings.valuationChange] save failed:', e);
    toast.show(t('common.error'), 'error');
    valuationSelectKey.value++; // re-render to be safe (store value unchanged after exception)
  }
}

const defaultElevatorOptions = computed(() => [
  { value: '', label: t('settings.defaultElevatorNone') },
  ...elevatorStore.elevators.map(e => ({ value: e.id, label: e.name })),
]);
const restoreStatus = ref<'idle' | 'loading' | 'success' | 'not_found'>('idle');

// Hidden debug: 5 taps on version number reveals paywall mode switcher
const debugTapCount = ref(0);
const showDebugPaywall = ref(false);
let debugTapTimer: ReturnType<typeof setTimeout> | null = null;

function onVersionTap() {
  debugTapCount.value++;
  if (debugTapTimer) clearTimeout(debugTapTimer);
  debugTapTimer = setTimeout(() => { debugTapCount.value = 0; }, 2000);
  if (debugTapCount.value >= 5) {
    showDebugPaywall.value = !showDebugPaywall.value;
    debugTapCount.value = 0;
  }
}

function setDevTier(tier: 'free' | 'trial' | 'pro') {
  (paywall as any)._tier.value = tier;
  if (tier === 'trial' && !(paywall as any)._trialStartedAt.value) {
    (paywall as any)._trialStartedAt.value = new Date().toISOString();
  }
}

async function resetPaywallStorage() {
  const { container } = await import('../../services/Container');
  await container.storage.remove('subscription');
  (paywall as any)._tier.value = 'free';
  (paywall as any)._trialStartedAt.value = null;
  (paywall as any)._loaded = false;
  // Immediately start a fresh trial
  const ok = await paywall.startTrial();
  alert(`Storage cleared. startTrial() returned: ${ok}. Now tier=${(paywall as any)._tier.value}, trialStartedAt=${(paywall as any)._trialStartedAt.value}`);
}

async function debugShowState() {
  const { container } = await import('../../services/Container');
  const raw = await container.storage.get('subscription');
  const tier = (paywall as any)._tier.value;
  const trialStartedAt = (paywall as any)._trialStartedAt.value;
  const loaded = (paywall as any)._loaded;
  alert(`tier=${tier}\ntrialStartedAt=${trialStartedAt}\nloaded=${loaded}\n\nRaw storage:\n${raw}`);
}

const countryOptions = computed(() => [
  { value: 'UA', label: t('countries.UA') },
  // KZ hidden until Kazakhstan-specific logic is fully implemented
  // { value: 'KZ', label: t('countries.KZ') },
]);

const languageOptions = SUPPORTED_LOCALES.map(l => ({
  value: l.code,
  label: l.name,
}));

const themeOptions = computed(() => [
  { value: 'auto', label: t('settings.themes.auto') },
  { value: 'light', label: t('settings.themes.light') },
  { value: 'dark', label: t('settings.themes.dark') },
]);

const weightUnitOptions = computed(() => [
  { value: 'kg', label: t('settings.weightUnits.kg') },
  { value: 'tonnes', label: t('settings.weightUnits.tonnes') },
]);

const currencyOptions = computed(() => [
  { value: 'auto', label: t('settings.currencies.auto') },
  { value: 'USD', label: '$ (USD)' },
  { value: 'EUR', label: '€ (EUR)' },
]);

const valuationMethodOptions = computed(() => [
  { value: 'weighted_average', label: t('settings.valuationMethods.weighted_average') },
  { value: 'fifo', label: t('settings.valuationMethods.fifo') },
]);

const grainPriceTypeOptions = computed(() => [
  { value: GrainPriceType.PhysicalWeight, label: t('calc.grainPriceTypes.physical_weight') },
  { value: GrainPriceType.CreditedWeight, label: t('calc.grainPriceTypes.credited_weight') },
]);

const processingOrderOptions = computed(() => [
  { value: ProcessingOrder.Independent, label: t('calc.processingOrders.independent') },
  { value: ProcessingOrder.DryingAfterCleaning, label: t('calc.processingOrders.drying_after_cleaning') },
  { value: ProcessingOrder.CleaningAfterDrying, label: t('calc.processingOrders.cleaning_after_drying') },
]);

const tonnePercentMethodOptions = computed(() => [
  { value: TonnePercentMethod.Deviation, label: t('calc.tonnePercentMethods.deviation') },
  { value: TonnePercentMethod.Duval, label: t('calc.tonnePercentMethods.duval') },
  { value: TonnePercentMethod.DeviationWithDuvalWriteoff, label: t('calc.tonnePercentMethods.deviation_with_duval_writeoff') },
]);

const storageBasisOptions = computed(() => [
  { value: StorageBasis.CreditedWeight, label: t('calc.storageBases.credited_weight') },
  { value: StorageBasis.PhysicalWeight, label: t('calc.storageBases.physical_weight') },
  { value: StorageBasis.PhysicalMinusDrying, label: t('calc.storageBases.physical_minus_drying') },
]);

const grainInWasteError = ref('');

function onGrainInWasteChange(e: Event) {
  const raw = (e.target as HTMLInputElement).value;
  const val = parseFloat(raw.replace(',', '.'));
  grainInWasteError.value = '';
  if (isNaN(val) || val < 0 || val > 2) {
    grainInWasteError.value = t('settings.grainInWasteRangeError');
    (e.target as HTMLInputElement).value = String(settings.grainInWastePercent);
    return;
  }
  settings.setGrainInWastePercent(val);
}

async function manageSubscription() {
  const { Capacitor } = await import('@capacitor/core');
  const platform = Capacitor.getPlatform();
  const url = platform === 'ios'
    ? 'https://apps.apple.com/account/subscriptions'
    : 'https://play.google.com/store/account/subscriptions?package=com.graincheck.app';
  window.open(url, '_blank');
}

async function restorePurchases() {
  // Task #10/3 — light tap acknowledge, then success/error haptic on result.
  hapticLight();
  restoreStatus.value = 'loading';
  try {
    const found = await paywall.restore();
    restoreStatus.value = found ? 'success' : 'not_found';
    if (found) hapticSuccess(); else hapticError();
  } catch {
    restoreStatus.value = 'not_found';
    hapticError();
  }
  setTimeout(() => { restoreStatus.value = 'idle'; }, 3000);
}
</script>

<template>
  <div class="settings-view">
    <h2>{{ t('settings.title') }}</h2>

    <!-- General -->
    <div class="section-title">{{ t('settings.general') || 'General' }}</div>
    <div class="card">
      <!-- Country hidden — only Ukraine implemented -->
      <div class="setting-row">
        <span class="setting-label">{{ t('settings.language') }}</span>
        <AppSelect
          :model-value="settings.language"
          :options="languageOptions"
          compact
          @update:model-value="settings.setLanguage($event as SupportedLocale)"
        />
      </div>
      <div class="divider" />
      <div class="setting-row">
        <span class="setting-label">{{ t('settings.theme') }}</span>
        <AppSelect
          :model-value="settings.theme"
          :options="themeOptions"
          compact
          @update:model-value="settings.setTheme($event as ThemeMode)"
        />
      </div>
      <div class="divider" />
      <div class="setting-row">
        <span class="setting-label">{{ t('settings.weightUnit') }}</span>
        <AppSelect
          :model-value="settings.weightUnit"
          :options="weightUnitOptions"
          compact
          @update:model-value="settings.setWeightUnit($event as WeightUnit)"
        />
      </div>
      <div class="divider" />
      <div class="setting-row">
        <span class="setting-label">{{ t('settings.currency') }}</span>
        <AppSelect
          :model-value="settings.currency"
          :options="currencyOptions"
          compact
          @update:model-value="settings.setCurrency($event as CurrencySetting)"
        />
      </div>
    </div>

    <!-- Calculation -->
    <div class="section-title">{{ t('settings.calculation') || 'Calculation' }}</div>
    <div class="card">
      <div class="setting-row">
        <span class="setting-label">{{ t('settings.defaultGrainPriceType') }}</span>
        <AppSelect
          :model-value="settings.defaultGrainPriceType"
          :options="grainPriceTypeOptions"
          compact
          @update:model-value="settings.setDefaultGrainPriceType($event as GrainPriceType)"
        />
      </div>
      <div class="hint">{{ t('settings.defaultGrainPriceTypeHint') }}</div>
      <div class="divider" />
      <div class="setting-row">
        <span class="setting-label">{{ t('settings.defaultElevator') }}</span>
        <AppSelect
          :model-value="settings.defaultElevatorId"
          :options="defaultElevatorOptions"
          compact
          @update:model-value="settings.setDefaultElevatorId($event)"
        />
      </div>
      <div class="hint">{{ t('settings.defaultElevatorHint') }}</div>
      <div class="divider" />
      <div class="setting-row">
        <span class="setting-label">{{ t('settings.defaultProcessingOrder') }}</span>
        <AppSelect
          :model-value="settings.defaultProcessingOrder"
          :options="processingOrderOptions"
          compact
          @update:model-value="settings.setDefaultProcessingOrder($event as ProcessingOrder)"
        />
      </div>
      <div class="divider" />
      <div class="setting-row">
        <span class="setting-label">{{ t('settings.defaultTonnePercentMethod') }}</span>
        <AppSelect
          :model-value="settings.defaultTonnePercentMethod"
          :options="tonnePercentMethodOptions"
          compact
          @update:model-value="settings.setDefaultTonnePercentMethod($event as TonnePercentMethod)"
        />
      </div>
      <div class="divider" />
      <div class="setting-row">
        <span class="setting-label">{{ t('settings.defaultStorageBasis') }}</span>
        <AppSelect
          :model-value="settings.defaultStorageBasis"
          :options="storageBasisOptions"
          compact
          @update:model-value="settings.setDefaultStorageBasis($event as StorageBasis)"
        />
      </div>
      <div class="hint">{{ t('settings.defaultProcessingHint') }}</div>
      <div class="divider" />
      <div class="setting-row">
        <span class="setting-label">{{ t('settings.valuationMethod') }}</span>
        <AppSelect
          :key="valuationSelectKey"
          :model-value="settings.valuationMethod"
          :options="valuationMethodOptions"
          compact
          @update:model-value="onValuationMethodChange($event as ValuationMethod)"
        />
      </div>
      <div class="hint">{{ t('settings.valuationMethodHint') }}</div>
      <div class="divider" />
      <div class="setting-row">
        <span class="setting-label">{{ t('settings.grainInWaste') }}</span>
        <input
          type="number"
          class="compact-input"
          :class="{ 'compact-input--error': grainInWasteError }"
          :value="settings.grainInWastePercent"
          min="0"
          max="2"
          step="0.1"
          @focus="($event.target as HTMLInputElement).select()"
          @change="onGrainInWasteChange"
        />
      </div>
      <div v-if="grainInWasteError" class="hint hint--error">{{ grainInWasteError }}</div>
      <div class="hint">{{ t('settings.grainInWasteHint') }}</div>
      <div class="divider" />
      <div class="setting-row">
        <span class="setting-label">{{ t('settings.autoUpdateCulturePrices') }}</span>
        <label class="toggle-switch">
          <input
            type="checkbox"
            :checked="settings.autoUpdateCulturePrices"
            @change="hapticLight(); settings.setAutoUpdateCulturePrices(($event.target as HTMLInputElement).checked)"
          />
          <span class="toggle-slider" />
        </label>
      </div>
      <div class="hint">{{ t('settings.autoUpdateCulturePricesHint') }}</div>
    </div>

    <!-- Data -->
    <div class="section-title">{{ t('settings.data') || 'Data' }}</div>
    <div class="card">
      <div class="nav-row" @click="router.push('/elevators')">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--color-primary)" stroke-width="2"><path d="M3 21h18M5 21V7l7-4 7 4v14M9 21v-6h6v6"/></svg>
        <span>{{ t('elevators.title') }}</span>
        <svg class="chevron" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M9 18l6-6-6-6"/></svg>
      </div>
      <div class="divider" />
      <div class="nav-row" @click="router.push('/cultures')">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--color-primary)" stroke-width="2" stroke-linecap="round"><path d="M12 2L12 22M17 5H9.5a3.5 3.5 0 000 7h5a3.5 3.5 0 010 7H6"/></svg>
        <span>{{ t('cultures.title') }}</span>
        <svg class="chevron" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M9 18l6-6-6-6"/></svg>
      </div>
    </div>

    <!-- Subscription -->
    <div class="section-title">{{ t('settings.subscription') }}</div>
    <div class="card">
      <div class="setting-row">
        <span class="setting-label">{{ t('settings.plan') }}</span>
        <span class="plan-badge" :class="paywall.isTrial.value ? 'trial' : paywall.isPro.value ? 'pro' : 'free'">
          {{ paywall.isTrial.value ? t('settings.trialBadge') : paywall.isPro.value ? 'PRO' : 'FREE' }}
        </span>
      </div>
      <div v-if="paywall.isTrial.value" class="trial-info">
        {{ t('settings.trialDaysLeft', { days: paywall.trialDaysLeft.value }) }}
      </div>
      <button
        v-if="paywall.tier.value !== 'pro'"
        class="btn btn-primary"
        @click="router.push('/subscribe')"
      >
        {{ t('settings.upgradePro') }}
      </button>
      <button
        class="btn btn-ghost"
        :disabled="restoreStatus === 'loading'"
        @click="restorePurchases"
      >
        {{ restoreStatus === 'loading' ? '...' : t('settings.restorePurchases') }}
      </button>
      <button
        v-if="paywall.tier.value === 'pro'"
        class="btn btn-ghost"
        @click="manageSubscription"
      >
        {{ t('settings.manageSubscription') }}
      </button>
      <div v-if="restoreStatus === 'success'" class="status-msg success">{{ t('common.success') }}</div>
      <div v-if="restoreStatus === 'not_found'" class="status-msg">{{ t('settings.noSubscription') }}</div>
    </div>

    <!-- Hidden debug: paywall mode switcher (5 taps on version) -->
    <div v-if="showDebugPaywall" class="card" style="margin-top: 12px;">
      <div class="setting-row">
        <span class="setting-label">Paywall Mode</span>
        <span class="plan-badge" :class="paywall.isTrial.value ? 'trial' : paywall.isPro.value ? 'pro' : 'free'">
          {{ paywall.isTrial.value ? 'TRIAL' : paywall.isPro.value ? 'PRO' : 'FREE' }}
        </span>
      </div>
      <div style="display: flex; gap: 8px; padding: 8px 0;">
        <button class="btn btn-ghost" @click="setDevTier('free')">FREE</button>
        <button class="btn btn-ghost" @click="setDevTier('trial')">TRIAL</button>
        <button class="btn btn-ghost" @click="setDevTier('pro')">PRO</button>
      </div>
      <div style="padding: 8px 0; display: flex; flex-direction: column; gap: 8px;">
        <button class="btn btn-ghost" style="width: 100%;" @click="debugShowState">Show State</button>
        <button class="btn btn-ghost" style="width: 100%; color: #d32f2f;" @click="resetPaywallStorage">Reset + Start Trial</button>
      </div>
    </div>

    <!-- About -->
    <div class="about">
      <img src="/icons/playstore-512_2.png" alt="GrainCheck" class="about-logo" />
      <div class="about-name">GrainCheck</div>
      <div class="about-tagline">{{ t('app.tagline') }}</div>
      <div class="about-version" @click="onVersionTap">v1.2.0</div>
      <a href="https://graincheck.app/privacy" target="_blank" class="about-link">{{ t('settings.privacy') }}</a>
    </div>
  </div>
</template>

<style scoped>
.settings-view {
  padding: 12px;
  max-width: 100%;
  overflow-x: hidden;
  box-sizing: border-box;
}
h2 {
  font-size: 20px;
  margin: 0 0 10px 0;
}

/* Section titles */
.section-title {
  font-size: 12px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.5px;
  color: var(--color-text-secondary);
  padding: 0 4px;
  margin: 12px 0 4px;
}
.section-title:first-of-type {
  margin-top: 0;
}

/* Cards */
.card {
  background: var(--color-card-bg);
  border-radius: 12px;
  border: 1px solid var(--color-border);
  padding: 0 14px;
  overflow: hidden;
}
.divider {
  height: 1px;
  background: var(--color-border);
  margin: 0 -14px;
}

/* Setting rows */
.setting-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  min-height: 44px;
  padding: 6px 0;
  gap: 12px;
  min-width: 0;
}
.setting-row > * {
  min-width: 0;
}
.setting-label {
  font-size: 15px;
  color: var(--color-text);
  flex: 1 1 auto;
  min-width: 0;
  overflow-wrap: break-word;
}
.setting-row :deep(.form-group) {
  flex: 0 1 auto;
  min-width: 0;
  max-width: 60%;
}

/* Navigation rows */
.nav-row {
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 44px;
  padding: 6px 0;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}
.nav-row:active {
  opacity: 0.6;
}
.nav-row span {
  flex: 1;
  font-size: 15px;
  color: var(--color-text);
}
.chevron {
  color: var(--color-text-secondary);
  opacity: 0.5;
}

/* Compact input */
.compact-input {
  width: 64px;
  padding: 6px 8px;
  border: 1px solid var(--color-border);
  border-radius: 8px;
  font-size: 15px;
  text-align: center;
  background: var(--color-input-bg);
  color: var(--color-text);
  -webkit-appearance: none;
}

/* Hint */
.hint {
  font-size: 12px;
  color: var(--color-text-secondary);
  padding: 2px 0 8px;
}
.hint--error {
  color: var(--color-error, #d32f2f);
  padding-bottom: 2px;
}
.compact-input--error {
  border-color: var(--color-error, #d32f2f);
}

/* Toggle */
.toggle-switch {
  position: relative;
  display: inline-block;
  width: 44px;
  height: 24px;
  flex-shrink: 0;
}
.toggle-switch input {
  opacity: 0;
  width: 0;
  height: 0;
}
.toggle-slider {
  position: absolute;
  inset: 0;
  background: var(--color-border);
  border-radius: 24px;
  transition: background 0.2s;
  cursor: pointer;
}
.toggle-slider::before {
  content: '';
  position: absolute;
  width: 18px;
  height: 18px;
  left: 3px;
  bottom: 3px;
  background: #fff;
  border-radius: 50%;
  transition: transform 0.2s;
}
.toggle-switch input:checked + .toggle-slider {
  background: var(--color-primary);
}
.toggle-switch input:checked + .toggle-slider::before {
  transform: translateX(20px);
}

/* Buttons */
.btn {
  width: 100%;
  padding: 12px;
  border: none;
  border-radius: 10px;
  font-size: 15px;
  font-weight: 600;
  cursor: pointer;
  margin-top: 8px;
  -webkit-tap-highlight-color: transparent;
}
.btn-primary {
  background: var(--color-primary);
  color: white;
}
.btn-ghost {
  background: none;
  color: var(--color-text-secondary);
  font-weight: 500;
  padding: 8px;
}
.btn:disabled {
  opacity: 0.5;
}

/* Plan badge */
.plan-badge {
  padding: 4px 12px;
  border-radius: 10px;
  font-size: 12px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.5px;
}
.plan-badge.free {
  background: var(--color-secondary-bg);
  color: var(--color-text-secondary);
}
.plan-badge.pro {
  background: var(--color-primary-alpha);
  color: var(--color-primary);
}
.plan-badge.trial {
  background: #fff3e0;
  color: #e65100;
}
.trial-info {
  font-size: 13px;
  color: #e65100;
}

/* Status */
.status-msg {
  font-size: 13px;
  color: var(--color-text-secondary);
  text-align: center;
  padding: 4px;
}
.status-msg.success {
  color: var(--color-primary);
}

/* About */
.about {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 24px 0 8px;
}
.about-logo {
  width: 56px;
  height: 56px;
  border-radius: 14px;
  margin-bottom: 8px;
}
.about-name {
  font-size: 16px;
  font-weight: 700;
  color: var(--color-text);
}
.about-tagline {
  font-size: 13px;
  color: var(--color-text-secondary);
  margin-top: 2px;
}
.about-version {
  font-size: 12px;
  color: var(--color-text-secondary);
  margin-top: 6px;
}
.about-link {
  font-size: 13px;
  color: var(--color-primary);
  text-decoration: none;
  margin-top: 8px;
}
</style>
