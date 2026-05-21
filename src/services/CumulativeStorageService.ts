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
  /** Total accumulated storage cost (rounded to 2 dp for display) */
  totalStorageCost: number;
  /** Storage cost per tonne of current balance (rounded to 2 dp for display) */
  storageCostPerTonne: number;
  /** Current credited weight balance (rounded to 3 dp) */
  currentBalance: number;
  /** Total purchase value of current balance (weighted average) (rounded to 2 dp) */
  purchaseValue: number;
  /** Purchase value per tonne of current balance (rounded to 2 dp) */
  purchaseValuePerTonne: number;
  /** Cost basis = purchaseValue + totalStorageCost (rounded to 2 dp) */
  costBasis: number;
  /** Cost basis per tonne (rounded to 2 dp) */
  costBasisPerTonne: number;
  /** Days from first receipt to asOfDate */
  totalDays: number;
  /** Daily storage cost at current balance (rounded to 2 dp) */
  dailyStorageCost: number;
  /** RAW (unrounded) storage cost per tonne — for math callers that need
   *  precision and will round at the end of their pipeline. Task #A4. */
  rawStorageCostPerTonne: number;
  /** RAW (unrounded) current balance — for math callers. Task #A4. */
  rawCurrentBalance: number;
  /** RAW (unrounded) total storage cost — for math callers. Task #A4. */
  rawTotalStorageCost: number;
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
  method: 'fifo' | 'weighted_average' = 'weighted_average',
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
    rawStorageCostPerTonne: 0,
    rawCurrentBalance: 0,
    rawTotalStorageCost: 0,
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
  // Weighted-average purchase value tracker (used when method === 'weighted_average').
  let purchaseValueWeighted = 0;
  // FIFO lot queue (used when method === 'fifo'). Each lot is consumed from head on dispatch.
  const lots: { weight: number; price: number }[] = [];
  let totalStorageCost = 0;
  let prevDate = dates[0];

  for (const date of dates) {
    if (date > today) break;

    // Accumulate storage for gap between prev date and this date.
    // Storage is method-agnostic — it accrues on the pool balance regardless of FIFO/weighted.
    if (date !== prevDate && balance > 0) {
      const days = daysBetween(prevDate, date);
      totalStorageCost += balance * storageRate * days;
    }

    // Process operations on this date
    const ops = groups.get(date)!;
    for (const op of ops) {
      if (op.type === 'receipt') {
        const opValue = op.totalValue ?? (op.pricePerTonne ?? 0) * op.creditedWeight;
        if (method === 'weighted_average') {
          purchaseValueWeighted += opValue;
        } else if (op.creditedWeight > 0 && opValue > 0) {
          // FIFO: push lot at the tail. Price per credited tonne for this receipt.
          lots.push({ weight: op.creditedWeight, price: opValue / op.creditedWeight });
        }
        balance += op.creditedWeight;
      } else if (op.type === 'dispatch') {
        if (method === 'weighted_average') {
          // Proportional reduction of pooled purchase value.
          if (balance > 0) {
            const ratio = Math.min(op.creditedWeight / balance, 1);
            purchaseValueWeighted *= (1 - ratio);
          }
          if (purchaseValueWeighted < 0) purchaseValueWeighted = 0;
        } else {
          // FIFO: consume from head of queue, oldest lot first.
          let remaining = op.creditedWeight;
          while (remaining > 0 && lots.length > 0) {
            const lot = lots[0];
            const consume = Math.min(remaining, lot.weight);
            lot.weight -= consume;
            remaining -= consume;
            if (lot.weight <= 0.0001) lots.shift();
          }
        }
        balance -= op.creditedWeight;
        if (balance < 0) balance = 0;
      } else {
        // adjustment — change balance only; doesn't touch lot queue or weighted pool
        // (semantically the cost basis stays the same, spread over the new balance).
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

  // Final purchase value depends on the method.
  const purchaseValue = method === 'weighted_average'
    ? purchaseValueWeighted
    : lots.reduce((sum, l) => sum + l.weight * l.price, 0);

  const firstDate = dates[0];
  const totalDays = daysBetween(firstDate, today);
  const dailyStorageCost = balance * storageRate;
  const costBasis = purchaseValue + totalStorageCost;

  const rawStorageCostPerTonne = balance > 0 ? totalStorageCost / balance : 0;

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
    // Task #A4 — raw values for math callers that want one final rounding pass.
    rawStorageCostPerTonne,
    rawCurrentBalance: balance,
    rawTotalStorageCost: totalStorageCost,
  };
}
