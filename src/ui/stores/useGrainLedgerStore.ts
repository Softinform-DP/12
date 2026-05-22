import { defineStore } from 'pinia';
import { ref, computed } from 'vue';
import { container } from '../../services/Container';
import { useSettingsStore } from './useSettingsStore';
import { calculateCumulativeStorageCost, type StorageCostOperation } from '../../services/CumulativeStorageService';
import type { GrainOperation } from '../../domain/interfaces/types';

export interface GrainBalance {
  elevatorId: string;
  elevatorName: string;
  cultureName: string;
  /** Total physical weight received */
  totalPhysical: number;
  /** Total credited weight received */
  totalCredited: number;
  /** Total weight dispatched */
  totalDispatched: number;
  /** Total adjustments */
  totalAdjustment: number;
  /** Current balance (credited received - dispatched + adjustments) */
  balance: number;
  /** Total value of current balance */
  totalValue: number;
  /** Weighted average price per credited tonne */
  avgPricePerTonne: number;
  /** Archive period boundaries (only for archived balances) */
  periodFrom?: string;
  periodTo?: string;
}

export const useGrainLedgerStore = defineStore('grainLedger', () => {
  const operations = ref<GrainOperation[]>([]);
  /** key → sorted array of cutoff ISO dates (each cutoff creates a separate archive period) */
  const archivedKeys = ref<Map<string, string[]>>(new Map());
  const loading = ref(false);

  async function load() {
    loading.value = true;
    try {
      const [ops, keys] = await Promise.all([
        container.grainLedgerRepository.findAll(),
        container.grainLedgerRepository.getArchivedKeys(),
      ]);
      operations.value = ops;
      archivedKeys.value = keys;
    } catch {
      operations.value = [];
      archivedKeys.value = new Map<string, string[]>();
    } finally {
      loading.value = false;
    }
  }

  // ─── Optimistic UI helpers (Task #10/5) ─────────────────────────
  // Pattern (verified May 2026 — Vue School / murtazaweb):
  //   1. Push to local state with temp id immediately (UI updates instantly).
  //   2. Await repository.save in background.
  //   3. On success — swap temp item with real one (real id from repo).
  //   4. On failure — remove temp + return null (caller shows error toast).
  // For localStorage backend this is mostly cosmetic (storage rarely fails),
  // but on Capacitor with Preferences plugin it can shave 50-200ms of perceived lag.
  function makeTempId(): string {
    return `temp-${crypto.randomUUID()}`;
  }

  async function addOptimistic(
    data: Omit<GrainOperation, 'id' | 'createdAt' | 'type'>,
    type: 'receipt' | 'dispatch' | 'adjustment',
  ): Promise<GrainOperation | null> {
    const tempOp: GrainOperation = {
      ...data,
      id: makeTempId(),
      type,
      createdAt: new Date().toISOString(),
    };
    operations.value.push(tempOp);
    try {
      const real = await container.grainLedgerRepository.save({ ...data, type });
      const idx = operations.value.findIndex(o => o.id === tempOp.id);
      if (idx !== -1) operations.value[idx] = real;
      return real;
    } catch {
      // Rollback — remove temp item.
      operations.value = operations.value.filter(o => o.id !== tempOp.id);
      return null;
    }
  }

  function addReceipt(data: Omit<GrainOperation, 'id' | 'createdAt' | 'type'>): Promise<GrainOperation | null> {
    return addOptimistic(data, 'receipt');
  }

  function addDispatch(data: Omit<GrainOperation, 'id' | 'createdAt' | 'type'>): Promise<GrainOperation | null> {
    return addOptimistic(data, 'dispatch');
  }

  function addAdjustment(data: Omit<GrainOperation, 'id' | 'createdAt' | 'type'>): Promise<GrainOperation | null> {
    return addOptimistic(data, 'adjustment');
  }

  async function updateOperation(id: string, data: Partial<Omit<GrainOperation, 'id' | 'createdAt'>>): Promise<GrainOperation | null> {
    // Optimistic update — snapshot previous state for rollback.
    const idx = operations.value.findIndex(o => o.id === id);
    if (idx === -1) return null;
    const previous = operations.value[idx];
    operations.value[idx] = { ...previous, ...data };
    try {
      const updated = await container.grainLedgerRepository.update(id, data);
      if (updated) {
        operations.value[idx] = updated;
        return updated;
      }
      // Repo returned null — rollback to previous.
      operations.value[idx] = previous;
      return null;
    } catch {
      operations.value[idx] = previous;
      return null;
    }
  }

  async function remove(id: string): Promise<boolean> {
    // Optimistic delete — remove from list immediately, restore on failure.
    const idx = operations.value.findIndex(o => o.id === id);
    if (idx === -1) return false;
    const removed = operations.value[idx];
    operations.value.splice(idx, 1);
    try {
      const ok = await container.grainLedgerRepository.delete(id);
      if (!ok) {
        // Repo says no — put it back in original position.
        operations.value.splice(idx, 0, removed);
      }
      return ok;
    } catch {
      operations.value.splice(idx, 0, removed);
      return false;
    }
  }

  /**
   * Compute dispatch write-off PURCHASE price using FIFO or weighted average.
   * Returns price per credited tonne for the given elevator×culture.
   *
   * @deprecated (Task #I2) — use `getWriteOffSnapshot` instead. The new function
   * returns full cost basis (purchase + storage + services), respects the lock
   * mechanism from first dispatch (`valuationMethodUsed`), and provides
   * defensive shortfall detection. Kept for backward compat with edge-case tests.
   */
  function getWriteOffPrice(elevatorId: string, cultureName: string, dispatchWeight: number): number {
    const settings = useSettingsStore();
    const method = settings.valuationMethod;
    const key = `${elevatorId}::${cultureName}`;
    const cutoffs = archivedKeys.value.get(key);
    const lastCutoff = cutoffs && cutoffs.length > 0 ? cutoffs[cutoffs.length - 1] : null;
    const ops = operations.value
      .filter(o => o.elevatorId === elevatorId && o.cultureName === cultureName && (!lastCutoff || o.createdAt > lastCutoff))
      .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt));

    if (method === 'weighted_average') {
      return getWeightedAveragePrice(ops);
    }
    return getFifoPrice(ops, dispatchWeight);
  }

  /** Weighted average price across all remaining inventory */
  function getWeightedAveragePrice(ops: GrainOperation[]): number {
    let totalWeight = 0;
    let totalCost = 0;

    for (const op of ops) {
      if (op.type === 'receipt' && op.pricePerTonne && op.pricePerTonne > 0) {
        totalWeight += op.creditedWeight;
        totalCost += op.creditedWeight * op.pricePerTonne;
      } else if (op.type === 'dispatch') {
        // Reduce proportionally
        if (totalWeight > 0 && totalCost > 0) {
          const avgPrice = totalCost / totalWeight;
          const w = Math.min(op.creditedWeight, totalWeight);
          totalWeight -= w;
          totalCost -= w * avgPrice;
        }
      } else if (op.type === 'adjustment') {
        totalWeight += op.creditedWeight; // can be negative
      }
    }

    if (totalWeight <= 0 || totalCost <= 0) return 0;
    return Math.round(totalCost / totalWeight * 100) / 100;
  }

  /** FIFO price for dispatching a given weight */
  function getFifoPrice(ops: GrainOperation[], dispatchWeight: number): number {
    // Build FIFO queue of receipt lots
    const lots: { weight: number; price: number }[] = [];
    for (const op of ops) {
      if (op.type === 'receipt' && op.pricePerTonne && op.pricePerTonne > 0) {
        lots.push({ weight: op.creditedWeight, price: op.pricePerTonne });
      } else if (op.type === 'dispatch') {
        // Consume from FIFO queue
        let remaining = op.creditedWeight;
        while (remaining > 0 && lots.length > 0) {
          const lot = lots[0];
          const consume = Math.min(remaining, lot.weight);
          lot.weight -= consume;
          remaining -= consume;
          if (lot.weight <= 0.0001) lots.shift();
        }
      }
    }

    // Now compute price for the new dispatch
    let remaining = dispatchWeight;
    let totalCost = 0;
    for (const lot of lots) {
      if (remaining <= 0) break;
      const consume = Math.min(remaining, lot.weight);
      totalCost += consume * lot.price;
      remaining -= consume;
    }

    const consumed = dispatchWeight - remaining;
    if (consumed <= 0) return 0;
    return Math.round(totalCost / consumed * 100) / 100;
  }

  // ─── Task #24 — getWriteOffSnapshot ────────────────────────────────
  // Returns a full cost-basis breakdown (purchase + storage + services per
  // credited tonne) for a proposed dispatch. Used by dispatch flow to freeze
  // realized margin into the GrainOperation record so it can be audited later.

  /** Weighted average of `serviceCostPerTonne` across remaining receipts.
   *  Returns RAW (unrounded) value — rounding is the caller's responsibility
   *  to avoid accumulated rounding drift (Task #R2).
   *
   *  Mixed-pool guard (Task #M2): if even one receipt is missing services data,
   *  we return 0. Matches `LedgerView.getCostAnalysis` semantics. */
  function getWeightedAverageServicesRaw(ops: GrainOperation[]): number {
    const receipts = ops.filter(o => o.type === 'receipt');
    if (receipts.length === 0) return 0;
    const allHaveServices = receipts.every(r => r.serviceCostPerTonne != null && r.serviceCostPerTonne > 0);
    if (!allHaveServices) return 0;

    let totalWeight = 0;
    let totalServiceCost = 0;
    for (const op of ops) {
      if (op.type === 'receipt') {
        totalWeight += op.creditedWeight;
        totalServiceCost += op.creditedWeight * (op.serviceCostPerTonne ?? 0);
      } else if (op.type === 'dispatch') {
        if (totalWeight > 0) {
          const avg = totalServiceCost / totalWeight;
          const w = Math.min(op.creditedWeight, totalWeight);
          totalWeight -= w;
          totalServiceCost -= w * avg;
        }
      } else if (op.type === 'adjustment') {
        totalWeight += op.creditedWeight; // negative possible
      }
    }
    if (totalWeight <= 0 || totalServiceCost <= 0) return 0;
    return totalServiceCost / totalWeight;
  }
  /** Rounded version for callers that need the per-tonne value directly (UI preview). */
  function getWeightedAverageServices(ops: GrainOperation[]): number {
    const raw = getWeightedAverageServicesRaw(ops);
    return Math.round(raw * 100) / 100;
  }

  /** RAW weighted-average purchase price (no rounding) — same as
   *  `getWeightedAveragePrice` but skips the final round.
   *  Used internally to avoid double-rounding when summing into cost basis (Task #R2). */
  function getWeightedAveragePriceRaw(ops: GrainOperation[]): number {
    let totalWeight = 0;
    let totalCost = 0;
    for (const op of ops) {
      if (op.type === 'receipt' && op.pricePerTonne && op.pricePerTonne > 0) {
        totalWeight += op.creditedWeight;
        totalCost += op.creditedWeight * op.pricePerTonne;
      } else if (op.type === 'dispatch') {
        if (totalWeight > 0 && totalCost > 0) {
          const avgPrice = totalCost / totalWeight;
          const w = Math.min(op.creditedWeight, totalWeight);
          totalWeight -= w;
          totalCost -= w * avgPrice;
        }
      } else if (op.type === 'adjustment') {
        totalWeight += op.creditedWeight;
      }
    }
    if (totalWeight <= 0 || totalCost <= 0) return 0;
    return totalCost / totalWeight;
  }

  /** FIFO breakdown: consume lots for the proposed dispatch.
   *  Returns RAW totals (no rounding) AND the actually-consumed weight,
   *  so callers can detect partial consumption (Task #R1) and avoid
   *  double-rounding when summing into cost basis (Task #R2).
   *
   *  Mixed-pool guard (Task #M2): if any receipt in the pool is missing services data,
   *  service costs from all lots = 0 (conservative, matches weighted approach). */
  function getFifoBreakdownRaw(
    ops: GrainOperation[],
    dispatchWeight: number,
  ): {
    totalCost: number;
    totalServiceCost: number;
    consumedWeight: number;
  } {
    const receipts = ops.filter(o => o.type === 'receipt');
    const allHaveServices = receipts.length > 0
      && receipts.every(r => r.serviceCostPerTonne != null && r.serviceCostPerTonne > 0);

    const lots: { weight: number; price: number; services: number }[] = [];
    for (const op of ops) {
      if (op.type === 'receipt' && op.pricePerTonne && op.pricePerTonne > 0) {
        lots.push({
          weight: op.creditedWeight,
          price: op.pricePerTonne,
          services: allHaveServices ? (op.serviceCostPerTonne ?? 0) : 0,
        });
      } else if (op.type === 'dispatch') {
        let remaining = op.creditedWeight;
        while (remaining > 0 && lots.length > 0) {
          const lot = lots[0];
          const consume = Math.min(remaining, lot.weight);
          lot.weight -= consume;
          remaining -= consume;
          if (lot.weight <= 0.0001) lots.shift();
        }
      }
    }

    let remaining = dispatchWeight;
    let totalCost = 0;
    let totalServiceCost = 0;
    for (const lot of lots) {
      if (remaining <= 0) break;
      const consume = Math.min(remaining, lot.weight);
      totalCost += consume * lot.price;
      totalServiceCost += consume * lot.services;
      remaining -= consume;
    }
    const consumedWeight = dispatchWeight - remaining;
    return { totalCost, totalServiceCost, consumedWeight };
  }

  /** Compute live pool balance from operations (sum receipt − dispatch ± adjustment).
   *  Used for R1 shortfall detection in `getWriteOffSnapshot`. */
  function computePoolBalance(ops: GrainOperation[]): number {
    let bal = 0;
    for (const op of ops) {
      if (op.type === 'receipt') bal += op.creditedWeight;
      else if (op.type === 'dispatch') bal -= op.creditedWeight;
      else if (op.type === 'adjustment') bal += op.creditedWeight;
    }
    return bal;
  }

  /** Task #28 — operations in the same pool that come chronologically AFTER `op`.
   *  Used to block edit/delete of non-final operations (changing them would
   *  invalidate FIFO ordering and cost-basis snapshots of later ops).
   *
   *  Ordering: date → createdAt → id. The `id` tiebreaker handles same-millisecond
   *  collisions (Task #T6.4 — rare in normal flow, possible at import / fast taps). */
  function getOpsAfter(op: GrainOperation): GrainOperation[] {
    return operations.value
      .filter(o => o.elevatorId === op.elevatorId
        && o.cultureName === op.cultureName
        && o.id !== op.id)
      .filter(o => {
        const dc = o.date.localeCompare(op.date);
        if (dc !== 0) return dc > 0;
        const cc = o.createdAt.localeCompare(op.createdAt);
        if (cc !== 0) return cc > 0;
        return o.id.localeCompare(op.id) > 0; // tiebreaker
      });
  }

  /** Task #28 helper — can the operation be deleted?
   *  Returns `{ ok: true }` if it's the chronologically-last operation in its pool,
   *  otherwise `{ ok: false, blockingCount: N }` where N is how many ops come after. */
  function canDeleteOperation(id: string): { ok: boolean; blockingCount: number } {
    const op = operations.value.find(o => o.id === id);
    if (!op) return { ok: false, blockingCount: 0 };
    const after = getOpsAfter(op);
    return { ok: after.length === 0, blockingCount: after.length };
  }

  /** Task #28 helper — can math-significant fields of the operation be edited?
   *  Same rule as delete: only allowed when no operations follow this one in the pool.
   *  Note-only edits are always permitted and don't need this check. */
  function canEditMathFields(id: string): { ok: boolean; blockingCount: number } {
    return canDeleteOperation(id); // same rule, separate name for caller clarity
  }

  /** Task #30 — count of (elevator × culture) pools locked to a specific valuation
   *  method via the first-dispatch lock. Used by SettingsView to decide whether to
   *  warn the user when they change `settings.valuationMethod`.
   *
   *  Returns `{ lockedCount, totalCount }`:
   *  - `totalCount` = how many distinct pools have ANY operations
   *  - `lockedCount` = how many of those have at least one dispatch with `valuationMethodUsed` set
   *  Legacy dispatches (no `valuationMethodUsed`) do NOT contribute to `lockedCount`. */
  function getValuationMethodLockStats(): { lockedCount: number; totalCount: number } {
    const pools = new Map<string, boolean>(); // pool key → hasLockedDispatch
    for (const op of operations.value) {
      const key = `${op.elevatorId}::${op.cultureName}`;
      const was = pools.get(key) ?? false;
      const isLocked = was || (op.type === 'dispatch' && !!op.valuationMethodUsed);
      pools.set(key, isLocked);
    }
    return {
      lockedCount: [...pools.values()].filter(v => v).length,
      totalCount: pools.size,
    };
  }

  /**
   * Compute a full cost-basis snapshot for a proposed dispatch.
   *
   * - Storage attribution: `(dispatchWeight / poolBalance) × totalAccumulatedStorage`,
   *   identical for both methods (decision from design round 3, note #4).
   * - Method: locked from the first existing dispatch in the pool
   *   (its `valuationMethodUsed`); if no prior dispatch — taken from
   *   `settings.valuationMethod` and used to seal this pool going forward.
   * - Purchase + services: FIFO consumes from oldest lots; weighted_average
   *   uses pool's current weighted average.
   *
   * Returns 0 across the board if pool is empty or invalid — callers must
   * still gate on `canDispatch` validation upstream.
   */
  function getWriteOffSnapshot(
    elevatorId: string,
    cultureName: string,
    dispatchWeight: number,
    storageRate: number,
    asOfDate?: string,
  ): {
    writeOffPurchasePerTonne: number;
    writeOffStoragePerTonne: number;
    writeOffServicesPerTonne: number;
    writeOffCostBasisTotal: number;
    method: 'fifo' | 'weighted_average';
    /** Actually consumed weight. For valid input == dispatchWeight; for invalid (shortfall) == available balance. Task #R1. */
    consumedWeight: number;
    /** True when caller requested more weight than pool has available. UI should validate upstream; this is a defensive flag. Task #R1. */
    hasShortfall: boolean;
  } {
    const settings = useSettingsStore();
    const key = `${elevatorId}::${cultureName}`;
    const cutoffs = archivedKeys.value.get(key);
    const lastCutoff = cutoffs && cutoffs.length > 0 ? cutoffs[cutoffs.length - 1] : null;

    const ops = operations.value
      .filter(o => o.elevatorId === elevatorId
        && o.cultureName === cultureName
        && (!lastCutoff || o.createdAt > lastCutoff))
      // Task #A5 — 3-level deterministic sort (date → createdAt → id),
      // consistent with `getOpsAfter`. Resolves same-millisecond ties.
      .sort((a, b) =>
        a.date.localeCompare(b.date)
        || a.createdAt.localeCompare(b.createdAt)
        || a.id.localeCompare(b.id));

    // Task #27 lock: read method from first existing dispatch in pool.
    // ops is sorted (date → createdAt → id), so .find returns the chronologically earliest.
    const firstDispatch = ops.find(o => o.type === 'dispatch' && o.valuationMethodUsed);
    const method: 'fifo' | 'weighted_average' =
      firstDispatch?.valuationMethodUsed ?? settings.valuationMethod;

    // Task #R1 — defensive shortfall detection.
    // We clamp the effective dispatch weight to actual pool balance so that
    // cost basis isn't inflated when callers pass invalid input (UI should
    // still validate, this is belt-and-suspenders).
    const poolBalance = computePoolBalance(ops);
    const effectiveWeight = Math.max(0, Math.min(dispatchWeight, poolBalance));
    const hasShortfall = dispatchWeight > poolBalance + 0.0001;

    // Empty pool / invalid weight → return zeros with shortfall flag.
    if (effectiveWeight <= 0) {
      return {
        writeOffPurchasePerTonne: 0,
        writeOffStoragePerTonne: 0,
        writeOffServicesPerTonne: 0,
        writeOffCostBasisTotal: 0,
        method,
        consumedWeight: 0,
        hasShortfall,
      };
    }

    // Storage attribution — method-agnostic, raw value from cumulative service.
    const storageOps: StorageCostOperation[] = ops.map(o => ({
      type: o.type,
      date: o.date,
      creditedWeight: o.creditedWeight,
      pricePerTonne: o.pricePerTonne,
      totalValue: o.totalValue,
    }));
    const storage = calculateCumulativeStorageCost(storageOps, storageRate, asOfDate);
    // Task #A4 — use the raw storage-per-tonne computed inside the service
    // (single rounding pass at the end via `r2`). No more rounded/rounded division.
    const storageRawPerTonne = storage.rawStorageCostPerTonne;

    // Purchase + services — RAW (unrounded) computation. Task #R2 — single rounding pass at end.
    // Actual consumed weight may diverge from effectiveWeight in FIFO mode if the lot queue
    // is shorter than balance (Task #I3 — positive adjustment edge case). We use the actual
    // consumed weight from FIFO for ALL calculations (purchase, services, storage) to keep
    // cost basis internally consistent.
    let purchaseRawPerTonne = 0;
    let servicesRawPerTonne = 0;
    let totalCostRaw = 0;
    let actualConsumed = effectiveWeight;

    if (method === 'weighted_average') {
      // Weighted: pool is continuous, balance and value move together.
      purchaseRawPerTonne = getWeightedAveragePriceRaw(ops);
      servicesRawPerTonne = getWeightedAverageServicesRaw(ops);
      totalCostRaw = (purchaseRawPerTonne + servicesRawPerTonne + storageRawPerTonne) * effectiveWeight;
    } else {
      // FIFO: queue might be desynced from balance if a positive adjustment exists
      // (no production UI for this, but defensive).
      const fifo = getFifoBreakdownRaw(ops, effectiveWeight);
      actualConsumed = fifo.consumedWeight;
      purchaseRawPerTonne = actualConsumed > 0 ? fifo.totalCost / actualConsumed : 0;
      servicesRawPerTonne = actualConsumed > 0 ? fifo.totalServiceCost / actualConsumed : 0;
      // Storage proportional by ACTUAL consumed (Task #I3 fix) — not effectiveWeight.
      totalCostRaw = fifo.totalCost + fifo.totalServiceCost + storageRawPerTonne * actualConsumed;
    }

    // If FIFO came short — flag shortfall too.
    const finalShortfall = hasShortfall || actualConsumed < effectiveWeight - 0.001;

    // Single rounding pass at the end (Task #R2).
    const r2 = (v: number) => Math.round(v * 100) / 100;

    return {
      writeOffPurchasePerTonne: r2(purchaseRawPerTonne),
      writeOffStoragePerTonne: r2(storageRawPerTonne),
      writeOffServicesPerTonne: r2(servicesRawPerTonne),
      writeOffCostBasisTotal: r2(totalCostRaw),
      method,
      consumedWeight: actualConsumed,
      hasShortfall: finalShortfall,
    };
  }

  /** Build a balance from a subset of operations */
  function buildBalance(ops: GrainOperation[]): GrainBalance | null {
    if (ops.length === 0) return null;
    const first = ops[0];
    const b: GrainBalance = {
      elevatorId: first.elevatorId,
      elevatorName: first.elevatorName,
      cultureName: first.cultureName,
      totalPhysical: 0,
      totalCredited: 0,
      totalDispatched: 0,
      totalAdjustment: 0,
      balance: 0,
      totalValue: 0,
      avgPricePerTonne: 0,
    };
    for (const op of ops) {
      if (op.type === 'receipt') {
        b.totalPhysical += op.physicalWeight;
        b.totalCredited += op.creditedWeight;
      } else if (op.type === 'dispatch') {
        b.totalDispatched += op.creditedWeight;
      } else if (op.type === 'adjustment') {
        b.totalAdjustment += op.creditedWeight;
      }
    }
    b.balance = Math.round((b.totalCredited - b.totalDispatched + b.totalAdjustment) * 1000) / 1000;
    const sorted = [...ops].sort((a, c) => a.date.localeCompare(c.date) || a.createdAt.localeCompare(c.createdAt));
    const avgPrice = getWeightedAveragePrice(sorted);
    b.avgPricePerTonne = avgPrice;
    if (b.balance > 0 && avgPrice > 0) {
      b.totalValue = Math.round(b.balance * avgPrice * 100) / 100;
    }
    return b;
  }

  /** Group operations by elevator×culture key */
  function groupByKey(ops: GrainOperation[]): Map<string, GrainOperation[]> {
    const map = new Map<string, GrainOperation[]>();
    for (const op of ops) {
      const key = `${op.elevatorId}::${op.cultureName}`;
      let arr = map.get(key);
      if (!arr) { arr = []; map.set(key, arr); }
      arr.push(op);
    }
    return map;
  }

  /** Active (non-archived) balances — operations created AFTER the last archive cutoff */
  const activeBalances = computed<GrainBalance[]>(() => {
    const result: GrainBalance[] = [];
    const grouped = groupByKey(operations.value);
    for (const [key, ops] of grouped) {
      const cutoffs = archivedKeys.value.get(key);
      const lastCutoff = cutoffs && cutoffs.length > 0 ? cutoffs[cutoffs.length - 1] : null;
      const activeOps = lastCutoff ? ops.filter(o => o.createdAt > lastCutoff) : ops;
      const b = buildBalance(activeOps);
      if (b && (b.balance !== 0 || b.totalCredited > 0)) result.push(b);
    }
    return result;
  });

  /** Archived balances — each cutoff creates a separate archive period */
  const archivedBalances = computed<GrainBalance[]>(() => {
    const result: GrainBalance[] = [];
    for (const [key, cutoffs] of archivedKeys.value) {
      const [elevatorId, cultureName] = key.split('::');
      const allKeyOps = operations.value.filter(
        o => o.elevatorId === elevatorId && o.cultureName === cultureName,
      );
      for (let i = 0; i < cutoffs.length; i++) {
        const from = i > 0 ? cutoffs[i - 1] : null;
        const to = cutoffs[i];
        const periodOps = allKeyOps.filter(o =>
          o.createdAt <= to && (from === null || o.createdAt > from),
        );
        const b = buildBalance(periodOps);
        if (b && (b.balance !== 0 || b.totalCredited > 0)) {
          b.periodFrom = from ?? undefined;
          b.periodTo = to;
          result.push(b);
        }
      }
    }
    return result;
  });

  /** All balances (for backward compat) */
  const balances = computed<GrainBalance[]>(() => [...activeBalances.value, ...archivedBalances.value]);

  async function archiveBalance(elevatorId: string, cultureName: string): Promise<void> {
    const key = `${elevatorId}::${cultureName}`;
    const next = new Map(archivedKeys.value);
    const existing = next.get(key) || [];
    next.set(key, [...existing, new Date().toISOString()]);
    await container.grainLedgerRepository.setArchivedKeys(next);
    archivedKeys.value = next;
  }

  /** Remove the most recent archive cutoff for this key (unarchive last period) */
  async function unarchiveBalance(elevatorId: string, cultureName: string): Promise<void> {
    const key = `${elevatorId}::${cultureName}`;
    const next = new Map(archivedKeys.value);
    const existing = next.get(key) || [];
    if (existing.length <= 1) {
      next.delete(key);
    } else {
      next.set(key, existing.slice(0, -1));
    }
    await container.grainLedgerRepository.setArchivedKeys(next);
    archivedKeys.value = next;
  }

  function getOperationsByElevator(elevatorId: string): GrainOperation[] {
    return operations.value
      .filter(o => o.elevatorId === elevatorId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  return {
    operations, loading, balances, activeBalances, archivedBalances, archivedKeys,
    load, addReceipt, addDispatch, addAdjustment, updateOperation, remove,
    archiveBalance, unarchiveBalance,
    getOperationsByElevator, getWriteOffPrice, getWriteOffSnapshot,
    getOpsAfter, canDeleteOperation, canEditMathFields,
    getValuationMethodLockStats,
  };
});
