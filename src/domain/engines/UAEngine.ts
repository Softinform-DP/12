import { CalculationEngine } from './CalculationEngine';
import type { CountryCode } from '../interfaces/types';

/**
 * Ukrainian grain calculation engine.
 *
 * ## Regulatory basis
 *
 * ### Quality standard
 * ДСТУ 3768:2019 «Пшениця. Технічні умови» — Ukrainian national standard for wheat
 * quality, establishing grain classes 1–6 with permissible limits for moisture,
 * weed/grain impurity, protein content, gluten content, etc.
 * Base indicators for wheat (classes 1–3) per ДСТУ 3768:2019:
 *   - Moisture base (W₀):       14%
 *   - Trash/weed impurity base: 1%
 *   - Grain impurity base:      1%  (combined trash base often cited as 1%)
 *
 * ### Accounting instruction
 * «Інструкція про ведення обліку й оформлення операцій із зерном і продуктами його
 * переробки на хлібоприймальних та зернопереробних підприємствах»
 * (Наказ Мінагрополітики №661 від 13.10.2008 — втратив чинність 21.05.2017).
 *
 * Актуальна нормативна база:
 * - Закон України «Про зерно та ринок зерна в Україні» №37-IV від 04.07.2002
 * - ДСТУ 3768:2019 «Пшениця. Технічні умови»
 * - Галузева практика елеваторів України зберігає формулу Дюваля як стандарт
 *   розрахунку залікової маси та тонно-відсотків.
 *
 * The Duval write-off formula remains the de-facto industry standard for computing
 * credited (залікова) weight and tonne-percent (тонно-відсоток) charges at
 * Ukrainian grain elevators.
 *
 * ## Duval formula (формула Дюваля)
 *
 * Step 1 — Humidity loss percent (відсоток списання по вологості):
 * ```
 *   H_loss = 100 × (H_actual − H_base) / (100 − H_base)
 * ```
 *
 * Step 2 — Trash/mixin loss percent (відсоток списання по смітній домішці),
 * applied on the already-dried mass:
 * ```
 *   M_loss = (100 − H_loss) × (M_actual − M_base) / (100 − M_base)
 * ```
 *
 * Step 3 — Credited weight (залікова маса):
 * ```
 *   W_credited = W_physical × (1 − H_loss/100 − M_loss/100)
 * ```
 *
 * Combined single-step form:
 * ```
 *   W_credited = W_physical × (1 − H_loss/100) × (1 − M_loss_raw/100)
 *   where M_loss_raw = (M_actual − M_base) × 100 / (100 − M_base)
 * ```
 *
 * ## Tonne-percent (тонно-відсоток)
 *
 * Tonne-percents are the billing unit for drying and cleaning services.
 * Three methods are supported (see {@link CalculationEngine}):
 *   - Deviation:                TP = (actual − base) × weight
 *   - Duval:                    TP = [100×(actual−base)/(100−base)] × weight
 *   - DeviationWithDuvalWriteoff: costs use deviation, weight writeoff uses Duval
 *
 * Supports all three processing orders and all three storage basis types.
 * This is the base implementation — {@link CalculationEngine} provides the
 * full UA/KZ formula implementation.
 */
export class UAEngine extends CalculationEngine {
  readonly country: CountryCode = 'UA';
}
