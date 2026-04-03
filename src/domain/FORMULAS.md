# GrainCheck — Formula Reference

Complete mathematical description of all formulas used in grain quality deduction
calculations, with step-by-step worked examples for each country methodology and
a table of base indicators per national standard.

---

## Table of contents

1. [Legal documents reference](#1-legal-documents-reference)
2. [Base indicators by country and crop](#2-base-indicators-by-country-and-crop)
3. [Ukraine / Kazakhstan — Duval methodology](#3-ukraine--kazakhstan--duval-methodology)
4. [Brazil — CONAB/MAPA linear methodology](#4-brazil--conabmapa-linear-methodology)
5. [Comparison: Duval vs. linear deduction](#5-comparison-duval-vs-linear-deduction)

---

## 1. Legal documents reference

### Ukraine

| Document | Description |
|----------|-------------|
| **ДСТУ 3768:2019** «Пшениця. Технічні умови» | Ukrainian national standard for wheat quality. Establishes grain classes 1–6 with permissible limits for moisture, weed/grain impurity, protein, gluten, falling number, etc. |
| **Наказ Мінагрополітики України №661 від 13.10.2008** «Інструкція про ведення обліку й оформлення операцій із зерном і продуктами його переробки на хлібоприймальних та зернопереробних підприємствах» | Accounting instruction mandating the Duval write-off formula for credited (залікова) mass and tonne-percent (тонно-відсоток) billing. |

### Kazakhstan

| Document | Description |
|----------|-------------|
| **ГОСТ 9353-2016** «Пшеница. Технические условия» | Interstate standard adopted within the Eurasian Economic Union (ЕАЭС), applied as the operative wheat quality standard in the Republic of Kazakhstan. |
| **Правила ведения количественно-качественного учёта зерна** (RK) | Kazakhstani regulatory document governing grain accounting at grain-receiving and grain-processing enterprises, including credited-mass and write-off methodology. |

### Brazil

| Document | Description |
|----------|-------------|
| **CONAB** (Companhia Nacional de Abastecimento) **technical norms** | CONAB publishes operational norms (Normas de Armazenagem, Normas de Contrato de Guarda) governing grain storage, quality deductions, and the quebra técnica daily coefficient. The quebra técnica of 0.005%/day is the CONAB standard for soybeans. |
| **Instrução Normativa MAPA №12 de 28/03/2008** | Ministerial instruction from the Ministry of Agriculture, Livestock and Food Supply (Ministério da Agricultura, Pecuária e Abastecimento) establishing official identity and quality standards for wheat and other cereals, including permissible moisture and impurity limits per class (Tipos 1–3). |
| **Portaria MAPA №108 de 04/09/1991** | Ministerial decree establishing the official classification tables for soybeans, defining moisture, impurity, damaged grain, and other quality thresholds used as the reference basis for commercial deductions. |

---

## 2. Base indicators by country and crop

These are the "standard" values against which actual measurements are compared.
Deductions apply only when actual > base.

| Crop | Parameter | UA (ДСТУ 3768:2019) | KZ (ГОСТ 9353-2016) | BR (IN MAPA №12 / Portaria №108) |
|------|-----------|---------------------|---------------------|----------------------------------|
| Wheat | Moisture base | 14% | 14% | 14% |
| Wheat | Weed/trash impurity base | 1% | 1% | 1% |
| Wheat | Grain impurity base | 1% | 2% | — (combined impurity) |
| Barley | Moisture base | 14% | 14% | — |
| Barley | Weed/trash impurity base | 1% | 2% | — |
| Soybeans | Moisture base | — | — | 14% |
| Soybeans | Impurity base | — | — | 1% |
| Corn | Moisture base | 14% | 14% | 14% |
| Corn | Impurity base | 1% | 1% | 1% |

---

## 3. Ukraine / Kazakhstan — Duval methodology

### 3.1 Historical note

Ukraine and Kazakhstan use the same write-off methodology, inherited from Soviet
ГОСТ/Instruction norms. The Duval formula (named for a French agronomist whose
work was adopted in Soviet grain-accounting practice) correctly reflects the physics
of grain drying: removing moisture from wet grain concentrates the dry matter, so
each percentage point of moisture removed corresponds to a weight loss that is
slightly larger than 1% of the original mass.

### 3.2 Credited weight (залікова маса / зачётная масса)

The Duval formula is used for credited weight regardless of the tonne-percent
billing method chosen.

**Step 1 — Humidity loss percent (відсоток списання по вологості):**

```
H_loss = 100 × (H_actual − H_base) / (100 − H_base)
```

If `H_actual ≤ H_base`, set `H_loss = 0` (no deduction for below-base moisture).

**Step 2 — Trash/mixin loss percent (відсоток списання по смітній домішці),**
applied on the already-dried mass:

```
M_loss = (100 − H_loss) × (M_actual − M_base) / (100 − M_base)
```

If `M_actual ≤ M_base`, set `M_loss = 0`.

**Step 3 — Credited weight:**

```
W_credited = W_physical × (1 − H_loss/100 − M_loss/100)
```

**Combined single-step form (equivalent):**

```
W_credited = W_physical × [1 − (H_actual−H_base)/(100−H_base)]
                         × [1 − (M_actual−M_base)/(100−M_base)]
```

### 3.3 Worked example — Ukraine (wheat)

**Input:** H_actual = 16%, H_base = 14%, M_actual = 3%, M_base = 1%, W = 100 t

```
Step 1:  H_loss = 100 × (16 − 14) / (100 − 14)
               = 100 × 2 / 86
               = 200 / 86
               = 2.33%

Step 2:  M_loss = (100 − 2.33) × (3 − 1) / (100 − 1)
               = 97.67 × 2 / 99
               = 195.34 / 99
               = 1.97%

Step 3:  W_credited = 100 × (1 − (2.33 + 1.97) / 100)
                    = 100 × (1 − 0.0430)
                    = 100 × 0.9570
                    = 95.70 t
```

Write-off mass: 100 − 95.70 = **4.30 t**

### 3.4 Tonne-percent methods

A tonne-percent (тонно-відсоток, TP) is the billing unit for drying and cleaning
services. It equals the write-off percentage multiplied by the batch weight.

#### Method 1: Deviation (По відхиленню)

```
percent = actual − base
TP      = (actual − base) × weight
```

Example (humidity): `TP = (16 − 14) × 100 = 200 t·%`

Simple absolute difference. Lower charges for the grain owner. Does not account
for dry-matter concentration effect.

#### Method 2: Duval (По формулі Дюваля)

```
percent = 100 × (actual − base) / (100 − base)
TP      = [100 × (actual − base) / (100 − base)] × weight
```

Example (humidity): `TP = [100 × (16 − 14) / (100 − 14)] × 100 = 2.33 × 100 = 232.6 t·%`

Physically accurate: accounts for the fact that removing moisture from wetter grain
concentrates dry matter, so each percentage point removed costs more.

#### Method 3: DeviationWithDuvalWriteoff (По відхиленню з Дювалем для списання)

```
billing TP = (actual − base) × weight              ← deviation (cheaper for grain owner)
writeoff % = 100 × (actual − base) / (100 − base)  ← Duval (accurate physics)
```

The invoice uses the cheaper deviation value; the physical weight reduction between
processing steps (and final credited weight) uses the Duval value. Used by some
Ukrainian elevators as a compromise.

### 3.5 Processing orders

The order in which drying and cleaning are applied affects tonne-percent totals
because each operation reduces the batch weight that the next operation acts upon.

#### Independent

Both operations calculated on the full original weight:

```
TP_drying   = percent_drying(H_actual, H_base)  × W_input
TP_cleaning = percent_cleaning(M_actual, M_base) × W_input
```

#### DryingAfterCleaning (спочатку очистка, потім сушіння)

Cleaning first, drying on the reduced weight:

```
TP_cleaning   = percent(M_actual, M_base) × W_input
W_after_clean = W_input − (writeoff_M_% / 100) × W_input
TP_drying     = percent(H_actual, H_base) × W_after_clean
```

Where `writeoff_M_%` uses deviation (or Duval if `DeviationWithDuvalWriteoff`).

#### CleaningAfterDrying (спочатку сушіння, потім очистка)

Drying first, cleaning on the reduced weight:

```
TP_drying   = percent(H_actual, H_base) × W_input
W_after_dry = W_input − (writeoff_H_% / 100) × W_input
TP_cleaning = percent(M_actual, M_base) × W_after_dry
```

Where `writeoff_H_%` uses deviation (or Duval if `DeviationWithDuvalWriteoff`).

### 3.6 Storage basis types

| Type | Formula | Notes |
|------|---------|-------|
| **CreditedWeight** | `W_cred × days × rate` | W_cred uses Duval for both humidity and mixin |
| **PhysicalWeight** | `W_phys × days × rate` | No deductions; full intake weight |
| **PhysicalMinusDrying** | `(W_phys − W_phys × H_loss_duval/100) × days × rate` | Humidity deducted (Duval); mixin not deducted |

### 3.7 Numeric comparison — Deviation vs. Duval at different moisture levels

| H_actual | H_base | Deviation % | Duval % | Difference |
|----------|--------|-------------|---------|------------|
| 15%      | 14%    | 1.00%       | 1.16%   | +0.16%     |
| 16%      | 14%    | 2.00%       | 2.33%   | +0.33%     |
| 18%      | 14%    | 4.00%       | 4.65%   | +0.65%     |
| 20%      | 14%    | 6.00%       | 6.98%   | +0.98%     |
| 25%      | 14%    | 11.00%      | 12.79%  | +1.79%     |

The Duval deduction is always larger than the deviation deduction. The difference
grows as actual moisture departs further from the base.

---

## 4. Brazil — CONAB/MAPA linear methodology

> **Note:** Brazilian market will be implemented as a **separate standalone app**,
> not as part of this GrainCheck app. This section is kept as a reference for
> the future project. The architecture and domain logic from this app will be
> used as the foundation for the Brazilian version.

### 4.1 Key differences from UA/KZ

Brazil uses **simple linear deductions** — no Duval formula. Discounts are
applied as plain percentage differences. This approach is simpler but slightly
underestimates the true dry-matter write-off at higher moisture levels.

Additionally, Brazil introduces the **quebra técnica** (technical storage loss),
a time-based daily coefficient that accounts for biological and handling losses
during storage.

### 4.2 Credited weight (peso creditado)

**Desconto por umidade (moisture discount):**

```
discount_moisture (%) = max(0, H_actual − H_base)
```

**Desconto por impurezas (impurity discount):**

```
discount_impurity (%) = max(0, M_actual − M_base)
```

**Total discount and credited weight:**

```
total_discount (%) = discount_moisture + discount_impurity
W_credited = W_physical × (1 − total_discount / 100)
```

### 4.3 Quebra técnica (technical storage loss)

CONAB standard daily coefficient by crop:

| Crop | Daily coefficient |
|------|-------------------|
| Soybeans | 0.005% / day |
| Wheat | 0.005% / day |
| Corn | 0.003% / day |
| Rice | 0.004% / day |

Formula:

```
quebra_tecnica (%) = daily_coefficient × storage_days
W_after_storage    = W_credited × (1 − quebra_tecnica / 100)
```

Storage cost is then calculated on `W_after_storage`.

### 4.4 Tonne-percent charges (Brazil)

Drying and cleaning tonne-percents are simple products (no Duval amplification):

```
TP_drying   = discount_moisture × W_physical
TP_cleaning = discount_impurity × W_physical
```

### 4.5 Worked example — Brazil (soybeans)

**Input:** H_actual = 18%, H_base = 14%, M_actual = 3%, M_base = 1%,
W = 1 000 t, storage = 60 days

```
Moisture discount = 18 − 14 = 4%
Impurity discount = 3 − 1  = 2%
Total discount    = 4 + 2   = 6%

W_credited = 1 000 × (1 − 6/100)
           = 1 000 × 0.94
           = 940 t

Quebra técnica = 0.005 × 60 = 0.30%
W_after_storage = 940 × (1 − 0.30/100)
                = 940 × 0.9970
                = 937.18 t

TP_drying   = 4 × 1 000   = 4 000 t·%
TP_cleaning = 2 × 1 000   = 2 000 t·%
```

Write-off mass before storage loss: 1 000 − 940 = **60 t**
Additional storage loss (quebra técnica): 940 − 937.18 = **2.82 t**
Total effective write-off: **62.82 t**

---

## 5. Comparison: Duval vs. linear deduction

Using the Brazil example parameters (H=18%, H_base=14%, M=3%, M_base=1%, W=1 000 t)
calculated with both methodologies for comparison:

### Ukraine/Kazakhstan (Duval):

```
H_loss = 100 × (18 − 14) / (100 − 14) = 400 / 86 = 4.65%
M_loss = (100 − 4.65) × (3 − 1) / (100 − 1) = 95.35 × 2 / 99 = 1.93%
W_credited = 1 000 × (1 − (4.65 + 1.93) / 100)
           = 1 000 × 0.9342
           = 934.2 t
```

### Brazil (linear):

```
W_credited = 1 000 × (1 − 6/100) = 940 t
```

**Difference: 940 − 934.2 = 5.8 t (0.58%) more credited weight under Brazil's linear method.**

The Duval formula consistently produces a slightly smaller credited weight (i.e.,
a slightly larger deduction) than the linear method, because it correctly accounts
for the concentration of dry matter as moisture is removed. For grain owners,
the linear (Brazilian) method is marginally more favourable at elevated moisture
levels.

---

*This document is generated for reference and corresponds to the formula implementations
in `src/domain/engines/`. For the authoritative legal text, always refer to the original
regulatory documents listed in [Section 1](#1-legal-documents-reference).*
