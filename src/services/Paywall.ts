import { ref, computed, type ComputedRef } from 'vue';
import { container } from './Container';

/**
 * Paywall service — manages freemium access via RevenueCat.
 *
 * Free tier: calculator (1 elevator, 10 history), culture prices (1 elevator)
 * Pro tier: unlimited elevators, full history, ledger, export, analytics
 *
 * Subscriptions:
 * - graincheck_pro_monthly ($1/mo)
 * - graincheck_pro_yearly ($10/yr)
 */

const SETTINGS_KEY = 'subscription';
const FREE_ELEVATOR_LIMIT = 1;
const FREE_HISTORY_LIMIT = 10;

export const PRODUCT_IDS = {
  monthly: 'graincheck_pro_monthly',
  yearly: 'graincheck_pro_yearly',
} as const;

export type SubscriptionTier = 'free' | 'pro' | 'trial';

interface SubscriptionState {
  tier: SubscriptionTier;
  expiresAt: string | null;
  purchaseToken: string | null;
  trialStartedAt: string | null;
}

const TRIAL_DURATION_DAYS = 30;

/** Check if RevenueCat SDK is available (native platform only) */
async function getRevenueCat() {
  try {
    // Only attempt on native platforms
    const { Capacitor } = await import('@capacitor/core');
    if (!Capacitor.isNativePlatform()) return null;
    const mod = await import('@revenuecat/purchases-capacitor');
    return mod.Purchases;
  } catch {
    return null;
  }
}

class PaywallService {
  private _tier = ref<SubscriptionTier>('free');
  private _trialStartedAt = ref<string | null>(null);
  private _loaded = false;
  private _rcInitialized = false;

  /** Has full access (pro subscription or active trial) */
  readonly isPro: ComputedRef<boolean> = computed(() =>
    this._tier.value === 'pro' || this._tier.value === 'trial'
  );
  readonly isFree: ComputedRef<boolean> = computed(() => this._tier.value === 'free');
  readonly isTrial: ComputedRef<boolean> = computed(() => this._tier.value === 'trial');

  /** Days remaining in trial (0 if not on trial) */
  readonly trialDaysLeft: ComputedRef<number> = computed(() => {
    if (this._tier.value !== 'trial' || !this._trialStartedAt.value) return 0;
    const start = new Date(this._trialStartedAt.value);
    const end = new Date(start.getTime() + TRIAL_DURATION_DAYS * 86400000);
    const left = Math.ceil((end.getTime() - Date.now()) / 86400000);
    return Math.max(0, left);
  });

  get tier() { return this._tier; }

  /** Initialize RevenueCat SDK */
  private async initRevenueCat(): Promise<void> {
    if (this._rcInitialized) return;
    const RC = await getRevenueCat();
    if (!RC) return;
    try {
      await RC.configure({
        apiKey: '__REVENUECAT_API_KEY__', // Replace with actual key from RevenueCat dashboard
      });
      this._rcInitialized = true;
    } catch {
      // Not on native platform or SDK unavailable
    }
  }

  async load(): Promise<void> {
    if (this._loaded) return;

    // Try to sync with RevenueCat first
    await this.initRevenueCat();
    const synced = await this.syncWithStore();
    if (synced) {
      this._loaded = true;
      return;
    }

    // Fallback to local state
    const raw = await container.storage.get(SETTINGS_KEY);
    if (raw) {
      try {
        const state = JSON.parse(raw) as SubscriptionState;
        if (!state || typeof state !== 'object' ||
            (state.tier !== 'free' && state.tier !== 'pro' && state.tier !== 'trial')) {
          this._tier.value = 'free';
          await this.save();
        } else if (state.tier === 'trial') {
          if (state.trialStartedAt) {
            const start = new Date(state.trialStartedAt);
            const end = new Date(start.getTime() + TRIAL_DURATION_DAYS * 86400000);
            if (end < new Date()) {
              this._tier.value = 'free';
              this._trialStartedAt.value = state.trialStartedAt;
              await this.save();
            } else {
              this._tier.value = 'trial';
              this._trialStartedAt.value = state.trialStartedAt;
            }
          } else {
            this._tier.value = 'free';
            await this.save();
          }
        } else if (state.tier === 'pro') {
          // For pro, always verify with store if possible
          if (state.expiresAt && new Date(state.expiresAt) < new Date()) {
            this._tier.value = 'free';
            await this.save();
          } else {
            this._tier.value = state.tier;
          }
        } else {
          this._tier.value = state.tier;
        }
      } catch {
        this._tier.value = 'free';
        await this.save();
      }
    } else {
      // First launch — start trial automatically
      await this.startTrial();
    }
    this._loaded = true;
  }

  /** Sync subscription status with RevenueCat */
  private async syncWithStore(): Promise<boolean> {
    const RC = await getRevenueCat();
    if (!RC || !this._rcInitialized) return false;
    try {
      const { customerInfo } = await RC.getCustomerInfo();
      const entitlement = customerInfo.entitlements.active['pro'];
      if (entitlement) {
        this._tier.value = 'pro';
        await container.storage.set(SETTINGS_KEY, JSON.stringify({
          tier: 'pro',
          expiresAt: entitlement.expirationDate,
          purchaseToken: entitlement.productIdentifier,
          trialStartedAt: this._trialStartedAt.value,
        } satisfies SubscriptionState));
        return true;
      }
      // No active entitlement — check local trial state
      return false;
    } catch {
      return false;
    }
  }

  canAddElevator(currentCount: number): boolean {
    if (this.isPro.value) return true;
    return currentCount < FREE_ELEVATOR_LIMIT;
  }

  canViewHistory(currentCount: number): boolean {
    if (this.isPro.value) return true;
    return currentCount < FREE_HISTORY_LIMIT;
  }

  canAddLedgerOperation(): boolean {
    return this.isPro.value;
  }

  canExport(): boolean {
    return this.isPro.value;
  }

  /** Has trial already been used (even if expired) */
  get trialUsed(): boolean {
    return this._trialStartedAt.value !== null;
  }

  /** Start a free trial (only if never started before) */
  async startTrial(): Promise<boolean> {
    if (this._trialStartedAt.value) return false;
    const now = new Date().toISOString();
    this._tier.value = 'trial';
    this._trialStartedAt.value = now;
    await container.storage.set(SETTINGS_KEY, JSON.stringify({
      tier: 'trial',
      expiresAt: null,
      purchaseToken: null,
      trialStartedAt: now,
    } satisfies SubscriptionState));
    return true;
  }

  /**
   * Get available subscription packages from RevenueCat.
   * Returns null if not on native platform.
   */
  async getPackages(): Promise<{ monthly: any; yearly: any } | null> {
    const RC = await getRevenueCat();
    if (!RC || !this._rcInitialized) return null;
    try {
      const { offerings } = await RC.getOfferings();
      const current = offerings.current;
      if (!current) return null;
      return {
        monthly: current.monthly,
        yearly: current.annual,
      };
    } catch {
      return null;
    }
  }

  /**
   * Purchase a subscription package.
   */
  async purchase(packageToPurchase: any): Promise<boolean> {
    const RC = await getRevenueCat();
    if (!RC || !this._rcInitialized) {
      // Fallback for dev/web: stub purchase
      return this.stubPurchase();
    }
    try {
      const { customerInfo } = await RC.purchasePackage({ aPackage: packageToPurchase });
      const entitlement = customerInfo.entitlements.active['pro'];
      if (entitlement) {
        this._tier.value = 'pro';
        await container.storage.set(SETTINGS_KEY, JSON.stringify({
          tier: 'pro',
          expiresAt: entitlement.expirationDate,
          purchaseToken: entitlement.productIdentifier,
          trialStartedAt: this._trialStartedAt.value,
        } satisfies SubscriptionState));
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }

  /**
   * Restore purchases — REQUIRED by Apple App Store.
   */
  async restore(): Promise<boolean> {
    const RC = await getRevenueCat();
    if (!RC || !this._rcInitialized) {
      // Fallback: check local storage
      const raw = await container.storage.get(SETTINGS_KEY);
      if (raw) {
        try {
          const state = JSON.parse(raw) as SubscriptionState;
          if (state?.tier === 'pro' && state.expiresAt && new Date(state.expiresAt) > new Date()) {
            this._tier.value = 'pro';
            return true;
          }
        } catch { /* ignore */ }
      }
      return false;
    }
    try {
      const { customerInfo } = await RC.restorePurchases();
      const entitlement = customerInfo.entitlements.active['pro'];
      if (entitlement) {
        this._tier.value = 'pro';
        await container.storage.set(SETTINGS_KEY, JSON.stringify({
          tier: 'pro',
          expiresAt: entitlement.expirationDate,
          purchaseToken: entitlement.productIdentifier,
          trialStartedAt: this._trialStartedAt.value,
        } satisfies SubscriptionState));
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }

  /** Dev/web stub: immediately unlock pro for 1 year */
  private async stubPurchase(): Promise<boolean> {
    this._tier.value = 'pro';
    const expiresAt = new Date();
    expiresAt.setFullYear(expiresAt.getFullYear() + 1);
    await container.storage.set(SETTINGS_KEY, JSON.stringify({
      tier: 'pro',
      expiresAt: expiresAt.toISOString(),
      purchaseToken: 'dev-stub',
      trialStartedAt: this._trialStartedAt.value,
    } satisfies SubscriptionState));
    return true;
  }

  private async save(): Promise<void> {
    await container.storage.set(SETTINGS_KEY, JSON.stringify({
      tier: this._tier.value,
      expiresAt: null,
      purchaseToken: null,
      trialStartedAt: this._trialStartedAt.value,
    } satisfies SubscriptionState));
  }
}

export const paywall = new PaywallService();
