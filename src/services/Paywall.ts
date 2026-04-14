import { ref, computed, type ComputedRef } from 'vue';
import { container } from './Container';

/**
 * Paywall service — manages freemium access via native in-app purchase APIs (StoreKit on iOS, Play Billing on Android).
 *
 * ARCHITECTURE PRINCIPLES:
 * 1. Local state is the source of truth for UI. App startup is INSTANT, never waits for store.
 * 2. Native plugin (@capgo/native-purchases) is loaded LAZILY — only when actually needed
 *    (subscribe screen, purchase, restore, scheduled background sync).
 * 3. Background sync runs at most once per 24h, never blocks UI, fully isolated from startup.
 * 4. Trial state is computed from `trialStartedAt` + current date, not from `tier` field
 *    (defensive against corrupted/legacy state).
 *
 * Tiers:
 * - free: 1 elevator, 10 history entries, no export
 * - trial: full access for 30 days from first launch
 * - pro: full access via active subscription
 *
 * Subscriptions (configured in App Store Connect / Play Console):
 * - graincheck_pro_monthly ($1/mo)
 * - graincheck_pro_yearly ($10/yr)
 */

const SETTINGS_KEY = 'subscription';
const FREE_ELEVATOR_LIMIT = 1;
const FREE_HISTORY_LIMIT = 10;
const TRIAL_DURATION_DAYS = 30;
const SYNC_INTERVAL_MS = 24 * 60 * 60 * 1000; // 24h
const PLUGIN_TIMEOUT_MS = 5000;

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
  lastSyncAt: string | null;
}

/**
 * Lazy load the native purchases plugin.
 * Only called when actually needed (purchase, restore, scheduled sync).
 * Returns null on web or if the plugin fails to load.
 */
async function getNativePurchases() {
  try {
    const { Capacitor } = await import('@capacitor/core');
    if (!Capacitor.isNativePlatform()) return null;
    const mod = await import('@capgo/native-purchases');
    return mod.NativePurchases;
  } catch {
    return null;
  }
}

/**
 * Wrap a promise with a timeout. If the promise doesn't resolve within `ms`, returns `fallback`.
 * Used for all native plugin calls to prevent hangs.
 */
function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((resolve) => setTimeout(() => resolve(fallback), ms)),
  ]);
}

class PaywallService {
  private _tier = ref<SubscriptionTier>('free');
  private _trialStartedAt = ref<string | null>(null);
  private _lastSyncAt: string | null = null;
  private _expiresAt: string | null = null;
  private _purchaseToken: string | null = null;
  private _loaded = false;

  /** Has full access (pro subscription or active trial) */
  readonly isPro: ComputedRef<boolean> = computed(() =>
    this._tier.value === 'pro' || this._tier.value === 'trial'
  );
  readonly isFree: ComputedRef<boolean> = computed(() => this._tier.value === 'free');
  readonly isTrial: ComputedRef<boolean> = computed(() => this._tier.value === 'trial');

  /**
   * Days remaining in trial (0 if not on trial).
   * Calendar-based: decrements by 1 each calendar day,
   * regardless of what time of day the trial started.
   */
  readonly trialDaysLeft: ComputedRef<number> = computed(() => {
    if (this._tier.value !== 'trial' || !this._trialStartedAt.value) return 0;
    const start = new Date(this._trialStartedAt.value);
    const today = new Date();
    // Strip time, compare only date components
    const startDay = new Date(start.getFullYear(), start.getMonth(), start.getDate()).getTime();
    const todayDay = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
    const daysElapsed = Math.floor((todayDay - startDay) / 86400000);
    return Math.max(0, TRIAL_DURATION_DAYS - daysElapsed);
  });

  get tier() { return this._tier; }

  /**
   * Load paywall state from local storage.
   * INSTANT — never waits for native plugin or network.
   * Schedules a background sync if needed (no await).
   */
  async load(): Promise<void> {
    if (this._loaded) return;

    // Read local state (best-effort, never throws)
    const localState = await this.readLocalState();

    // Apply state immediately based on stored data
    await this.applyLocalState(localState);

    this._loaded = true;

    // Schedule background sync (fire-and-forget, never blocks)
    this.scheduleBackgroundSync();
  }

  /** Read local state from storage. Returns null if missing/corrupted. */
  private async readLocalState(): Promise<SubscriptionState | null> {
    try {
      const raw = await container.storage.get(SETTINGS_KEY);
      if (!raw || raw === 'null') return null;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
      return parsed as SubscriptionState;
    } catch {
      return null;
    }
  }

  /**
   * Apply local state to in-memory tier.
   * Single source of truth: trialStartedAt + dates. Never trusts the `tier` field blindly.
   */
  private async applyLocalState(state: SubscriptionState | null): Promise<void> {
    // Restore metadata
    this._lastSyncAt = state?.lastSyncAt ?? null;
    this._expiresAt = state?.expiresAt ?? null;
    this._purchaseToken = state?.purchaseToken ?? null;

    // Active Pro subscription (cached from previous sync)
    if (state?.tier === 'pro' && state.expiresAt && new Date(state.expiresAt) >= new Date()) {
      this._tier.value = 'pro';
      this._trialStartedAt.value = state.trialStartedAt ?? null;
      return;
    }

    // Pro expired — user already had paid access, don't restart trial
    if (state?.tier === 'pro') {
      this._tier.value = 'free';
      this._trialStartedAt.value = state.trialStartedAt ?? null;
      await this.persist();
      return;
    }

    // Trial history exists — compute current state from date
    if (state?.trialStartedAt) {
      this._trialStartedAt.value = state.trialStartedAt;
      const start = new Date(state.trialStartedAt);
      const end = new Date(start.getTime() + TRIAL_DURATION_DAYS * 86400000);
      this._tier.value = end >= new Date() ? 'trial' : 'free';
      await this.persist();
      return;
    }

    // No history at all → start fresh trial
    // (handles: clean install, pre-paywall backup, corrupted state)
    await this.startTrial();
  }

  /**
   * Background sync with native store.
   * Runs at most once per 24h. Fire-and-forget, fully isolated from UI.
   */
  private scheduleBackgroundSync(): void {
    // Skip if synced recently
    if (this._lastSyncAt) {
      const lastSync = new Date(this._lastSyncAt).getTime();
      if (Date.now() - lastSync < SYNC_INTERVAL_MS) return;
    }

    // Run after a short delay to not compete with app startup
    setTimeout(() => {
      this.syncWithStore().catch(() => { /* never throw from background */ });
    }, 2000);
  }

  /**
   * Sync subscription status with native store.
   * Used for: background sync, manual restore, post-purchase verification.
   * All native plugin calls are wrapped in timeouts.
   */
  async syncWithStore(): Promise<boolean> {
    const plugin = await withTimeout(getNativePurchases(), PLUGIN_TIMEOUT_MS, null);
    if (!plugin) return false;

    try {
      const result = await withTimeout(
        plugin.getActiveSubscriptions(),
        PLUGIN_TIMEOUT_MS,
        { activeSubscriptions: [] as any[] }
      );

      this._lastSyncAt = new Date().toISOString();

      if (result.activeSubscriptions && result.activeSubscriptions.length > 0) {
        const sub = result.activeSubscriptions[0];
        this._tier.value = 'pro';
        this._expiresAt = sub.expiryDate || null;
        this._purchaseToken = sub.productId || null;
        await this.persist();
        return true;
      }

      // No active subscription found in store
      // If we previously thought user was Pro, downgrade based on local trial state
      if (this._tier.value === 'pro') {
        const hasActiveTrial = this._trialStartedAt.value &&
          new Date(this._trialStartedAt.value).getTime() + TRIAL_DURATION_DAYS * 86400000 >= Date.now();
        this._tier.value = hasActiveTrial ? 'trial' : 'free';
        this._expiresAt = null;
        this._purchaseToken = null;
      }
      await this.persist();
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
    await this.persist();
    return true;
  }

  /**
   * Get available subscription products from the store.
   * Lazy-loads the plugin only when this is called (e.g., from SubscribeView).
   */
  async getProducts(): Promise<any[] | null> {
    const plugin = await withTimeout(getNativePurchases(), PLUGIN_TIMEOUT_MS, null);
    if (!plugin) return null;
    try {
      const result = await withTimeout(
        plugin.getProducts({ productIds: [PRODUCT_IDS.monthly, PRODUCT_IDS.yearly] }),
        PLUGIN_TIMEOUT_MS,
        { products: null }
      );
      return result.products || null;
    } catch {
      return null;
    }
  }

  /** Purchase a subscription by product ID. */
  async purchase(productId: string): Promise<boolean> {
    let isNative = false;
    try {
      const { Capacitor } = await import('@capacitor/core');
      isNative = Capacitor.isNativePlatform();
    } catch { /* not capacitor */ }

    if (!isNative) return this.stubPurchase();

    const plugin = await getNativePurchases();
    if (!plugin) {
      throw new Error('Native purchases plugin failed to load');
    }

    // Wrap in 60s timeout — if user doesn't have sandbox tester logged in,
    // or StoreKit/Play Billing hangs for any reason, we don't want the
    // Subscribe button to be stuck on "..." forever.
    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('Purchase timed out — no response from store')), 60000)
    );
    const result = await Promise.race([
      plugin.purchaseProduct({ productId }),
      timeoutPromise,
    ]);

    if (result && result.transactionId) {
      this._tier.value = 'pro';
      this._purchaseToken = result.transactionId;
      this._lastSyncAt = new Date().toISOString();
      await this.persist();
      return true;
    }
    return false;
  }

  /**
   * Restore purchases — REQUIRED by Apple App Store.
   * Forces a fresh sync with the store.
   */
  async restore(): Promise<boolean> {
    const plugin = await withTimeout(getNativePurchases(), PLUGIN_TIMEOUT_MS, null);
    if (!plugin) {
      // Fallback: check local storage
      const state = await this.readLocalState();
      if (state?.tier === 'pro' && state.expiresAt && new Date(state.expiresAt) > new Date()) {
        this._tier.value = 'pro';
        return true;
      }
      return false;
    }
    try {
      const result = await withTimeout(
        plugin.restorePurchases(),
        PLUGIN_TIMEOUT_MS,
        { activeSubscriptions: [] as any[] }
      );
      this._lastSyncAt = new Date().toISOString();
      if (result.activeSubscriptions && result.activeSubscriptions.length > 0) {
        const sub = result.activeSubscriptions[0];
        this._tier.value = 'pro';
        this._expiresAt = sub.expiryDate || null;
        this._purchaseToken = sub.productId || null;
        await this.persist();
        return true;
      }
      await this.persist();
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
    this._expiresAt = expiresAt.toISOString();
    this._purchaseToken = 'dev-stub';
    await this.persist();
    return true;
  }

  /** Persist current in-memory state to storage. */
  private async persist(): Promise<void> {
    await container.storage.set(SETTINGS_KEY, JSON.stringify({
      tier: this._tier.value,
      expiresAt: this._expiresAt,
      purchaseToken: this._purchaseToken,
      trialStartedAt: this._trialStartedAt.value,
      lastSyncAt: this._lastSyncAt,
    } satisfies SubscriptionState));
  }
}

export const paywall = new PaywallService();
