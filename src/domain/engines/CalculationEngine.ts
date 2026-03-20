import type {
  CalculationInput,
  CalculationResult,
  CountryCode,
} from '../interfaces/types';
import {
  ProcessingOrder,
  TonnePercentMethod,
  StorageBasis,
  GrainPriceType,
} from '../interfaces/types';

/**
 * Abstract base class for grain calculation engines.
 * Each country extends this class with its specific formula overrides.
 *
 * The default implementation covers UA/KZ (Duval-based) formulas.
 * ---
 * ## Credited Weight — Duval formula (Залікова маса / Зачётная масса)
 *
 * Credited weight is always computed using the Duval methodology, regardless of
 * which tonne-percent billing method is selected.
 *
 * Step 1 — Humidity loss percent:
 * ```
 *   H_loss = 100 × (H_actual − H_base) / (100 − H_base)
 * ```
 *
 * Step 2 — Trash/mixin loss percent (applied on the already-dried mass):
 * ```
 *   M_loss = (100 − H_loss) × (M_actual − M_base) / (100 − M_base)
 * ```
 *
 * Step 3 — Credited weight:
 * ```
 *   W_credited = W_physical × (1 − H_loss/100 − M_loss/100)
 * ```
 *
 * ---
 * ## Tonne-percent methods (TonnePercentMethod)
 *
 * A tonne-percent (тонно-відсоток, TP) is the billing unit for drying and cleaning
 * services. It equals the write-off percentage multiplied by the batch weight.
 *
 * ### 1. Deviation (По відхиленню / По отклонению)
 * ```
 *   percent = actual − base
 *   TP      = (actual − base) × weight
 * ```
 * Simple absolute difference. Does NOT account for the non-linear nature of
 * dry-mass concentration. Lower charges for the grain owner.
 *
 * ### 2. Duval (По формулі Дюваля / По формуле Дюваля)
 * ```
 *   percent = 100 × (actual − base) / (100 − base)
 *   TP      = [100 × (actual − base) / (100 − base)] × weight
 * ```
 * Accounts for the fact that as moisture evaporates, the relative share of dry
 * matter increases — so a 2% absolute humidity reduction represents more than 2%
 * of the original mass in dry-matter terms. Higher charges than Deviation.
 *
 * ### 3. DeviationWithDuvalWriteoff (По відхиленню з Дювалем для списання)
 * ```
 *   billing TP = (actual − base) × weight                    ← deviation (cheaper)
 *   writeoff   = [100×(actual−base)/(100−base)] × weight     ← Duval (accurate)
 * ```
 * Hybrid method: the invoice amount uses the cheaper deviation formula, but the
 * physical weight reduction between processing steps (and credited weight) uses
 * the physically correct Duval value.
 *
 * ---
 * ## Processing orders (ProcessingOrder)
 *
 * The order in which drying and cleaning are applied affects tonne-percent totals
 * because each operation reduces the batch weight that the next operation acts upon.
 *
 * ### Independent
 * Both drying and cleaning are calculated independently on the original `inputWeight`.
 * ```
 *   TP_drying   = percent_drying(H_actual, H_base)  × W_input
 *   TP_cleaning = percent_cleaning(M_actual, M_base) × W_input
 * ```
 *
 * ### DryingAfterCleaning (спочатку очистка, потім сушіння)
 * Cleaning is applied first on `W_input`; drying is then applied on the
 * already-cleaned (reduced) weight:
 * ```
 *   TP_cleaning   = percent(M_actual, M_base) × W_input
 *   W_after_clean = W_input − (writeoff_M / 100) × W_input
 *   TP_drying     = percent(H_actual, H_base) × W_after_clean
 * ```
 * Where `writeoff_M` is the deviation percent (or Duval if DeviationWithDuvalWriteoff).
 *
 * ### CleaningAfterDrying (спочатку сушіння, потім очистка)
 * Drying is applied first on `W_input`; cleaning is then applied on the
 * already-dried (reduced) weight:
 * ```
 *   TP_drying   = percent(H_actual, H_base) × W_input
 *   W_after_dry = W_input − (writeoff_H / 100) × W_input
 *   TP_cleaning = percent(M_actual, M_base) × W_after_dry
 * ```
 * Where `writeoff_H` is the deviation percent (or Duval if DeviationWithDuvalWriteoff).
 *
 * ---
 * ## Storage basis types (StorageBasis)
 *
 * Determines which weight is multiplied by days and rate to compute storage cost.
 *
 * ### CreditedWeight
 * Storage is charged on the fully written-off (credited) mass — after both
 * humidity and mixin Duval deductions:
 * ```
 *   W_storage = W_input − W_input × (H_loss_duval + M_loss) / 100
 *   cost      = W_storage × days × rate
 * ```
 *
 * ### PhysicalWeight
 * Storage is charged on the original physical intake weight (no deductions):
 * ```
 *   cost = W_input × days × rate
 * ```
 *
 * ### PhysicalMinusDrying
 * Storage is charged on the weight after humidity write-off only; mixin is NOT
 * deducted. The humidity reduction always uses the Duval formula regardless of
 * the tonne-percent billing method:
 * ```
 *   W_storage = W_input − W_input × H_loss_duval / 100
 *   cost      = W_storage × days × rate
 * ```
 */
export abstract class CalculationEngine {
  abstract readonly country: CountryCode;

  /**
   * Main entry point: performs full calculation.
   */
  calculate(input: CalculationInput): CalculationResult {
    this.validateInput(input);

    const humidityLossPercent = this.calcHumidityLossPercent(input);
    const mixinLossPercent = this.calcMixinLossPercent(input, humidityLossPercent);
    const creditedWeight = this.calcCreditedWeight(input, humidityLossPercent, mixinLossPercent);

    const tonnePercents = this.calcTonnePercents(input);
    const costs = this.calcAllCosts(input, creditedWeight, tonnePercents);
    const totalCost = this.sumCosts(costs, input);

    const weightLoss = this.round(input.inputWeight - creditedWeight, 3);
    const weightLossPercent = input.inputWeight > 0
      ? this.round(weightLoss / input.inputWeight * 100, 2)
      : 0;
    const costPerCreditedTonne = creditedWeight > 0
      ? this.round(totalCost / creditedWeight, 2)
      : 0;

    const logisticsCost = this.round(input.inputWeight * (input.logisticsRate ?? 0), 2);

    const { oppositeGrainPrice, oppositeGrainPriceLabel } =
      this.calcOppositePrice(input, creditedWeight, totalCost);

    return {
      humidityLossPercent,
      mixinLossPercent,
      creditedWeight,
      dryingTonnePercents: tonnePercents.drying,
      cleaningTonnePercents: tonnePercents.cleaning,
      loadingCost: costs.loading,
      dryingCost: costs.drying,
      cleaningCost: costs.cleaning,
      storageCost: costs.storage,
      unloadingCost: costs.unloading,
      logisticsCost,
      totalCost,
      weightLoss,
      weightLossPercent,
      costPerCreditedTonne,
      oppositeGrainPrice,
      oppositeGrainPriceLabel,
    };
  }

  // ─── Credited weight (Duval formula) ────────────────────────────

  protected calcHumidityLossPercent(input: CalculationInput): number {
    if (input.inputHumidity <= input.baseHumidity) return 0;
    return this.round(
      100 * (input.inputHumidity - input.baseHumidity) / (100 - input.baseHumidity),
      2
    );
  }

  protected calcMixinLossPercent(input: CalculationInput, humidityLossPercent: number): number {
    if (input.inputMixin <= input.baseMixin) return 0;
    return this.round(
      (100 - humidityLossPercent) * (input.inputMixin - input.baseMixin) / (100 - input.baseMixin),
      2
    );
  }

  protected calcCreditedWeight(
    input: CalculationInput,
    humidityLossPercent: number,
    mixinLossPercent: number
  ): number {
    let credited = input.inputWeight - input.inputWeight * (humidityLossPercent + mixinLossPercent) / 100;

    // Grain in waste: when cleaning occurs, waste contains some grain
    const grainInWaste = input.grainInWastePercent ?? 0;
    if (grainInWaste > 0 && mixinLossPercent > 0) {
      const wasteWeight = input.inputWeight * mixinLossPercent / 100;
      credited -= wasteWeight * grainInWaste / 100;
    }

    return this.round(credited, 3);
  }

  // ─── Tonne-percents ─────────────────────────────────────────────

  protected calcTonnePercents(input: CalculationInput): { drying: number; cleaning: number } {
    switch (input.processingOrder) {
      case ProcessingOrder.Independent:
        return this.tonnePercentsIndependent(input);
      case ProcessingOrder.DryingAfterCleaning:
        return this.tonnePercentsDryingAfterCleaning(input);
      case ProcessingOrder.CleaningAfterDrying:
        return this.tonnePercentsCleaningAfterDrying(input);
    }
  }

  /**
   * Processing order: Independent.
   * Drying and cleaning calculated on the same inputWeight.
   */
  protected tonnePercentsIndependent(input: CalculationInput): { drying: number; cleaning: number } {
    const { inputWeight } = input;
    const dryingPercent = this.getTonnePercent(input.inputHumidity, input.baseHumidity, input.tonnePercentMethod);
    const cleaningPercent = this.getTonnePercent(input.inputMixin, input.baseMixin, input.tonnePercentMethod);

    return {
      drying: this.round(dryingPercent * inputWeight, 2),
      cleaning: this.round(cleaningPercent * inputWeight, 2),
    };
  }

  /**
   * Processing order: Drying after Cleaning.
   * First cleaning is calculated, then drying on reduced weight.
   */
  protected tonnePercentsDryingAfterCleaning(input: CalculationInput): { drying: number; cleaning: number } {
    const { inputWeight, inputHumidity, baseHumidity, inputMixin, baseMixin, tonnePercentMethod } = input;

    const cleaningPercent = this.getTonnePercent(inputMixin, baseMixin, tonnePercentMethod);
    const cleaningTP = this.round(cleaningPercent * inputWeight, 3);

    // Weight after cleaning — always uses simple deviation for weight reduction
    // (matches original calculator behavior: weight - (actual-base)/100 * weight)
    // Exception: DeviationWithDuvalWriteoff uses Duval percent for weight reduction
    const cleaningPercentForWeight = tonnePercentMethod === TonnePercentMethod.DeviationWithDuvalWriteoff
      ? this.duvalPercent(inputMixin, baseMixin)
      : this.deviationPercent(inputMixin, baseMixin);
    const weightAfterCleaning = this.round(inputWeight - (cleaningPercentForWeight / 100) * inputWeight, 3);

    // Drying percent — uses the selected method for TP calculation
    // Exception: DeviationWithDuvalWriteoff uses deviation for TP
    const dryingPercent = tonnePercentMethod === TonnePercentMethod.DeviationWithDuvalWriteoff
      ? this.deviationPercent(inputHumidity, baseHumidity)
      : this.getTonnePercent(inputHumidity, baseHumidity, tonnePercentMethod);
    const dryingTP = this.round(dryingPercent * weightAfterCleaning, 3);

    return { drying: dryingTP, cleaning: cleaningTP };
  }

  /**
   * Processing order: Cleaning after Drying.
   * First drying is calculated, then cleaning on reduced weight.
   */
  protected tonnePercentsCleaningAfterDrying(input: CalculationInput): { drying: number; cleaning: number } {
    const { inputWeight, inputHumidity, baseHumidity, inputMixin, baseMixin, tonnePercentMethod } = input;

    const dryingPercent = this.getTonnePercent(inputHumidity, baseHumidity, tonnePercentMethod);
    const dryingTP = this.round(dryingPercent * inputWeight, 3);

    // Weight after drying — always uses simple deviation for weight reduction
    // Exception: DeviationWithDuvalWriteoff uses Duval percent for weight reduction
    const dryingPercentForWeight = tonnePercentMethod === TonnePercentMethod.DeviationWithDuvalWriteoff
      ? this.duvalPercent(inputHumidity, baseHumidity)
      : this.deviationPercent(inputHumidity, baseHumidity);
    const weightAfterDrying = this.round(inputWeight - (dryingPercentForWeight / 100) * inputWeight, 3);

    // Cleaning percent — uses the selected method for TP calculation
    // Exception: DeviationWithDuvalWriteoff uses deviation for TP
    const cleaningPercent = tonnePercentMethod === TonnePercentMethod.DeviationWithDuvalWriteoff
      ? this.deviationPercent(inputMixin, baseMixin)
      : this.getTonnePercent(inputMixin, baseMixin, tonnePercentMethod);
    const cleaningTP = this.round(cleaningPercent * weightAfterDrying, 3);

    return { drying: dryingTP, cleaning: cleaningTP };
  }

  /**
   * Returns tonne-percent value based on calculation method.
   */
  protected getTonnePercent(actual: number, base: number, method: TonnePercentMethod): number {
    switch (method) {
      case TonnePercentMethod.Deviation:
      case TonnePercentMethod.DeviationWithDuvalWriteoff:
        return this.deviationPercent(actual, base);
      case TonnePercentMethod.Duval:
        return this.duvalPercent(actual, base);
    }
  }

  protected duvalPercent(actual: number, base: number): number {
    if (actual <= base || base >= 100) return 0;
    return this.round(100 * (actual - base) / (100 - base), 2);
  }

  protected deviationPercent(actual: number, base: number): number {
    if (actual <= base) return 0;
    return actual - base;
  }

  // ─── Costs ──────────────────────────────────────────────────────

  protected calcAllCosts(
    input: CalculationInput,
    creditedWeight: number,
    tonnePercents: { drying: number; cleaning: number }
  ): { loading: number; drying: number; cleaning: number; storage: number; unloading: number } {
    const { rates, inputWeight } = input;

    const loading = this.round(inputWeight * rates.loadingRate, 2);
    const drying = this.clampPositive(this.round(tonnePercents.drying * rates.dryingRate, 2));
    const cleaning = this.clampPositive(this.round(tonnePercents.cleaning * rates.cleaningRate, 2));
    const storage = this.calcStorageCost(input, creditedWeight);
    const unloading = this.round(creditedWeight * rates.unloadingRate, 2);

    return { loading, drying, cleaning, storage, unloading };
  }

  protected calcStorageCost(input: CalculationInput, creditedWeight: number): number {
    const { inputWeight, storageTime, inputHumidity, baseHumidity } = input;
    const storageRate = input.rates.storageRate;

    let weight: number;

    switch (input.storageBasis) {
      case StorageBasis.CreditedWeight:
        weight = creditedWeight;
        return this.round(weight * storageTime * storageRate, 2);

      case StorageBasis.PhysicalWeight:
        return this.round(inputWeight * storageTime * storageRate, 2);

      case StorageBasis.PhysicalMinusDrying: {
        const humidityLossDuval = this.duvalPercent(inputHumidity, baseHumidity);
        weight = this.round(inputWeight - inputWeight * humidityLossDuval / 100, 3);
        return this.round(weight * storageTime * storageRate, 2);
      }
    }
  }

  protected sumCosts(
    costs: { loading: number; drying: number; cleaning: number; storage: number; unloading: number },
    input: CalculationInput
  ): number {
    const logistics = this.round(input.inputWeight * (input.logisticsRate ?? 0), 2);
    return this.round(
      costs.loading + costs.drying + costs.cleaning +
      costs.storage + costs.unloading +
      logistics + input.additionalCosts,
      2
    );
  }

  // ─── Opposite grain price ──────────────────────────────────────

  protected calcOppositePrice(
    input: CalculationInput,
    creditedWeight: number,
    totalCost: number
  ): { oppositeGrainPrice: number; oppositeGrainPriceLabel: string } {
    const { grainPrice, grainPriceType, inputWeight } = input;

    if (grainPrice <= 0) {
      return { oppositeGrainPrice: 0, oppositeGrainPriceLabel: '' };
    }

    if (grainPriceType === GrainPriceType.PhysicalWeight) {
      // Given price per physical tonne → calculate per credited tonne
      if (creditedWeight <= 0) return { oppositeGrainPrice: 0, oppositeGrainPriceLabel: '' };
      return {
        oppositeGrainPrice: this.round(
          (inputWeight * grainPrice + totalCost) / creditedWeight,
          2
        ),
        oppositeGrainPriceLabel: 'credited_weight',
      };
    } else {
      // Given price per credited tonne → calculate per physical tonne
      if (inputWeight <= 0) return { oppositeGrainPrice: 0, oppositeGrainPriceLabel: '' };
      return {
        oppositeGrainPrice: this.round(
          (creditedWeight * grainPrice - totalCost) / inputWeight,
          2
        ),
        oppositeGrainPriceLabel: 'physical_weight',
      };
    }
  }

  // ─── Validation ─────────────────────────────────────────────────

  protected validateInput(input: CalculationInput): void {
    if (input.inputHumidity < 0 || input.inputHumidity > 100) {
      throw new Error(`Invalid input humidity: ${input.inputHumidity}`);
    }
    if (input.baseHumidity < 0 || input.baseHumidity >= 100) {
      throw new Error(`Invalid base humidity: ${input.baseHumidity}`);
    }
    if (input.inputMixin < 0 || input.inputMixin > 100) {
      throw new Error(`Invalid input mixin: ${input.inputMixin}`);
    }
    if (input.baseMixin < 0 || input.baseMixin >= 100) {
      throw new Error(`Invalid base mixin: ${input.baseMixin}`);
    }
    if (input.inputWeight < 0) {
      throw new Error(`Invalid input weight: ${input.inputWeight}`);
    }
    if (input.storageTime < 0) {
      throw new Error(`Invalid storage time: ${input.storageTime}`);
    }
    const rates = input.rates;
    if (rates.loadingRate < 0 || rates.dryingRate < 0 || rates.cleaningRate < 0 ||
        rates.storageRate < 0 || rates.unloadingRate < 0) {
      throw new Error('Rates must be non-negative');
    }
  }

  // ─── Utility ────────────────────────────────────────────────────

  /**
   * Correct rounding that handles floating-point edge cases.
   * E.g., round(1.005, 2) = 1.01, not 1.00
   */
  protected round(value: number, precision: number): number {
    return Number(Math.round(parseFloat(value + 'e' + precision)) + 'e-' + precision);
  }

  protected clampPositive(value: number): number {
    return value < 0 ? 0 : value;
  }
}
