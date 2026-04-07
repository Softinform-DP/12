import { describe, it, expect, beforeEach } from 'vitest';
import { MemoryStorageAdapter } from '../../data/adapters/MemoryStorageAdapter';
import { container } from '../../services/Container';

let paywall: typeof import('../../services/Paywall').paywall;

describe('PaywallService', () => {
  let storage: MemoryStorageAdapter;

  beforeEach(async () => {
    storage = new MemoryStorageAdapter();
    container.setStorage(storage);
    const mod = await import('../../services/Paywall');
    paywall = mod.paywall;
    (paywall as any)._loaded = false;
    (paywall as any)._tier.value = 'free';
    (paywall as any)._trialStartedAt.value = null;
  });

  describe('load() — corrupted data resilience', () => {
    // New behavior: corrupted/invalid state means "no history" → start trial.
    // This is correct because we should never punish users for data corruption.
    it('starts trial on corrupted JSON', async () => {
      await storage.set('subscription', 'not-json!!!');
      await paywall.load();
      expect(paywall.isTrial.value).toBe(true);
    });

    it('starts trial on JSON number', async () => {
      await storage.set('subscription', '42');
      await paywall.load();
      expect(paywall.isTrial.value).toBe(true);
    });

    it('starts trial on JSON array', async () => {
      await storage.set('subscription', '[]');
      await paywall.load();
      expect(paywall.isTrial.value).toBe(true);
    });

    it('starts trial on invalid tier value (no trialStartedAt)', async () => {
      await storage.set('subscription', JSON.stringify({ tier: 'mega', expiresAt: null, purchaseToken: null, trialStartedAt: null }));
      await paywall.load();
      expect(paywall.isTrial.value).toBe(true);
    });

    it('starts trial on null value in storage', async () => {
      await storage.set('subscription', 'null');
      await paywall.load();
      expect(paywall.isTrial.value).toBe(true);
    });
  });

  describe('load() — valid states', () => {
    it('starts trial when state has tier=free but no trialStartedAt (new user)', async () => {
      // {tier:'free', trialStartedAt:null} means user never had trial → give them one
      await storage.set('subscription', JSON.stringify({ tier: 'free', expiresAt: null, purchaseToken: null, trialStartedAt: null }));
      await paywall.load();
      expect(paywall.isTrial.value).toBe(true);
    });

    it('keeps free when state has tier=free with trialStartedAt (trial was used)', async () => {
      await storage.set('subscription', JSON.stringify({ tier: 'free', expiresAt: null, purchaseToken: null, trialStartedAt: '2020-01-01T00:00:00Z' }));
      await paywall.load();
      expect(paywall.isFree.value).toBe(true);
      expect(paywall.isPro.value).toBe(false);
    });

    it('loads pro tier with valid expiry', async () => {
      const future = new Date();
      future.setFullYear(future.getFullYear() + 1);
      await storage.set('subscription', JSON.stringify({
        tier: 'pro',
        expiresAt: future.toISOString(),
        purchaseToken: 'token',
        trialStartedAt: null,
      }));
      await paywall.load();
      expect(paywall.isPro.value).toBe(true);
    });

    it('resets expired pro to free', async () => {
      const past = new Date('2020-01-01');
      await storage.set('subscription', JSON.stringify({
        tier: 'pro',
        expiresAt: past.toISOString(),
        purchaseToken: 'token',
        trialStartedAt: null,
      }));
      await paywall.load();
      expect(paywall.isFree.value).toBe(true);
    });

    it('starts trial on empty storage (first launch)', async () => {
      await paywall.load();
      expect(paywall.isTrial.value).toBe(true);
      expect(paywall.isPro.value).toBe(true);
      expect(paywall.trialDaysLeft.value).toBeGreaterThan(0);
    });

    it('loads active trial', async () => {
      const now = new Date().toISOString();
      await storage.set('subscription', JSON.stringify({
        tier: 'trial',
        expiresAt: null,
        purchaseToken: null,
        trialStartedAt: now,
      }));
      await paywall.load();
      expect(paywall.isTrial.value).toBe(true);
      expect(paywall.isPro.value).toBe(true);
      expect(paywall.trialDaysLeft.value).toBe(30);
    });

    it('expires trial after 30 days', async () => {
      const past = new Date();
      past.setDate(past.getDate() - 31);
      await storage.set('subscription', JSON.stringify({
        tier: 'trial',
        expiresAt: null,
        purchaseToken: null,
        trialStartedAt: past.toISOString(),
      }));
      await paywall.load();
      expect(paywall.isFree.value).toBe(true);
      expect(paywall.isTrial.value).toBe(false);
    });
  });

  describe('feature gates', () => {
    beforeEach(async () => {
      await storage.set('subscription', JSON.stringify({ tier: 'free', expiresAt: null, purchaseToken: null, trialStartedAt: '2020-01-01' }));
      (paywall as any)._loaded = false;
      await paywall.load();
    });

    it('free: canAddElevator limited to 1', () => {
      expect(paywall.canAddElevator(0)).toBe(true);
      expect(paywall.canAddElevator(1)).toBe(false);
    });

    it('free: canViewHistory limited to 10', () => {
      expect(paywall.canViewHistory(9)).toBe(true);
      expect(paywall.canViewHistory(10)).toBe(false);
    });

    it('free: canAddLedgerOperation is false', () => {
      expect(paywall.canAddLedgerOperation()).toBe(false);
    });

    it('free: canExport is false', () => {
      expect(paywall.canExport()).toBe(false);
    });

    it('trial: all features unlocked', async () => {
      (paywall as any)._tier.value = 'trial';
      (paywall as any)._trialStartedAt.value = new Date().toISOString();
      expect(paywall.canAddElevator(100)).toBe(true);
      expect(paywall.canViewHistory(100)).toBe(true);
      expect(paywall.canAddLedgerOperation()).toBe(true);
      expect(paywall.canExport()).toBe(true);
    });

    it('pro: all features unlocked', async () => {
      (paywall as any)._tier.value = 'pro';
      expect(paywall.canAddElevator(100)).toBe(true);
      expect(paywall.canViewHistory(100)).toBe(true);
      expect(paywall.canAddLedgerOperation()).toBe(true);
      expect(paywall.canExport()).toBe(true);
    });
  });

  describe('trial management', () => {
    it('startTrial only works once', async () => {
      const first = await paywall.startTrial();
      expect(first).toBe(true);
      expect(paywall.isTrial.value).toBe(true);

      const second = await paywall.startTrial();
      expect(second).toBe(false);
    });

    it('trialUsed returns true after trial started', async () => {
      expect(paywall.trialUsed).toBe(false);
      await paywall.startTrial();
      expect(paywall.trialUsed).toBe(true);
    });
  });

  describe('restore() — fallback (no RevenueCat)', () => {
    it('handles corrupted JSON gracefully', async () => {
      await storage.set('subscription', '{broken');
      const result = await paywall.restore();
      expect(result).toBe(false);
    });

    it('returns false for expired subscription', async () => {
      await storage.set('subscription', JSON.stringify({
        tier: 'pro',
        expiresAt: '2020-01-01T00:00:00Z',
        purchaseToken: 'old',
        trialStartedAt: null,
      }));
      const result = await paywall.restore();
      expect(result).toBe(false);
    });

    it('restores valid pro subscription', async () => {
      const future = new Date();
      future.setFullYear(future.getFullYear() + 1);
      await storage.set('subscription', JSON.stringify({
        tier: 'pro',
        expiresAt: future.toISOString(),
        purchaseToken: 'valid',
        trialStartedAt: null,
      }));
      const result = await paywall.restore();
      expect(result).toBe(true);
      expect(paywall.isPro.value).toBe(true);
    });
  });
});
