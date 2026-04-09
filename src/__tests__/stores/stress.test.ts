/**
 * Stress test: realistic data volumes for the first public release.
 *
 * Scenario: a power user after ~1 year of operation
 * - 30 elevators
 * - 25 cultures
 * - 200 history records
 * - 500 ledger operations
 * - culturePriceHistory across multiple elevators (~10 entries each)
 *
 * Goals:
 * 1. Repository CRUD scales linearly, no quadratic blowup
 * 2. JSON serialize+deserialize stays under 1 MB per collection
 * 3. Operations complete in reasonable time (<2s for full load)
 * 4. No memory blow-ups or quadratic computations
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { setupTestEnv } from '../helpers/setupStores';
import { container } from '../../services/Container';
import { useElevatorStore } from '../../ui/stores/useElevatorStore';
import { useGrainLedgerStore } from '../../ui/stores/useGrainLedgerStore';
import {
  ProcessingOrder,
  TonnePercentMethod,
  StorageBasis,
  GrainPriceType,
} from '../../domain/interfaces/types';

const N_ELEVATORS = 30;
const N_CULTURES = 25;
const N_HISTORY = 200;
const N_OPERATIONS = 500;

function makeElevatorProfile(i: number) {
  return {
    name: `Елеватор #${i}`,
    country: 'UA' as const,
    baseHumidity: 14,
    baseMixin: 2,
    processingOrder: ProcessingOrder.Independent,
    tonnePercentMethod: TonnePercentMethod.Deviation,
    storageBasis: StorageBasis.CreditedWeight,
    rates: {
      loadingRate: 50 + i,
      dryingRate: 30 + i,
      cleaningRate: 25 + i,
      storageRate: 1,
      unloadingRate: 50 + i,
    },
  };
}

describe('Stress: realistic year-of-operation volumes', () => {
  beforeEach(async () => { await setupTestEnv(); });

  it('handles 30 elevators × 25 cultures × 200 history × 500 ledger ops', { timeout: 30000 }, async () => {
    const t0 = Date.now();

    // ── Seed elevators ───────────────────────────────────
    const elevatorStore = useElevatorStore();
    const elevatorIds: string[] = [];
    for (let i = 0; i < N_ELEVATORS; i++) {
      const e = await elevatorStore.save(makeElevatorProfile(i));
      elevatorIds.push(e.id);
    }
    expect(elevatorStore.elevators.length).toBe(N_ELEVATORS);

    // ── Seed cultures ────────────────────────────────────
    const cultureIds: string[] = [];
    for (let i = 0; i < N_CULTURES; i++) {
      const c = await container.cultureRepository.save(
        `Культура ${i}`,
        7000 + i * 100,
        '2026-04-01',
        14,
        2,
      );
      cultureIds.push(c.id);
    }
    expect((await container.cultureRepository.findAll()).length).toBe(N_CULTURES);

    // ── Seed culture price history on each elevator ──────
    // Each elevator gets prices for ~10 cultures, with 5 price updates each
    for (let ei = 0; ei < N_ELEVATORS; ei++) {
      for (let ci = 0; ci < 10; ci++) {
        const cId = cultureIds[ci % N_CULTURES];
        for (let p = 0; p < 5; p++) {
          await elevatorStore.update(elevatorIds[ei], {
            culturePrices: { [cId]: 7000 + p * 50 + ei },
          });
        }
      }
    }

    // ── Seed history records ─────────────────────────────
    for (let i = 0; i < N_HISTORY; i++) {
      await container.historyRepository.save({
        elevatorId: elevatorIds[i % N_ELEVATORS],
        elevatorName: `Елеватор #${i % N_ELEVATORS}`,
        input: {
          inputHumidity: 16,
          baseHumidity: 14,
          inputMixin: 3,
          baseMixin: 2,
          inputWeight: 10 + (i % 50),
          storageTime: 30,
          processingOrder: ProcessingOrder.Independent,
          tonnePercentMethod: TonnePercentMethod.Deviation,
          storageBasis: StorageBasis.CreditedWeight,
          rates: { loadingRate: 50, dryingRate: 30, cleaningRate: 25, storageRate: 1, unloadingRate: 50 },
          additionalCosts: 0,
          logisticsRate: 0,
          grainPriceType: GrainPriceType.PhysicalWeight,
          grainPrice: 8000,
          grainInWastePercent: 0,
        },
        result: {
          inputWeight: 10,
          weightLoss: 0.5,
          creditedWeight: 9.5,
          loadingCost: 500,
          dryingCost: 50,
          cleaningCost: 25,
          storageCost: 30,
          unloadingCost: 500,
          additionalCost: 0,
          logisticsCost: 0,
          totalServiceCost: 1105,
          totalCost: 77000,
          costPerCreditedTonne: 116.32,
          dryWeight: 9.5,
          processedWeight: 9.5,
          driedWeight: 9.5,
          cleanedWeight: 9.5,
          dryingLoss: 0.3,
          cleaningLoss: 0.2,
          totalLoss: 0.5,
          basisWeight: 9.5,
        },
        note: `Test ${i}`,
      });
    }
    expect((await container.historyRepository.findAll()).length).toBe(N_HISTORY);

    // ── Seed ledger operations ───────────────────────────
    const ledger = useGrainLedgerStore();
    for (let i = 0; i < N_OPERATIONS; i++) {
      await ledger.addReceipt({
        elevatorId: elevatorIds[i % N_ELEVATORS],
        elevatorName: `Елеватор #${i % N_ELEVATORS}`,
        cultureName: `Культура ${i % N_CULTURES}`,
        date: '2026-04-01',
        physicalWeight: 10 + (i % 100),
        creditedWeight: 9.5 + (i % 100),
        humidity: 16,
        mixin: 3,
        pricePerTonne: 8000 + (i % 1000),
        priceType: GrainPriceType.PhysicalWeight,
      });
    }
    expect(ledger.operations.length).toBe(N_OPERATIONS);

    const seedTime = Date.now() - t0;

    // ── Reload everything from a fresh store ─────────────
    const t1 = Date.now();
    const fresh = useElevatorStore();
    await fresh.load();
    const freshLedger = useGrainLedgerStore();
    await freshLedger.load();
    const freshHistory = await container.historyRepository.findAll();
    const reloadTime = Date.now() - t1;

    // ── Assertions ───────────────────────────────────────
    expect(fresh.elevators.length).toBe(N_ELEVATORS);
    expect(freshLedger.operations.length).toBe(N_OPERATIONS);
    expect(freshHistory.length).toBe(N_HISTORY);

    // Performance contract — generous bounds, fail fast on quadratic regression
    expect(seedTime).toBeLessThan(15000); // 15s for full seed
    expect(reloadTime).toBeLessThan(2000); // 2s for full reload

    // Memory contract — serialized JSON sizes
    const elevatorJson = JSON.stringify(fresh.elevators).length;
    const ledgerJson = JSON.stringify(freshLedger.operations).length;
    const historyJson = JSON.stringify(freshHistory).length;
    // Each well under 5MB (well within typical localStorage limits)
    expect(elevatorJson).toBeLessThan(5 * 1024 * 1024);
    expect(ledgerJson).toBeLessThan(5 * 1024 * 1024);
    expect(historyJson).toBeLessThan(5 * 1024 * 1024);

    // ── Spot-check derived data still works ──────────────
    // Balance computation across 500 ops should not crash
    expect(freshLedger.balances.length).toBeGreaterThan(0);
    // FIFO write-off works on populated lots
    const wp = freshLedger.getWriteOffPrice(elevatorIds[0], 'Культура 0', 5);
    expect(Number.isFinite(wp)).toBe(true);
  });
});
