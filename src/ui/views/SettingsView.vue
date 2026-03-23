<script setup lang="ts">
import { ref, computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';
import { useSettingsStore } from '../stores/useSettingsStore';
import { paywall } from '../../services/Paywall';
import AppSelect from '../components/AppSelect.vue';
import SectionCard from '../components/SectionCard.vue';
import { SUPPORTED_LOCALES } from '../../i18n';
import { GrainPriceType } from '../../domain/interfaces/types';
import type { CountryCode } from '../../domain/interfaces/types';
import type { SupportedLocale } from '../../i18n';
import type { ThemeMode, WeightUnit, CurrencySetting, ValuationMethod } from '../stores/useSettingsStore';

const { t } = useI18n();
const router = useRouter();
const settings = useSettingsStore();
const restoreStatus = ref<'idle' | 'loading' | 'success' | 'not_found'>('idle');

const countryOptions = computed(() => [
  { value: 'UA', label: t('countries.UA') },
  { value: 'KZ', label: t('countries.KZ') },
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

function onGrainInWasteChange(e: Event) {
  const val = parseFloat((e.target as HTMLInputElement).value);
  if (!isNaN(val) && val >= 0 && val <= 2) {
    settings.setGrainInWastePercent(val);
  } else {
    (e.target as HTMLInputElement).value = String(settings.grainInWastePercent);
  }
}

async function restorePurchases() {
  restoreStatus.value = 'loading';
  try {
    const found = await paywall.restore();
    restoreStatus.value = found ? 'success' : 'not_found';
  } catch {
    restoreStatus.value = 'not_found';
  }
  setTimeout(() => { restoreStatus.value = 'idle'; }, 3000);
}
</script>

<template>
  <div class="settings-view">
    <h2>{{ t('settings.title') }}</h2>

    <SectionCard>
      <AppSelect
        :model-value="settings.country"
        :label="t('settings.country')"
        :options="countryOptions"
        @update:model-value="settings.setCountry($event as CountryCode)"
      />

      <AppSelect
        :model-value="settings.language"
        :label="t('settings.language')"
        :options="languageOptions"
        @update:model-value="settings.setLanguage($event as SupportedLocale)"
      />

      <AppSelect
        :model-value="settings.theme"
        :label="t('settings.theme')"
        :options="themeOptions"
        @update:model-value="settings.setTheme($event as ThemeMode)"
      />

      <AppSelect
        :model-value="settings.weightUnit"
        :label="t('settings.weightUnit')"
        :options="weightUnitOptions"
        @update:model-value="settings.setWeightUnit($event as WeightUnit)"
      />

      <AppSelect
        :model-value="settings.currency"
        :label="t('settings.currency')"
        :options="currencyOptions"
        @update:model-value="settings.setCurrency($event as CurrencySetting)"
      />

      <AppSelect
        :model-value="settings.defaultGrainPriceType"
        :label="t('settings.defaultGrainPriceType')"
        :options="grainPriceTypeOptions"
        @update:model-value="settings.setDefaultGrainPriceType($event as GrainPriceType)"
      />

      <AppSelect
        :model-value="settings.valuationMethod"
        :label="t('settings.valuationMethod')"
        :options="valuationMethodOptions"
        @update:model-value="settings.setValuationMethod($event as ValuationMethod)"
      />

      <div class="toggle-row">
        <label class="toggle-label">{{ t('settings.autoUpdateCulturePrices') }}</label>
        <label class="toggle-switch">
          <input
            type="checkbox"
            :checked="settings.autoUpdateCulturePrices"
            @change="settings.setAutoUpdateCulturePrices(($event.target as HTMLInputElement).checked)"
          />
          <span class="toggle-slider" />
        </label>
      </div>
      <div class="grain-waste-hint">{{ t('settings.autoUpdateCulturePricesHint') }}</div>

      <div class="grain-waste-row">
        <label class="grain-waste-label">{{ t('settings.grainInWaste') }}</label>
        <input
          type="number"
          class="grain-waste-input"
          :value="settings.grainInWastePercent"
          min="0"
          max="2"
          step="0.1"
          @change="onGrainInWasteChange"
        />
      </div>
      <div class="grain-waste-hint">{{ t('settings.grainInWasteHint') }}</div>
    </SectionCard>

    <!-- Data management -->
    <SectionCard>
      <button class="btn btn-secondary btn-block settings-nav-btn" @click="router.push('/elevators')">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 21h18M5 21V7l7-4 7 4v14M9 21v-6h6v6"/></svg>
        {{ t('elevators.title') }}
      </button>
      <button class="btn btn-secondary btn-block settings-nav-btn" @click="router.push('/cultures')">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 2L12 22M17 5H9.5a3.5 3.5 0 000 7h5a3.5 3.5 0 010 7H6"/></svg>
        {{ t('cultures.title') }}
      </button>
    </SectionCard>

    <!-- Subscription -->
    <SectionCard :title="t('settings.subscription')">
      <div class="subscription-row">
        <span>{{ t('settings.plan') }}</span>
        <span class="plan-badge" :class="paywall.isTrial.value ? 'trial' : paywall.isPro.value ? 'pro' : 'free'">
          {{ paywall.isTrial.value ? t('settings.trialBadge') : paywall.isPro.value ? 'PRO' : 'FREE' }}
        </span>
      </div>
      <div v-if="paywall.isTrial.value" class="trial-info">
        {{ t('settings.trialDaysLeft', { days: paywall.trialDaysLeft.value }) }}
      </div>
      <button
        v-if="!paywall.isPro.value"
        class="btn btn-primary btn-block"
        @click="router.push('/subscribe')"
      >
        {{ t('settings.upgradePro') }}
      </button>
      <!-- Required by Apple App Store -->
      <button
        class="btn btn-secondary btn-block"
        :disabled="restoreStatus === 'loading'"
        @click="restorePurchases"
      >
        {{ restoreStatus === 'loading' ? '...' : t('settings.restorePurchases') }}
      </button>
      <div v-if="restoreStatus === 'success'" class="status-msg success">
        {{ t('common.success') }}
      </div>
      <div v-if="restoreStatus === 'not_found'" class="status-msg">
        {{ t('settings.noSubscription') }}
      </div>
    </SectionCard>

    <SectionCard>
      <div class="about-block">
        <img src="/icons/icon-192.png" alt="GrainCheck" class="about-logo" />
        <div class="about-name">GrainCheck</div>
        <div class="about-tagline">{{ t('app.tagline') }}</div>
        <div class="about-version">v1.0.0</div>
      </div>
      <div class="about-row">
        <a href="https://graincheck.app/privacy" target="_blank" class="link">{{ t('settings.privacy') }}</a>
      </div>
    </SectionCard>
  </div>
</template>

<style scoped>
.settings-view {
  padding: 12px;
  padding-bottom: 60px;
}
h2 {
  font-size: 20px;
  margin: 0 0 10px 0;
}
.about-block {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 8px 0;
}
.about-logo {
  width: 72px;
  height: 72px;
  border-radius: 16px;
  margin-bottom: 10px;
}
.about-name {
  font-size: 18px;
  font-weight: 700;
  color: var(--color-text);
}
.about-tagline {
  font-size: 14px;
  color: var(--color-text-secondary);
  margin-top: 2px;
}
.about-version {
  font-size: 12px;
  color: var(--color-text-secondary);
  background: var(--color-secondary-bg);
  padding: 2px 10px;
  border-radius: 6px;
  margin-top: 8px;
}
.about-row {
  display: flex;
  justify-content: center;
  padding: 8px 0;
  font-size: 14px;
}
.link {
  color: var(--color-primary);
  text-decoration: none;
}
.subscription-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 12px;
}
.plan-badge {
  padding: 4px 12px;
  border-radius: 12px;
  font-size: 12px;
  font-weight: 700;
  text-transform: uppercase;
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
  margin-bottom: 12px;
}
.btn {
  padding: 12px;
  border: none;
  border-radius: 8px;
  font-size: 15px;
  font-weight: 600;
  cursor: pointer;
  width: 100%;
}
.btn-block {
  display: block;
  margin-bottom: 8px;
}
.settings-nav-btn {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  text-align: left;
}
.btn-primary {
  background: var(--color-primary);
  color: white;
}
.btn-secondary {
  background: var(--color-secondary-bg);
  color: var(--color-text);
}
.btn:disabled {
  opacity: 0.5;
}
.status-msg {
  font-size: 13px;
  color: var(--color-text-secondary);
  text-align: center;
  padding: 4px;
}
.status-msg.success {
  color: var(--color-primary);
}
.toggle-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 8px 0;
}
.toggle-label {
  font-size: 15px;
  color: var(--color-text);
}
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
.grain-waste-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 8px 0;
}
.grain-waste-label {
  font-size: 15px;
  color: var(--color-text);
}
.grain-waste-input {
  width: 72px;
  padding: 8px 10px;
  border: 1px solid var(--color-border);
  border-radius: 8px;
  font-size: 15px;
  text-align: center;
  background: var(--color-card-bg);
  color: var(--color-text);
}
.grain-waste-hint {
  font-size: 12px;
  color: var(--color-text-secondary);
  margin-top: -2px;
  padding-bottom: 4px;
}
</style>
