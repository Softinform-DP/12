import { CalculationEngine } from './CalculationEngine';
import type { CalculationInput, CountryCode } from '../interfaces/types';

/**
 * Kazakhstan grain calculation engine.
 *
 * ## Regulatory basis
 *
 * ### Quality standards
 * - ГОСТ 9353-2016 «Пшеница. Технические условия» — Interstate standard for wheat,
 *   adopted within the Eurasian Economic Union (ЕАЭС) and applied as the operative
 *   quality standard in the Republic of Kazakhstan.
 *   Wheat base indicators per ГОСТ 9353-2016:
 *     - Moisture base (W₀): 14%
 *     - Weed impurity base: 1%
 *     - Grain impurity base: 2%
 *
 * - ГОСТ 28672-2019 «Ячмень. Технические условия» — Interstate standard for barley.
 *   Barley base indicators:
 *     - Moisture base (W₀): 14.5%
 *     - Weed impurity base: 2%
 *     - Grain impurity base: 2%
 *
 * ### Quantitative-qualitative accounting rules
 * «Правила ведения количественно-качественного учёта зерна» — Regulatory document
 * of the Republic of Kazakhstan governing grain accounting at grain-receiving and
 * grain-processing enterprises, including the methodology for computing write-offs
 * (натуральная убыль) and credited (зачётная) mass.
 *
 * All grain operations, quantitative-qualitative accounting, and documentation are
 * conducted in **physical weight** (физический вес) with accuracy to one kilogram.
 *
 * ## Historical note — Soviet heritage
 *
 * Kazakhstan and Ukraine use the same Duval-based write-off methodology, inherited
 * from Soviet ГОСТ/Instr norms. The formulas are numerically identical:
 *
 * Step 1 — Humidity loss percent:
 * ```
 *   H_loss = 100 × (H_actual − H_base) / (100 − H_base)
 * ```
 *
 * Step 2 — Trash/mixin loss percent (on already-dried mass):
 * ```
 *   M_loss = (100 − H_loss) × (M_actual − M_base) / (100 − M_base)
 * ```
 *
 * Step 3 — Credited weight:
 * ```
 *   W_credited = W_physical × (1 − H_loss/100 − M_loss/100)
 * ```
 *
 * ## Differences from Ukraine
 *
 * - The applicable quality standard is ГОСТ 9353-2016 (not ДСТУ 3768:2019).
 * - Barley standard is ГОСТ 28672-2019 (moisture base 14.5%, impurity base 2%).
 * - The accounting instruction is the Kazakhstani regulatory document, not
 *   Ukrainian accounting instructions (Наказ №661, скасовано 2017).
 * - Storage cost is always calculated on **physical weight** per KZ accounting rules.
 *
 * Supports all three processing orders and all three tonne-percent methods.
 * The full formula implementation is in {@link CalculationEngine}.
 */
export class KZEngine extends CalculationEngine {
  readonly country: CountryCode = 'KZ';

  /**
   * Override: Kazakhstan regulations require all storage accounting to be
   * conducted in physical weight (физический вес).
   *
   * Per «Правила ведения количественно-качественного учёта зерна»:
   * "Все операции с зерном ведутся в физическом весе с точностью до одного килограмма."
   */
  protected override calcStorageCost(input: CalculationInput, _creditedWeight: number): number {
    const { inputWeight, storageTime } = input;
    const storageRate = input.rates.storageRate;
    return this.round(inputWeight * storageTime * storageRate, 2);
  }
}
