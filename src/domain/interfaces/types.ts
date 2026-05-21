/**
 * Core domain types for GrainCheck.
 */

/** Supported countries */
export type CountryCode = 'UA' | 'KZ';

/** Processing order determines the sequence of drying and cleaning */
export enum ProcessingOrder {
  /** Drying and cleaning calculated independently */
  Independent = 'independent',
  /** Drying calculated after cleaning */
  DryingAfterCleaning = 'drying_after_cleaning',
  /** Cleaning calculated after drying */
  CleaningAfterDrying = 'cleaning_after_drying',
}

/** Method for calculating tonne-percents */
export enum TonnePercentMethod {
  /** Simple deviation: actual - base */
  Deviation = 'deviation',
  /** Duval formula: 100*(actual-base)/(100-base) */
  Duval = 'duval',
  /** Deviation for cost, Duval for weight writeoff (UA/KZ specific) */
  DeviationWithDuvalWriteoff = 'deviation_with_duval_writeoff',
}

/** How storage cost is calculated */
export enum StorageBasis {
  /** Based on credited weight (by base indicators) */
  CreditedWeight = 'credited_weight',
  /** Based on physical (input) weight */
  PhysicalWeight = 'physical_weight',
  /** Physical weight minus drying loss */
  PhysicalMinusDrying = 'physical_minus_drying',
}

/** Price type for grain */
export enum GrainPriceType {
  /** Price per tonne of credited weight */
  CreditedWeight = 'credited_weight',
  /** Price per tonne of physical weight */
  PhysicalWeight = 'physical_weight',
}

/** Which services to include in the adjusted grain price calculation */
export interface ServiceSelection {
  loading: boolean;
  drying: boolean;
  cleaning: boolean;
  storage: boolean;
  unloading: boolean;
  logistics: boolean;
  additionalCosts: boolean;
}

/** Predefined service selection scenarios */
export enum ServicePreset {
  /** Farmer selling from field: drying + cleaning */
  FieldSale = 'field_sale',
  /** Farmer after storage: loading + drying + cleaning + storage */
  StorageSale = 'storage_sale',
  /** Trader shipping: all services */
  FullCycle = 'full_cycle',
}

export const SERVICE_PRESET_MAP: Record<ServicePreset, ServiceSelection> = {
  [ServicePreset.FieldSale]: { loading: false, drying: true, cleaning: true, storage: false, unloading: false, logistics: false, additionalCosts: false },
  [ServicePreset.StorageSale]: { loading: true, drying: true, cleaning: true, storage: true, unloading: false, logistics: true, additionalCosts: true },
  [ServicePreset.FullCycle]: { loading: true, drying: true, cleaning: true, storage: true, unloading: true, logistics: true, additionalCosts: true },
};

/** Elevator rates (tariffs) */
export interface ElevatorRates {
  loadingRate: number;
  dryingRate: number;
  cleaningRate: number;
  storageRate: number;
  unloadingRate: number;
}

/** Calculation input parameters */
export interface CalculationInput {
  /** Actual moisture percentage */
  inputHumidity: number;
  /** Base moisture percentage */
  baseHumidity: number;
  /** Actual trash/mixin percentage */
  inputMixin: number;
  /** Base trash/mixin percentage */
  baseMixin: number;
  /** Physical weight in tonnes */
  inputWeight: number;
  /** Storage time in days */
  storageTime: number;
  /** Processing order */
  processingOrder: ProcessingOrder;
  /** Tonne-percent calculation method */
  tonnePercentMethod: TonnePercentMethod;
  /** Storage cost basis */
  storageBasis: StorageBasis;
  /** Elevator rates */
  rates: ElevatorRates;
  /** Additional costs (flat amount, per-tonne variable) */
  additionalCosts: number;
  /** Logistics rate per tonne of physical weight */
  logisticsRate: number;
  /** Grain price type */
  grainPriceType: GrainPriceType;
  /** Grain price per tonne */
  grainPrice: number;
  /** Percentage of grain in cleaning waste (0-2%), reduces credited weight */
  grainInWastePercent?: number;
}

/** Full calculation result */
export interface CalculationResult {
  /** Humidity loss percentage (Duval) */
  humidityLossPercent: number;
  /** Mixin loss percentage (Duval) */
  mixinLossPercent: number;
  /** Credited weight in tonnes */
  creditedWeight: number;
  /** Drying tonne-percents */
  dryingTonnePercents: number;
  /** Cleaning tonne-percents */
  cleaningTonnePercents: number;
  /** Loading cost */
  loadingCost: number;
  /** Drying cost */
  dryingCost: number;
  /** Cleaning cost */
  cleaningCost: number;
  /** Storage cost */
  storageCost: number;
  /** Unloading cost */
  unloadingCost: number;
  /** Logistics cost (physical weight × rate) */
  logisticsCost: number;
  /** Total cost of all services */
  totalCost: number;
  /** Weight loss in tonnes (physical - credited) */
  weightLoss: number;
  /** Weight loss as percentage of physical weight */
  weightLossPercent: number;
  /** Total cost per tonne of credited weight */
  costPerCreditedTonne: number;
  /** Opposite grain price (calculated) */
  oppositeGrainPrice: number;
  /** Label for opposite price */
  oppositeGrainPriceLabel: string;
}

/** Single price entry with date */
export interface CulturePriceEntry {
  price: number;
  date: string;
}

/** Grain culture in the global directory */
export interface Culture {
  id: string;
  name: string;
  baseHumidity: number;
  baseMixin: number;
  prices: CulturePriceEntry[];
  /** Soft-delete flag. Archived cultures are hidden from selectors
   *  but their dependent records (history, ledger ops) keep working
   *  because the culture record itself still exists. */
  archived?: boolean;
  /** ISO timestamp when the user archived this culture */
  archivedAt?: string;
}

/** Snapshot of elevator rates at a point in time */
export interface ElevatorRatesSnapshot {
  rates: ElevatorRates;
  logisticsRate?: number;
  additionalCosts?: number;
  cultureRates?: Record<string, Partial<ElevatorRates>>;
  changedAt: string;
}

/** Elevator profile stored in DB */
export interface ElevatorProfile {
  id: string;
  name: string;
  country: CountryCode;
  baseHumidity: number;
  baseMixin: number;
  processingOrder: ProcessingOrder;
  tonnePercentMethod: TonnePercentMethod;
  storageBasis: StorageBasis;
  rates: ElevatorRates;
  ratesHistory?: ElevatorRatesSnapshot[];
  /** Per-culture prices at this elevator (cultureId → price per tonne) */
  culturePrices?: Record<string, number>;
  /** Per-culture price history at this elevator (cultureId → price entries) */
  culturePriceHistory?: Record<string, CulturePriceEntry[]>;
  /** Per-culture base quality indicators (cultureId → { baseHumidity, baseMixin }) */
  cultureBaseIndicators?: Record<string, { baseHumidity: number; baseMixin: number }>;
  /** Per-culture rate overrides (cultureId → partial rates) */
  cultureRates?: Record<string, Partial<ElevatorRates>>;
  /** Use same tariffs for all cultures (default true) */
  singleTariff?: boolean;
  /** Default culture ID pre-selected for this elevator */
  defaultCultureId?: string;
  /** Logistics rate per tonne of physical weight */
  logisticsRate?: number;
  /** Additional costs (flat amount) */
  additionalCosts?: number;
  /** Culture IDs excluded from this elevator */
  excludedCultureIds?: string[];
  /** Auto-save rate changes from calculator back to this elevator */
  autoUpdateRates?: boolean;
  /** Auto-save price changes from calculator back to this elevator */
  autoUpdatePrices?: boolean;
  /** Soft-delete flag. Archived elevators are hidden from selectors
   *  but their dependent records (history, ledger ops, culturePriceHistory)
   *  remain intact and queryable. Unarchive restores access. */
  archived?: boolean;
  /** ISO timestamp when the user archived this elevator */
  archivedAt?: string;
  createdAt: string;
  updatedAt: string;
}

/** Saved calculation record */
export interface CalculationRecord {
  id: string;
  elevatorId: string | null;
  elevatorName: string;
  /** Culture selected at the time of calculation (was missing in legacy records — optional). */
  cultureName?: string;
  input: CalculationInput;
  result: CalculationResult;
  note: string;
  createdAt: string;
  /** UI state at the time of calculation — service selection + active preset + custom presets.
   *  Optional for backward compatibility with legacy records (loaded with FullCycle defaults). */
  uiState?: {
    serviceSelection: ServiceSelection;
    activePreset: ServicePreset | null;
    customPresets: Partial<Record<ServicePreset, ServiceSelection>>;
  };
}

/** Grain ledger operation type */
export type GrainOperationType = 'receipt' | 'dispatch' | 'adjustment';

/** Single grain movement operation */
export interface GrainOperation {
  id: string;
  type: GrainOperationType;
  elevatorId: string;
  elevatorName: string;
  cultureName: string;
  date: string;
  /** Physical weight in tonnes */
  physicalWeight: number;
  /** Credited weight in tonnes (after drying/cleaning for receipts) */
  creditedWeight: number;
  /** Humidity at delivery (actual, from quality passport) */
  humidity?: number;
  /** Mixin at delivery (actual, from quality passport) */
  mixin?: number;
  /** Base humidity used at the time of receipt (Bug #88-C: needed for retrospective audit when elevator base changes). */
  baseHumidity?: number;
  /** Base mixin used at the time of receipt (Bug #88-C). */
  baseMixin?: number;
  /** Grain price per tonne */
  pricePerTonne?: number;
  /** Price type */
  priceType?: GrainPriceType;
  /** Total value of the batch in currency.
   *  For PhysicalWeight priceType: priceTonne × physicalWeight.
   *  For CreditedWeight priceType:  priceTonne × creditedWeight.
   *  Bug #88-A fix: previously always used creditedWeight, undercounting ~6 000 ₴/batch. */
  totalValue?: number;
  /** Service cost per tonne of credited weight, EXCLUDING storage.
   *  Storage is computed dynamically by LedgerView from op.date to today.
   *  Bug #88-E fix: previously included storage, causing double-count. */
  serviceCostPerTonne?: number;
  /** Per-receipt cost breakdown for retrospective audit. Bug #88-D. */
  breakdown?: {
    humidityLossPercent: number;
    mixinLossPercent: number;
    dryingTP: number;
    cleaningTP: number;
    costs: {
      loading: number;
      drying: number;
      cleaning: number;
      storage: number;     // The storage cost AT THE TIME of receipt (planned), retained for audit only — NOT used for ongoing P&L which is computed dynamically.
      unloading: number;
      logistics: number;
      additional: number;
    };
  };
  /** Link to calculation record (for receipts from calculator) */
  calculationRecordId?: string;
  note?: string;
  createdAt: string;

  // ─── Margin snapshot for DISPATCH operations (Task #23, design round 2026-05-20) ───
  // All fields below are populated ONLY for type='dispatch' operations.
  // They freeze the cost basis of the dispatched grain at the moment of write-off,
  // so realized margin (revenue − cost basis) can be computed and audited later.

  /** Purchase cost per credited tonne for the dispatched weight.
   *  For FIFO method: price of the lot(s) consumed.
   *  For weighted_average: pool's avg purchase price at dispatch time. */
  writeOffPurchasePerTonne?: number;

  /** Storage cost attributed to this dispatch — proportionally by weight
   *  (storage_pool × dispatch_weight / pool_balance at dispatch time). */
  writeOffStoragePerTonne?: number;

  /** Elevator services per credited tonne for the dispatched weight.
   *  For FIFO: services from the consumed lot(s).
   *  For weighted_average: pool's avg services at dispatch time. */
  writeOffServicesPerTonne?: number;

  /** Total locked cost basis in currency:
   *  (writeOffPurchasePerTonne + writeOffStoragePerTonne + writeOffServicesPerTonne) × creditedWeight */
  writeOffCostBasisTotal?: number;

  /** Realized margin for this dispatch: totalValue − writeOffCostBasisTotal */
  realizedMargin?: number;

  /** Realized margin per credited tonne of dispatched grain */
  realizedMarginPerTonne?: number;

  /** Valuation method actually used for this dispatch.
   *  First dispatch in a pool sets this from settings.valuationMethod.
   *  Subsequent dispatches READ this from the first dispatch (lock mechanism). */
  valuationMethodUsed?: 'fifo' | 'weighted_average';

  /** True if user entered a real sale price; false for "neutral removal"
   *  (e.g. spoilage, transfer) where pricePerTonne is auto-filled = cost basis
   *  and realizedMargin = 0. UI badges these differently. */
  salePriceProvided?: boolean;
}
