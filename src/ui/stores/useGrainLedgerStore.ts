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
}

export const useGrainLedgerStore = defineStore('grainLedger', () => {
  const operations = ref<GrainOperation[]>([]);
  const archivedKeys = ref<Set<string>>(new Set());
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
      archivedKeys.value = new Set();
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
    const ops = operations.value
      .filter(o => o.elevatorId === elevatorId && o.cultureName === cultureName)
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

  /** Compute balances grouped by elevator × culture */
  const balances = computed<GrainBalance[]>(() => {
    const map = new Map<string, GrainBalance>();

    for (const op of operations.value) {
      const key = `${op.elevatorId}::${op.cultureName}`;
      let b = map.get(key);
      if (!b) {
        b = {
          elevatorId: op.elevatorId,
          elevatorName: op.elevatorName,
          cultureName: op.cultureName,
          totalPhysical: 0,
          totalCredited: 0,
          totalDispatched: 0,
          totalAdjustment: 0,
          balance: 0,
          totalValue: 0,
          avgPricePerTonne: 0,
        };
        map.set(key, b);
      }

      if (op.type === 'receipt') {
        b.totalPhysical += op.physicalWeight;
        b.totalCredited += op.creditedWeight;
      } else if (op.type === 'dispatch') {
        b.totalDispatched += op.creditedWeight;
      } else if (op.type === 'adjustment') {
        b.totalAdjustment += op.creditedWeight; // can be negative
      }
    }

    for (const b of map.values()) {
      b.balance = Math.round((b.totalCredited - b.totalDispatched + b.totalAdjustment) * 1000) / 1000;
      // Compute weighted average price for remaining stock
      const ops = operations.value
        .filter(o => o.elevatorId === b.elevatorId && o.cultureName === b.cultureName)
        .sort((a, c) => a.date.localeCompare(c.date) || a.createdAt.localeCompare(c.createdAt));
      const avgPrice = getWeightedAveragePrice(ops);
      b.avgPricePerTonne = avgPrice;
      if (b.balance > 0 && avgPrice > 0) {
        b.totalValue = Math.round(b.balance * avgPrice * 100) / 100;
      }
    }

    return [...map.values()].filter(b => b.balance !== 0 || b.totalCredited > 0);
  });

  /** Active (non-archived) balances */
  const activeBalances = computed(() =>
    balances.value.filter(b => !archivedKeys.value.has(`${b.elevatorId}::${b.cultureName}`))
  );

  /** Archived balances */
  const archivedBalances = computed(() =>
    balances.value.filter(b => archivedKeys.value.has(`${b.elevatorId}::${b.cultureName}`))
  );

  async function archiveBalance(elevatorId: string, cultureName: string): Promise<void> {
    const key = `${elevatorId}::${cultureName}`;
    const next = new Set(archivedKeys.value);
    next.add(key);
    await container.grainLedgerRepository.setArchivedKeys(next);
    archivedKeys.value = next;
  }

  async function unarchiveBalance(elevatorId: string, cultureName: string): Promise<void> {
    const key = `${elevatorId}::${cultureName}`;
    const next = new Set(archivedKeys.value);
    next.delete(key);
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
