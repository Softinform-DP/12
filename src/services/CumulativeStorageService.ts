/**
 * Cumulative storage cost calculator.
 *
 * Computes true cost-of-ownership for grain held in an elevator,
 * accumulating daily storage charges based on actual balance changes.
 * O(n) where n = number of operations (not days).
 */

export interface StorageCostOperation {
  type: 'receipt' | 'dispatch' | 'adjustment';
  date: string; // ISO "YYYY-MM-DD"
  creditedWeight: number;
  pricePerTonne?: number;
  totalValue?: number;
}

export interface StorageCostResult {
  /** Total accumulated storage cost */
  totalStorageCost: number;
  /** Storage cost per tonne of current balance */
  storageCostPerTonne: number;
  /** Current credited weight balance */
  currentBalance: number;
  /** Total purchase value of current balance (weighted average) */
  purchaseValue: number;
  /** Purchase value per tonne of current balance */
  purchaseValuePerTonne: number;
  /** Cost basis = purchaseValue + totalStorageCost */
  costBasis: number;
  /** Cost basis per tonne */
  costBasisPerTonne: number;
  /** Days from first receipt to asOfDate */
  totalDays: number;
  /** Daily storage cost at current balance */
  dailyStorageCost: number;
}

function daysBetween(d1: string, d2: string): number {
  const ms1 = new Date(d1 + 'T00:00:00').getTime();
  const ms2 = new Date(d2 + 'T00:00:00').getTime();
  return Math.max(0, Math.round((ms2 - ms1) / 86_400_000));
}

function toDateStr(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function calculateCumulativeStorageCost(
  operations: StorageCostOperation[],
  storageRate: number,
  asOfDate?: string,
): StorageCostResult {
  const zero: StorageCostResult = {
    totalStorageCost: 0,
    storageCostPerTonne: 0,
    currentBalance: 0,
    purchaseValue: 0,
    purchaseValuePerTonne: 0,
    costBasis: 0,
    costBasisPerTonne: 0,
    totalDays: 0,
    dailyStorageCost: 0,
  };

  if (operations.length === 0) return zero;

  const today = asOfDate ?? toDateStr(new Date());

  // Sort by date, receipts first within same day
  const sorted = [...operations].sort((a, b) => {
    const dc = a.date.localeCompare(b.date);
    if (dc !== 0) return dc;
    // receipts before dispatches on same day
    const order = { receipt: 0, adjustment: 1, dispatch: 2 };
    return (order[a.type] ?? 1) - (order[b.type] ?? 1);
  });

  // Group operations by date
  const groups = new Map<string, StorageCostOperation[]>();
  for (const op of sorted) {
    const arr = groups.get(op.date);
    if (arr) arr.push(op);
    else groups.set(op.date, [op]);
  }

  const dates = [...groups.keys()].sort();
  if (dates[0] > today) return zero; // all ops in the future

  let balance = 0;
  let purchaseValue = 0; // weighted average purchase value of current stock
  let totalStorageCost = 0;
  let prevDate = dates[0];

  for (const date of dates) {
    if (date > today) break;

    // Accumulate storage for gap between prev date and this date
    if (date !== prevDate && balance > 0) {
      const days = daysBetween(prevDate, date);
      totalStorageCost += balance * storageRate * days;
    }

    // Process operations on this date
    const ops = groups.get(date)!;
    for (const op of ops) {
      if (op.type === 'receipt') {
        const opValue = op.totalValue ?? (op.pricePerTonne ?? 0) * op.creditedWeight;
        purchaseValue += opValue;
        balance += op.creditedWeight;
      } else if (op.type === 'dispatch') {
        // Remove proportional value (weighted average)
        if (balance > 0) {
          const ratio = Math.min(op.creditedWeight / balance, 1);
          purchaseValue *= (1 - ratio);
        }
        balance -= op.creditedWeight;
        if (balance < 0) balance = 0;
        if (purchaseValue < 0) purchaseValue = 0;
      } else {
        // adjustment — just change balance
        balance += op.creditedWeight;
        if (balance < 0) balance = 0;
      }
    }

    prevDate = date;
  }

  // Accumulate storage from last operation date to today
  if (balance > 0 && prevDate <= today) {
    const days = daysBetween(prevDate, today);
    totalStorageCost += balance * storageRate * days;
  }

  const firstDate = dates[0];
  const totalDays = daysBetween(firstDate, today);
  const dailyStorageCost = balance * storageRate;
  const costBasis = purchaseValue + totalStorageCost;

  return {
    totalStorageCost: Math.round(totalStorageCost * 100) / 100,
    storageCostPerTonne: balance > 0 ? Math.round((totalStorageCost / balance) * 100) / 100 : 0,
    currentBalance: Math.round(balance * 1000) / 1000,
    purchaseValue: Math.round(purchaseValue * 100) / 100,
    purchaseValuePerTonne: balance > 0 ? Math.round((purchaseValue / balance) * 100) / 100 : 0,
    costBasis: Math.round(costBasis * 100) / 100,
    costBasisPerTonne: balance > 0 ? Math.round((costBasis / balance) * 100) / 100 : 0,
    totalDays,
    dailyStorageCost: Math.round(dailyStorageCost * 100) / 100,
  };
}
