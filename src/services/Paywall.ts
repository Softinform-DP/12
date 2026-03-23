import { ref, computed, type ComputedRef } from 'vue';
import { container } from './Container';

/**
 * Paywall service — manages freemium access.
 *
 * Free tier: calculator + 1 elevator profile
 * Pro tier: unlimited profiles + history + export
 *
 * Integration points:
 * - Google Play Billing: @anthropic-user needs to add capacitor-community/in-app-purchases
 * - Apple StoreKit: same plugin handles both
 *
 * Current implementation: local flag-based (for MVP testing).
 * Production: replace isPro check with actual subscription status from store.
 */

const SETTINGS_KEY = 'subscription';
const FREE_ELEVATOR_LIMIT = 100;
const FREE_HISTORY_LIMIT = 1000;
const FREE_LEDGER_LIMIT = 1000;

export type SubscriptionTier = 'free' | 'pro' | 'trial';

interface SubscriptionState {
  tier: SubscriptionTier;
  expiresAt: string | null;
  purchaseToken: string | null;
  trialStartedAt: string | null;
}

const TRIAL_DURATION_DAYS = 30;

class PaywallService {
  private _tier = ref<SubscriptionTier>('free');
  private _trialStartedAt = ref<string | null>(null);
  private _loaded = false;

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

  async load(): Promise<void> {
    if (this._loaded) return;
    const raw = await container.storage.get(SETTINGS_KEY);
    if (raw) {
      try {
        const state = JSON.parse(raw) as SubscriptionState;
        if (!state || typeof state !== 'object' ||
            (state.tier !== 'free' && state.tier !== 'pro' && state.tier !== 'trial')) {
          this._tier.value = 'free';
          await this.save();
        } else if (state.tier === 'trial') {
          // Check trial expiry
          if (state.trialStartedAt) {
            const start = new Date(state.trialStartedAt);
            const end = new Date(start.getTime() + TRIAL_DURATION_DAYS * 86400000);
            if (end < new Date()) {
              // Trial expired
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
        } else if (state.expiresAt && new Date(state.expiresAt) < new Date()) {
          this._tier.value = 'free';
          await this.save();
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

  /**
   * Check if a feature is available in the current tier.
   */
  canAddElevator(currentCount: number): boolean {
    if (this.isPro.value) return true;
    return currentCount < FREE_ELEVATOR_LIMIT;
  }

  canViewHistory(currentCount: number): boolean {
    if (this.isPro.value) return true;
    return currentCount < FREE_HISTORY_LIMIT;
  }

  canAddLedgerOperation(currentCount: number): boolean {
    if (this.isPro.value) return true;
    return currentCount < FREE_LEDGER_LIMIT;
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
    if (this._trialStartedAt.value) return false; // already used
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
   * Initiate purchase flow.
   * TODO: Replace with actual IAP implementation:
   *
   * import { InAppPurchases } from '@anthropic-user/capacitor-in-app-purchases';
   *
   * async purchase(productId: string): Promise<boolean> {
   *   const { transactionId } = await InAppPurchases.purchase({ productId });
   *   // Verify receipt server-side if needed
   *   this._tier.value = 'pro';
   *   await this.save();
   *   return true;
   * }
   *
   * Product IDs:
   * - com.graincheck.app.pro_monthly ($0.99/mo)
   * - com.graincheck.app.pro_yearly ($9.99/yr)
   */
  async purchase(): Promise<boolean> {
    // MVP stub: immediately unlock pro
    this._tier.value = 'pro';
    const expiresAt = new Date();
    expiresAt.setFullYear(expiresAt.getFullYear() + 1);
    await container.storage.set(SETTINGS_KEY, JSON.stringify({
      tier: 'pro',
      expiresAt: expiresAt.toISOString(),
      purchaseToken: 'mvp-stub',
      trialStartedAt: this._trialStartedAt.value,
    } satisfies SubscriptionState));
    return true;
  }

  /**
   * Restore purchases — REQUIRED by Apple App Store.
   * Must be accessible from Settings screen.
   */
  async restore(): Promise<boolean> {
    // TODO: InAppPurchases.restorePurchases()
    // For MVP: check if subscription exists in storage
    const raw = await container.storage.get(SETTINGS_KEY);
    if (raw) {
      try {
        const state = JSON.parse(raw) as SubscriptionState;
        if (state && typeof state === 'object' && state.tier === 'pro' &&
            state.expiresAt && new Date(state.expiresAt) > new Date()) {
          this._tier.value = 'pro';
          return true;
        }
      } catch {
        // Corrupted data — treat as no subscription
      }
    }
    return false;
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
