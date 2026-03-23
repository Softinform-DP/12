import { defineStore } from 'pinia';
import { ref, computed } from 'vue';
import { container } from '../../services/Container';
import { useSettingsStore } from './useSettingsStore';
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

  async function addReceipt(data: Omit<GrainOperation, 'id' | 'createdAt' | 'type'>): Promise<GrainOperation | null> {
    try {
      const op = await container.grainLedgerRepository.save({ ...data, type: 'receipt' });
      operations.value.push(op);
      return op;
    } catch {
      return null;
    }
  }

  async function addDispatch(data: Omit<GrainOperation, 'id' | 'createdAt' | 'type'>): Promise<GrainOperation | null> {
    try {
      const op = await container.grainLedgerRepository.save({ ...data, type: 'dispatch' });
      operations.value.push(op);
      return op;
    } catch {
      return null;
    }
  }

  async function addAdjustment(data: Omit<GrainOperation, 'id' | 'createdAt' | 'type'>): Promise<GrainOperation | null> {
    try {
      const op = await container.grainLedgerRepository.save({ ...data, type: 'adjustment' });
      operations.value.push(op);
      return op;
    } catch {
      return null;
    }
  }

  async function updateOperation(id: string, data: Partial<Omit<GrainOperation, 'id' | 'createdAt'>>): Promise<GrainOperation | null> {
    try {
      const updated = await container.grainLedgerRepository.update(id, data);
      if (!updated) return null;
      const idx = operations.value.findIndex(o => o.id === id);
      if (idx !== -1) operations.value[idx] = updated;
      return updated;
    } catch {
      return null;
    }
  }

  async function remove(id: string): Promise<boolean> {
    const ok = await container.grainLedgerRepository.delete(id);
    if (ok) operations.value = operations.value.filter(o => o.id !== id);
    return ok;
  }

  /**
   * Compute dispatch write-off value using FIFO or weighted average.
   * Returns price per credited tonne for the given elevator×culture.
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
    getOperationsByElevator, getWriteOffPrice,
  };
});
