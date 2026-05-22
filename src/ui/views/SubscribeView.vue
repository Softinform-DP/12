<script setup lang="ts">
import { ref, computed, onMounted } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';
import { paywall, PRODUCT_IDS } from '../../services/Paywall';
import { hapticMedium, hapticSuccess, hapticError, hapticLight } from '../../services/Haptics';

const { t } = useI18n();
const router = useRouter();

// Platform-aware legal text — shows only the user's own store name
const platform = ref<'ios' | 'android' | 'web'>('web');
onMounted(async () => {
  try {
    const { Capacitor } = await import('@capacitor/core');
    platform.value = Capacitor.getPlatform() as 'ios' | 'android' | 'web';
  } catch {}
});
const legalText = computed(() => {
  const store = platform.value === 'android' ? 'Google Play' : 'App Store';
  return t('subscribe.legalBase', { store });
});
const termsUrl = computed(() =>
  platform.value === 'android'
    ? 'https://graincheck.app/terms'
    : 'https://www.apple.com/legal/internet-services/itunes/dev/stdeula/'
);

const selectedPlan = ref<'monthly' | 'yearly'>('yearly');
const purchasing = ref(false);
const error = ref('');

async function subscribe() {
  // Task #10/3 — medium impact at purchase tap (Apple HIG: primary financial action).
  hapticMedium();
  purchasing.value = true;
  error.value = '';
  try {
    const productId = selectedPlan.value === 'yearly' ? PRODUCT_IDS.yearly : PRODUCT_IDS.monthly;
    const ok = await paywall.purchase(productId);
    if (ok) {
      // Apple HIG: notification success after payment completion.
      hapticSuccess();
      router.back();
    } else {
      hapticError();
      error.value = t('subscribe.error');
    }
  } catch {
    hapticError();
    error.value = t('subscribe.error');
  } finally {
    purchasing.value = false;
  }
}

async function restorePurchases() {
  // Task #10/3 — light tap acknowledgement (restore is async, no big "save" feel).
  hapticLight();
  purchasing.value = true;
  error.value = '';
  const ok = await paywall.restore();
  purchasing.value = false;
  if (ok) {
    hapticSuccess();
    router.back();
  } else {
    hapticError();
    error.value = t('settings.noSubscription');
  }
}
</script>

<template>
  <div class="subscribe-view">
    <button class="back-btn" @click="router.back()">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M19 12H5M12 19l-7-7 7-7"/></svg>
    </button>

    <div class="hero">
      <div class="pro-badge">PRO</div>
      <h1>{{ t('subscribe.title') }}</h1>
      <p class="subtitle">{{ t('subscribe.subtitle') }}</p>
    </div>

    <div class="features-list">
      <div class="feature-item">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--color-primary)" stroke-width="2.5" stroke-linecap="round"><path d="M20 6L9 17l-5-5"/></svg>
        <span>{{ t('subscribe.featureElevators') }}</span>
      </div>
      <div class="feature-item">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--color-primary)" stroke-width="2.5" stroke-linecap="round"><path d="M20 6L9 17l-5-5"/></svg>
        <span>{{ t('subscribe.featureHistory') }}</span>
      </div>
      <div class="feature-item">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--color-primary)" stroke-width="2.5" stroke-linecap="round"><path d="M20 6L9 17l-5-5"/></svg>
        <span>{{ t('subscribe.featureLedger') }}</span>
      </div>
      <div class="feature-item">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--color-primary)" stroke-width="2.5" stroke-linecap="round"><path d="M20 6L9 17l-5-5"/></svg>
        <span>{{ t('subscribe.featureExport') }}</span>
      </div>
      <div class="feature-item">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--color-primary)" stroke-width="2.5" stroke-linecap="round"><path d="M20 6L9 17l-5-5"/></svg>
        <span>{{ t('subscribe.featureAnalytics') }}</span>
      </div>
    </div>

    <div class="plans">
      <button
        class="plan-card"
        :class="{ selected: selectedPlan === 'yearly' }"
        @click="selectedPlan = 'yearly'"
      >
        <div class="plan-save">{{ t('subscribe.save') }}</div>
        <div class="plan-name">{{ t('subscribe.yearly') }}</div>
        <div class="plan-price">$10</div>
        <div class="plan-period">{{ t('subscribe.perYear') }}</div>
        <div class="plan-monthly">~$0.83{{ t('subscribe.perMonthShort') }}</div>
      </button>
      <button
        class="plan-card"
        :class="{ selected: selectedPlan === 'monthly' }"
        @click="selectedPlan = 'monthly'"
      >
        <div class="plan-name">{{ t('subscribe.monthly') }}</div>
        <div class="plan-price">$1</div>
        <div class="plan-period">{{ t('subscribe.perMonth') }}</div>
      </button>
    </div>

    <div class="trial-note">{{ t('subscribe.trialNote') }}</div>

    <button
      class="subscribe-btn"
      :disabled="purchasing"
      @click="subscribe"
    >
      {{ purchasing ? '...' : t('subscribe.button') }}
    </button>

    <button class="restore-btn" @click="restorePurchases">
      {{ t('settings.restorePurchases') }}
    </button>

    <div v-if="error" class="error-msg">{{ error }}</div>

    <p class="legal">
      {{ legalText }}
      <a href="https://graincheck.app/privacy" target="_blank" rel="noopener">{{ t('subscribe.privacyLink') }}</a> |
      <a :href="termsUrl" target="_blank" rel="noopener">{{ t('subscribe.termsLink') }}</a>
    </p>
  </div>
</template>

<style scoped>
.subscribe-view {
  padding: 16px;
  padding-bottom: 40px;
  max-width: 420px;
  margin: 0 auto;
}
.back-btn {
  background: none;
  border: none;
  padding: 8px;
  margin: 0 0 8px -8px;
  cursor: pointer;
  color: var(--color-text);
}
.hero {
  text-align: center;
  margin-bottom: 28px;
}
.pro-badge {
  display: inline-block;
  background: linear-gradient(135deg, #2e7d32, #43a047);
  color: white;
  font-size: 18px;
  font-weight: 900;
  padding: 8px 24px;
  border-radius: 12px;
  letter-spacing: 2px;
  margin-bottom: 16px;
}
.hero h1 {
  font-size: 24px;
  font-weight: 800;
  margin: 0 0 8px;
}
.subtitle {
  font-size: 15px;
  color: var(--color-text-secondary);
  line-height: 1.5;
}
.features-list {
  margin-bottom: 28px;
}
.feature-item {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 0;
  font-size: 15px;
  border-bottom: 1px solid var(--color-border);
}
.feature-item:last-child {
  border-bottom: none;
}
.plans {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
  margin-bottom: 20px;
}
.plan-card {
  position: relative;
  background: var(--color-card-bg);
  border: 2px solid var(--color-border);
  border-radius: 16px;
  padding: 20px 12px;
  text-align: center;
  cursor: pointer;
  transition: border-color 0.2s, box-shadow 0.2s;
}
.plan-card.selected {
  border-color: var(--color-primary);
  box-shadow: 0 0 0 1px var(--color-primary);
}
.plan-save {
  position: absolute;
  top: -10px;
  left: 50%;
  transform: translateX(-50%);
  background: #e65100;
  color: white;
  font-size: 10px;
  font-weight: 700;
  padding: 2px 10px;
  border-radius: 8px;
  white-space: nowrap;
  text-transform: uppercase;
}
.plan-name {
  font-size: 13px;
  font-weight: 600;
  color: var(--color-text-secondary);
  margin-bottom: 8px;
}
.plan-price {
  font-size: 32px;
  font-weight: 900;
  color: var(--color-text);
  line-height: 1;
}
.plan-period {
  font-size: 13px;
  color: var(--color-text-secondary);
  margin-top: 4px;
}
.plan-monthly {
  font-size: 12px;
  color: var(--color-primary);
  margin-top: 6px;
  font-weight: 600;
}
.trial-note {
  text-align: center;
  font-size: 14px;
  font-weight: 600;
  color: var(--color-primary);
  margin-bottom: 16px;
  padding: 10px 16px;
  background: var(--color-primary-alpha);
  border-radius: 10px;
}
.subscribe-btn {
  width: 100%;
  padding: 16px;
  background: linear-gradient(135deg, #2e7d32, #43a047);
  color: white;
  border: none;
  border-radius: 14px;
  font-size: 17px;
  font-weight: 700;
  cursor: pointer;
  transition: opacity 0.2s;
}
.subscribe-btn:disabled {
  opacity: 0.6;
}
.restore-btn {
  width: 100%;
  padding: 12px;
  background: none;
  border: none;
  color: var(--color-text-secondary);
  font-size: 14px;
  cursor: pointer;
  margin-top: 8px;
}
.error-msg {
  text-align: center;
  color: #d32f2f;
  font-size: 14px;
  margin-top: 8px;
}
.legal {
  text-align: center;
  font-size: 11px;
  color: var(--color-text-secondary);
  margin-top: 20px;
  line-height: 1.5;
  opacity: 0.7;
}
</style>
