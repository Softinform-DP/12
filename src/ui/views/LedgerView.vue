<script setup lang="ts">
import { ref, computed, onMounted, nextTick, shallowRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useGrainLedgerStore, type GrainBalance } from '../stores/useGrainLedgerStore';
import { useElevatorStore } from '../stores/useElevatorStore';
import { useCultureStore } from '../stores/useCultureStore';
import { useNumberFormat } from '../composables/useNumberFormat';
import { useToast } from '../composables/useToast';
import SectionCard from '../components/SectionCard.vue';
import SwipeItem from '../components/SwipeItem.vue';
import AppInput from '../components/AppInput.vue';
import AppSelect from '../components/AppSelect.vue';
import BottomSheet from '../components/BottomSheet.vue';
import { useSettingsStore } from '../stores/useSettingsStore';
import { useConfirmSheet } from '../composables/useConfirmSheet';
import { paywall } from '../../services/Paywall';
import { ledgerPdfExport } from '../../services/LedgerPdfExport';
import type { GrainOperation } from '../../domain/interfaces/types';
import { hapticHeavy, hapticMedium, hapticLight } from '../../services/Haptics';
import PullToRefresh from '../components/PullToRefresh.vue';
import Skeleton from '../components/Skeleton.vue';

async function onPullRefresh(done: () => void) {
  // Task #10/4 — re-load operations + balances. Useful when storage cost
  // accrues over days (today's value differs from yesterday's).
  await Promise.all([
    ledger.load(),
    elevatorStore.load(),
    cultureStore.load(),
  ]).catch(() => {});
  done();
}

const { t } = useI18n();
const ledger = useGrainLedgerStore();
const elevatorStore = useElevatorStore();
const cultureStore = useCultureStore();
const nf = useNumberFormat();
const toast = useToast();
const settings = useSettingsStore();
const { confirm } = useConfirmSheet();

onMounted(async () => {
  await Promise.all([ledger.load(), elevatorStore.load(), cultureStore.load()]);
});

// ─── Filter ──────────────────────────────────────────────
const filterElevatorId = ref<string>('');

const filteredBalances = computed(() => {
  if (!filterElevatorId.value) return ledger.activeBalances;
  return ledger.activeBalances.filter(b => b.elevatorId === filterElevatorId.value);
});

const filteredArchivedBalances = computed(() => {
  if (!filterElevatorId.value) return ledger.archivedBalances;
  return ledger.archivedBalances.filter(b => b.elevatorId === filterElevatorId.value);
});

const showArchive = ref(false);

const elevatorFilterOptions = computed(() => [
  { value: '', label: t('ledger.allElevators') },
  ...elevatorStore.elevators.map(e => ({ value: e.id, label: e.name })),
]);

// ─── Duval formula ───────────────────────────────────────
function calcCreditedWeight(physW: number, hum: number, mix: number, baseH: number, baseM: number, isDispatch = false): number {
  let hLoss = 0;
  if (baseH < 100) hLoss = 100 * (hum - baseH) / (100 - baseH);
  if (!isDispatch && hLoss < 0) hLoss = 0;
  let mLoss = 0;
  if (baseM < 100) mLoss = (100 - hLoss) * (mix - baseM) / (100 - baseM);
  if (!isDispatch && mLoss < 0) mLoss = 0;
  let credited = physW * (1 - (hLoss + mLoss) / 100);
  // Grain in waste deduction (only when cleaning occurs)
  const giw = settings.grainInWastePercent;
  if (giw > 0 && mLoss > 0) {
    const wasteWeight = physW * mLoss / 100;
    credited -= wasteWeight * giw / 100;
  }
  return Math.round(credited * 1000) / 1000;
}

function getBaseIndicators(elevatorId: string, cultureName: string) {
  const culture = cultureStore.cultures.find(c => c.name === cultureName);
  const elevator = elevatorStore.elevators.find(e => e.id === elevatorId);
  // Priority: elevator per-culture override → culture default → elevator general → fallback
  const perCulture = culture && elevator?.cultureBaseIndicators?.[culture.id];
  return {
    baseHumidity: perCulture?.baseHumidity || culture?.baseHumidity || elevator?.baseHumidity || 14,
    baseMixin: perCulture?.baseMixin || culture?.baseMixin || elevator?.baseMixin || 2,
  };
}

// ─── Active form ─────────────────────────────────────────
// 'general' = top-level form (user picks elevator+culture)
// 'context' = within a balance card (elevator+culture locked)
type FormMode = null | 'general-receipt' | 'general-dispatch' | 'context-receipt' | 'context-dispatch';
const formMode = ref<FormMode>(null);

// Context: which balance card the form belongs to
const formContextElevatorId = ref('');
const formContextElevatorName = ref('');
const formContextCulture = ref('');

// Editable fields for general mode
const formElevatorId = ref('');
const formCulture = ref('');

// Shared form fields
const formWeight = ref<number | null>(null);
const formHumidity = ref<number | null>(null);
const formMixin = ref<number | null>(null);
const formPrice = ref<number | null>(null);
const formDate = ref(new Date().toISOString().slice(0, 10));
const formNote = ref('');

function resetFormFields() {
  formWeight.value = null;
  formHumidity.value = null;
  formMixin.value = null;
  formPrice.value = null;
  formDate.value = new Date().toISOString().slice(0, 10);
  formNote.value = '';
}

// Open general form (top-level)
function openGeneralForm(type: 'receipt' | 'dispatch') {
  const mode = `general-${type}` as FormMode;
  if (formMode.value === mode) { formMode.value = null; return; }
  formMode.value = mode;
  formElevatorId.value = filterElevatorId.value || '';
  formCulture.value = '';
  resetFormFields();
  // Close any expanded balance
  expandedKey.value = null;
  editingOpId.value = null;
}

// Open context form (inside a balance card)
function openContextForm(type: 'receipt' | 'dispatch', elevatorId: string, elevatorName: string, cultureName: string) {
  const mode = `context-${type}` as FormMode;
  if (formMode.value === mode && formContextElevatorId.value === elevatorId && formContextCulture.value === cultureName) {
    formMode.value = null;
    return;
  }
  formMode.value = mode;
  formContextElevatorId.value = elevatorId;
  formContextElevatorName.value = elevatorName;
  formContextCulture.value = cultureName;
  resetFormFields();
}

const isReceipt = computed(() => formMode.value === 'general-receipt' || formMode.value === 'context-receipt');
const isDispatch = computed(() => formMode.value === 'general-dispatch' || formMode.value === 'context-dispatch');
const isContextForm = computed(() => formMode.value?.startsWith('context') ?? false);

// Effective elevator & culture for current form
const effectiveElevatorId = computed(() => isContextForm.value ? formContextElevatorId.value : formElevatorId.value);
const effectiveCulture = computed(() => isContextForm.value ? formContextCulture.value : formCulture.value);

const formElevatorOptions = computed(() => [
  { value: '', label: '—' },
  ...elevatorStore.elevators.map(e => ({ value: e.id, label: e.name })),
]);

const receiptCultureOptions = computed(() => [
  { value: '', label: '—' },
  ...cultureStore.cultures.map(c => ({ value: c.name, label: c.name })),
]);

const dispatchCultureOptions = computed(() => {
  const cultures = new Set<string>();
  for (const b of ledger.activeBalances) {
    if (!formElevatorId.value || b.elevatorId === formElevatorId.value) {
      if (b.balance > 0) cultures.add(b.cultureName);
    }
  }
  return [{ value: '', label: '—' }, ...[...cultures].map(c => ({ value: c, label: c }))];
});

const formBase = computed(() => {
  if (!effectiveElevatorId.value || !effectiveCulture.value) return null;
  return getBaseIndicators(effectiveElevatorId.value, effectiveCulture.value);
});

const formCredited = computed(() => {
  if (!formWeight.value || !formBase.value) return null;
  const b = formBase.value;
  return calcCreditedWeight(
    formWeight.value,
    formHumidity.value ?? b.baseHumidity,
    formMixin.value ?? b.baseMixin,
    b.baseHumidity, b.baseMixin,
    isDispatch.value,
  );
});

// v72.3 fix — debounced snapshot (was: computed running on every keystroke,
// causing main-thread blocking flicker for big pools). 150ms idle = smooth
// typing without sacrificing freshness.
type SnapshotT = ReturnType<typeof ledger.getWriteOffSnapshot> | null;
const formWriteOffSnapshot = shallowRef<SnapshotT>(null);
let snapshotDebounceTimer: ReturnType<typeof setTimeout> | null = null;
watch(
  () => [
    isDispatch.value,
    effectiveElevatorId.value,
    effectiveCulture.value,
    formCredited.value,
  ],
  () => {
    if (!isDispatch.value || !effectiveElevatorId.value || !effectiveCulture.value || !formCredited.value) {
      formWriteOffSnapshot.value = null;
      return;
    }
    if (snapshotDebounceTimer) clearTimeout(snapshotDebounceTimer);
    snapshotDebounceTimer = setTimeout(() => {
      const elevator = elevatorStore.elevators.find(e => e.id === effectiveElevatorId.value);
      const storageRate = elevator?.rates.storageRate ?? 0;
      formWriteOffSnapshot.value = ledger.getWriteOffSnapshot(
        effectiveElevatorId.value,
        effectiveCulture.value,
        formCredited.value!,
        storageRate,
      );
    }, 150);
  },
  { immediate: true },
);

/** Full cost basis (purchase + storage + services) per credited tonne of the dispatched grain. */
const formWriteOffPrice = computed(() => {
  const s = formWriteOffSnapshot.value;
  if (!s) return 0;
  return Math.round((s.writeOffPurchasePerTonne + s.writeOffStoragePerTonne + s.writeOffServicesPerTonne) * 100) / 100;
});

/** Full cost basis in currency for the dispatched batch. */
const formWriteOffValue = computed(() => {
  const s = formWriteOffSnapshot.value;
  return s ? s.writeOffCostBasisTotal : 0;
});

/** Current balance in the target pool — used to validate dispatch doesn't exceed it (Task #R6). */
const formPoolBalance = computed(() => {
  if (!effectiveElevatorId.value || !effectiveCulture.value) return 0;
  const b = ledger.activeBalances.find(
    bal => bal.elevatorId === effectiveElevatorId.value && bal.cultureName === effectiveCulture.value,
  );
  return b?.balance ?? 0;
});

/** Dispatch over-weight detection (Task #R6).
 *  UI blocks submit when user requests more than the pool has — otherwise
 *  `getWriteOffSnapshot` would silently return zeros (defensive R1 guard)
 *  and the operation would save with empty cost basis. */
const formDispatchOverBalance = computed(() => {
  if (!isDispatch.value || !formCredited.value) return false;
  // Allow tiny float-precision over-shoot (0.001 t = 1 kg).
  return formCredited.value > formPoolBalance.value + 0.001;
});

const formCanSubmit = computed(() =>
  !!effectiveElevatorId.value && !!effectiveCulture.value && !!formWeight.value && formWeight.value > 0
    && !formDispatchOverBalance.value
);

async function submitForm() {
  if (!formCanSubmit.value || !formCredited.value) return;
  if (!paywall.canAddLedgerOperation()) {
    toast.show(t('settings.ledgerLimit'), 'info');
    return;
  }
  // Task #10/3 — medium impact at submit initiation (Apple HIG: medium for primary actions).
  // Success haptic auto-fires via toast.success.
  hapticMedium();
  const elId = effectiveElevatorId.value;
  const elevator = elevatorStore.elevators.find(e => e.id === elId);
  const elName = isContextForm.value ? formContextElevatorName.value : (elevator?.name ?? '');
  const culName = effectiveCulture.value;
  const b = formBase.value!;

  const common = {
    elevatorId: elId,
    elevatorName: elName,
    cultureName: culName,
    date: formDate.value,
    physicalWeight: formWeight.value!,
    creditedWeight: formCredited.value,
    humidity: formHumidity.value ?? b.baseHumidity,
    mixin: formMixin.value ?? b.baseMixin,
    note: formNote.value.trim() || undefined,
  };

  if (isReceipt.value) {
    const op = await ledger.addReceipt({
      ...common,
      pricePerTonne: formPrice.value && formPrice.value > 0 ? formPrice.value : undefined,
      totalValue: formPrice.value && formPrice.value > 0
        ? Math.round(formCredited.value * formPrice.value * 100) / 100 : undefined,
    });
    if (op) { toast.show(t('ledger.received'), 'success'); formMode.value = null; }
  } else {
    // Task #25 — full cost-basis snapshot at dispatch time.
    // Reuse the same computed snapshot that preview displays (Task #M1 — preview/save consistency).
    const snap = formWriteOffSnapshot.value
      ?? ledger.getWriteOffSnapshot(elId, culName, formCredited.value, elevator?.rates.storageRate ?? 0);

    // Sale price handling (note #2 from round 2):
    //   - If user entered sale price → totalValue = credited × sale, realized margin computed.
    //   - If empty → "neutral removal" (spoilage/transfer): totalValue/pricePerTonne stay undefined,
    //     realized margin = 0, salePriceProvided=false (UI badges differently).
    const userSalePrice = formPrice.value && formPrice.value > 0 ? formPrice.value : null;
    const salePriceProvided = userSalePrice !== null;
    const pricePerTonne = userSalePrice ?? undefined;
    const totalValue = userSalePrice !== null
      ? Math.round(formCredited.value * userSalePrice * 100) / 100
      : undefined;
    // For realized margin: when no sale price, treat revenue = cost basis (margin 0).
    const effectiveRevenue = totalValue ?? snap.writeOffCostBasisTotal;
    const realizedMargin = Math.round((effectiveRevenue - snap.writeOffCostBasisTotal) * 100) / 100;
    const realizedMarginPerTonne = formCredited.value > 0
      ? Math.round(realizedMargin / formCredited.value * 100) / 100
      : 0;

    const op = await ledger.addDispatch({
      ...common,
      pricePerTonne,
      totalValue,
      // Margin snapshot (task #23 fields)
      writeOffPurchasePerTonne: snap.writeOffPurchasePerTonne,
      writeOffStoragePerTonne: snap.writeOffStoragePerTonne,
      writeOffServicesPerTonne: snap.writeOffServicesPerTonne,
      writeOffCostBasisTotal: snap.writeOffCostBasisTotal,
      realizedMargin,
      realizedMarginPerTonne,
      valuationMethodUsed: snap.method,
      salePriceProvided,
    });
    if (op) { toast.show(t('ledger.dispatched'), 'success'); formMode.value = null; }
  }
}

// ─── Expanded balance & operations ───────────────────────
const expandedKey = ref<string | null>(null);
const editingOpId = ref<string | null>(null);

// Task #29 — inline market price edit on balance card.
const editingPriceKey = ref<string | null>(null);
const editingPriceValue = ref<number | null>(null);
const priceInputRef = ref<HTMLInputElement | null>(null);

function priceKey(elevatorId: string, cultureName: string): string {
  return `${elevatorId}::${cultureName}`;
}

async function startEditPrice(elevatorId: string, cultureName: string, currentPrice: number) {
  editingPriceKey.value = priceKey(elevatorId, cultureName);
  editingPriceValue.value = currentPrice > 0 ? currentPrice : null;
  // Task #T7.9 — autofocus + select-all on mobile so user types immediately.
  await nextTick();
  priceInputRef.value?.focus();
  priceInputRef.value?.select();
}

function cancelEditPrice() {
  editingPriceKey.value = null;
  editingPriceValue.value = null;
}

/** Task #T7.8 — strict numeric validation. v-model.number can yield '', NaN, or Infinity
 *  on empty / invalid input; without this guard those would persist as garbage. */
function isValidPrice(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0;
}

async function savePrice(elevatorId: string, cultureName: string) {
  // Guard: blur can fire AFTER an explicit cancel (Esc) or a successful save
  // when Vue unmounts the input. In both cases editingPriceKey was cleared,
  // so we re-check and bail to avoid double-save / stale write.
  if (editingPriceKey.value !== priceKey(elevatorId, cultureName)) return;
  const newPrice = editingPriceValue.value;
  if (!isValidPrice(newPrice)) {
    cancelEditPrice();
    return;
  }
  const elevator = elevatorStore.elevators.find(e => e.id === elevatorId);
  const culture = cultureStore.cultures.find(c => c.name === cultureName);
  if (!elevator || !culture) {
    toast.show(t('common.error'), 'error');
    cancelEditPrice();
    return;
  }
  // Per-elevator override (precedence over global culture price).
  const nextPrices = { ...(elevator.culturePrices ?? {}), [culture.id]: newPrice };
  const updated = await elevatorStore.update(elevatorId, { culturePrices: nextPrices });
  toast.show(t(updated ? 'ledger.priceUpdated' : 'common.error'), updated ? 'success' : 'error');
  cancelEditPrice();
}


const editPhysicalWeight = ref<number | null>(null);
const editHumidity = ref<number | null>(null);
const editMixin = ref<number | null>(null);
const editPricePerTonne = ref<number | null>(null);
const editDate = ref('');
const editNote = ref('');
const editType = ref('');
const editElevatorId = ref('');
const editCultureName = ref('');

function toggleOps(elevatorId: string, cultureName: string) {
  const key = `${elevatorId}::${cultureName}`;
  if (expandedKey.value === key) {
    expandedKey.value = null;
    editingOpId.value = null;
    formMode.value = null;
  } else {
    expandedKey.value = key;
    editingOpId.value = null;
    formMode.value = null;
  }
}

/** Get last cutoff for a key */
function getLastCutoff(elevatorId: string, cultureName: string): string | null {
  const key = `${elevatorId}::${cultureName}`;
  const cutoffs = ledger.archivedKeys.get(key);
  return cutoffs && cutoffs.length > 0 ? cutoffs[cutoffs.length - 1] : null;
}

/** Active operations (after last cutoff) */
function getOps(elevatorId: string, cultureName: string): GrainOperation[] {
  const lastCutoff = getLastCutoff(elevatorId, cultureName);
  return ledger.operations
    .filter(o => o.elevatorId === elevatorId && o.cultureName === cultureName && (!lastCutoff || o.createdAt > lastCutoff))
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
}

/** Operations for a specific archived period */
function getArchivedOps(b: { elevatorId: string; cultureName: string; periodFrom?: string; periodTo?: string }): GrainOperation[] {
  if (!b.periodTo) return [];
  return ledger.operations
    .filter(o =>
      o.elevatorId === b.elevatorId &&
      o.cultureName === b.cultureName &&
      o.createdAt <= b.periodTo! &&
      (!b.periodFrom || o.createdAt > b.periodFrom),
    )
    .sort((a, c) => c.date.localeCompare(a.date) || c.createdAt.localeCompare(a.createdAt));
}

function canUnarchive(b: { elevatorId: string; cultureName: string; periodTo?: string }): boolean {
  // Only the most recent archive can be unarchived, and only if no active balance exists
  const key = `${b.elevatorId}::${b.cultureName}`;
  const cutoffs = ledger.archivedKeys.get(key);
  if (!cutoffs || cutoffs.length === 0) return false;
  // Only allow unarchive of the last period
  if (b.periodTo !== cutoffs[cutoffs.length - 1]) return false;
  return !ledger.activeBalances.some(ab => ab.elevatorId === b.elevatorId && ab.cultureName === b.cultureName);
}

/**
 * Cost analysis for a balance card.
 *
 * Task #A9 — uses `getWriteOffSnapshot` so display is consistent with what dispatch
 * would ACTUALLY compute (same locked method, same storage attribution, same services).
 * Previously this function ran its own simple weighted average regardless of pool's
 * locked method, causing visible mismatches for FIFO-locked pools.
 *
 * Returns `null` if:
 *  - pool has no receipts (nothing to analyze)
 *  - any receipt is missing purchase price (incomplete data)
 *  - current balance is zero (nothing held)
 */
function getCostAnalysis(elevatorId: string, cultureName: string) {
  const elevator = elevatorStore.elevators.find(e => e.id === elevatorId);
  if (!elevator) return null;

  const lastCutoff = getLastCutoff(elevatorId, cultureName);
  const ops = ledger.operations.filter(o =>
    o.elevatorId === elevatorId && o.cultureName === cultureName && (!lastCutoff || o.createdAt > lastCutoff));
  const receipts = ops.filter(o => o.type === 'receipt');
  if (receipts.length === 0) return null;

  // Need at least purchase prices to show meaningful analysis.
  const hasAllPrices = receipts.every(r => r.pricePerTonne && r.pricePerTonne > 0);
  if (!hasAllPrices) return null;

  // Current pool balance — use it as the "what if I sold everything now" dispatch weight.
  const bal = ledger.activeBalances.find(b => b.elevatorId === elevatorId && b.cultureName === cultureName);
  if (!bal || bal.balance <= 0) return null;

  // Single source of truth: lock-aware snapshot.
  const storageRate = elevator.rates.storageRate ?? 0;
  const snap = ledger.getWriteOffSnapshot(elevatorId, cultureName, bal.balance, storageRate);

  const r2 = (v: number) => Math.round(v * 100) / 100;

  // Services data completeness — mirrors snapshot's mixed-pool guard.
  const hasAllServiceCosts = receipts.every(r => r.serviceCostPerTonne != null && r.serviceCostPerTonne > 0);

  // Sell price — per-elevator override > global culture history fallback.
  let sellPrice = 0;
  const culture = cultureStore.cultures.find(c => c.name === cultureName);
  if (elevator.culturePrices && culture) sellPrice = elevator.culturePrices[culture.id] ?? 0;
  if (!sellPrice && culture) sellPrice = cultureStore.getCurrentPrice(culture);

  // Full cost basis per tonne — derived from snapshot's per-balance total
  // (already includes all three components with the locked method's math).
  // Only meaningful when service data is complete; otherwise we lack a component.
  const fullCostPerTonne = hasAllServiceCosts
    ? r2(snap.writeOffCostBasisTotal / bal.balance)
    : null;

  const profitPerTonne = fullCostPerTonne !== null && sellPrice > 0
    ? r2(sellPrice - fullCostPerTonne)
    : null;

  return {
    avgPurchasePrice: snap.writeOffPurchasePerTonne,
    avgServiceCost: hasAllServiceCosts ? snap.writeOffServicesPerTonne : null,
    ongoingStoragePerTonne: snap.writeOffStoragePerTonne > 0 ? snap.writeOffStoragePerTonne : null,
    fullCostPerTonne,
    sellPrice,
    profitPerTonne,
    /** Task #A9 — for UI badge: which valuation method drove these numbers. */
    method: snap.method,
  };
}

const costAnalysisMap = computed(() => {
  const map = new Map<string, ReturnType<typeof getCostAnalysis>>();
  for (const b of ledger.activeBalances) {
    if (b.balance > 0) {
      const key = `${b.elevatorId}::${b.cultureName}`;
      map.set(key, getCostAnalysis(b.elevatorId, b.cultureName));
    }
  }
  return map;
});

function opTypeLabel(type: string): string { return t(`ledger.opType.${type}`); }

function formatDate(iso: string): string {
  const d = new Date(iso);
  return isNaN(d.getTime()) ? iso : d.toLocaleDateString();
}

async function startEdit(op: GrainOperation) {
  editingOpId.value = op.id;
  editPhysicalWeight.value = op.physicalWeight;
  editHumidity.value = op.humidity ?? null;
  editMixin.value = op.mixin ?? null;
  editPricePerTonne.value = op.pricePerTonne ?? null;
  editDate.value = op.date;
  editNote.value = op.note ?? '';
  editType.value = op.type;
  editElevatorId.value = op.elevatorId;
  editCultureName.value = op.cultureName;
  formMode.value = null; // close any open form
  // v72.2 fix: after edit-form mounts (next tick), scroll it into view so
  // user actually sees the inputs (was below-fold on small screens).
  await nextTick();
  const el = document.querySelector(`[data-op-id="${op.id}"] .edit-form`);
  if (el && 'scrollIntoView' in el) {
    (el as HTMLElement).scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
}

function cancelEdit() { editingOpId.value = null; }

const editBase = computed(() => {
  if (!editElevatorId.value || !editCultureName.value) return null;
  return getBaseIndicators(editElevatorId.value, editCultureName.value);
});

const editCredited = computed(() => {
  if (!editPhysicalWeight.value || !editBase.value) return null;
  const b = editBase.value;
  return calcCreditedWeight(
    editPhysicalWeight.value,
    editHumidity.value ?? b.baseHumidity,
    editMixin.value ?? b.baseMixin,
    b.baseHumidity, b.baseMixin,
    editType.value === 'dispatch',
  );
});

async function submitEdit() {
  if (!editingOpId.value || !editPhysicalWeight.value) return;
  const original = ledger.operations.find(o => o.id === editingOpId.value);
  if (!original) return;

  // Task #28 — block math-field edits on non-final operations.
  // Note-only changes are always permitted (no check needed for them).
  const mathChanged =
    original.physicalWeight !== editPhysicalWeight.value ||
    (original.humidity ?? null) !== (editHumidity.value ?? null) ||
    (original.mixin ?? null) !== (editMixin.value ?? null) ||
    original.date !== editDate.value ||
    (original.pricePerTonne ?? null) !== (editPricePerTonne.value ?? null);

  if (mathChanged) {
    const check = ledger.canEditMathFields(original.id);
    if (!check.ok) {
      toast.show(t('ledger.cantEditNonFinal', { count: check.blockingCount }), 'info');
      return;
    }
  }

  // Task #10/3 — medium impact on save tap (consistent with submitForm).
  hapticMedium();

  const cw = editCredited.value ?? editPhysicalWeight.value;
  const data: Partial<GrainOperation> = {
    physicalWeight: editPhysicalWeight.value,
    creditedWeight: cw,
    humidity: editHumidity.value ?? undefined,
    mixin: editMixin.value ?? undefined,
    date: editDate.value,
    note: editNote.value.trim() || undefined,
  };
  if (editType.value === 'receipt') {
    data.pricePerTonne = editPricePerTonne.value ?? undefined;
    data.totalValue = editPricePerTonne.value && editPricePerTonne.value > 0
      ? Math.round(cw * editPricePerTonne.value * 100) / 100 : undefined;
  }
  const updated = await ledger.updateOperation(editingOpId.value, data);
  toast.show(t(updated ? 'ledger.updated' : 'common.error'), updated ? 'success' : 'error');
  if (updated) editingOpId.value = null;
}

// ─── Delete ──────────────────────────────────────────────
async function deleteOperation(id: string) {
  // Task #28 — block delete of non-final operations to keep FIFO/cost-basis
  // consistent. User must delete newer ops first or create a compensating adjustment.
  const check = ledger.canDeleteOperation(id);
  if (!check.ok && check.blockingCount > 0) {
    toast.show(t('ledger.cantDeleteNonFinal', { count: check.blockingCount }), 'info');
    return;
  }

  // Task #10/3 — Apple HIG: heavy impact before showing destructive confirm.
  // Conveys "this is serious" before user has to read dialog.
  hapticHeavy();

  const ok = await confirm({
    title: t('ledger.confirmDelete'),
    destructive: true,
    confirmLabel: t('common.delete'),
  });
  if (!ok) return;
  const success = await ledger.remove(id);
  toast.show(t(success ? 'ledger.deleted' : 'common.error'), success ? 'success' : 'error');
  editingOpId.value = null;
}

// ─── Archive ─────────────────────────────────────────

// ─── Ledger preview ─────────────────────────────────
const previewOpen = ref(false);
const previewHtml = ref('');
const previewBalance = ref<GrainBalance | null>(null);

function getPreviewOps(bal: GrainBalance): GrainOperation[] {
  if (bal.periodTo) {
    // Archived balance — use period boundaries
    return getArchivedOps(bal);
  }
  // Active balance — use active ops
  return getOps(bal.elevatorId, bal.cultureName);
}

function getPreviewData() {
  if (!previewBalance.value) return null;
  const bal = previewBalance.value;
  const ops = getPreviewOps(bal);
  return { bal, ops };
}

function openLedgerPreview(bal: GrainBalance) {
  if (!paywall.canExport()) {
    toast.show(t('settings.exportLimit'), 'info');
    return;
  }
  previewBalance.value = bal;
  const data = getPreviewData();
  if (!data) return;
  previewHtml.value = ledgerPdfExport.buildHtml(data.bal, data.ops, settings.language, nf.currencySymbol.value);
  previewOpen.value = true;
}

async function previewShare() {
  const data = getPreviewData();
  if (!data) return;
  hapticLight(); // Task #10/3 — acknowledge tap, PDF gen is async
  try {
    await ledgerPdfExport.generate(data.bal, data.ops, settings.language, nf.currencySymbol.value);
  } catch (e) {
    console.error('Form 36 PDF share failed:', e);
    toast.show(t('common.error'), 'error');
  }
}

// v72.5 — Analysis preview state (mirrors Form 36 pattern).
const analysisPreviewOpen = ref(false);
const analysisPreviewHtml = ref('');
const analysisPreviewBal = ref<GrainBalance | null>(null);

/**
 * Task #31 — open «Аналіз партії» preview as HTML in BottomSheet.
 * User taps «Зберегти PDF» button inside sheet to actually export.
 */
function openAnalysisPreview(bal: GrainBalance) {
  const ca = costAnalysisMap.value.get(`${bal.elevatorId}::${bal.cultureName}`);
  if (!ca) {
    toast.show(t('common.error'), 'error');
    return;
  }
  hapticLight();
  const ops = getOps(bal.elevatorId, bal.cultureName);
  analysisPreviewBal.value = bal;
  analysisPreviewHtml.value = ledgerPdfExport.buildAnalysisHtml(bal, ops, ca, settings.language, nf.currencySymbol.value);
  analysisPreviewOpen.value = true;
}

/** Save preview as PDF (called from inside the BottomSheet share button). */
async function analysisPreviewShare() {
  const bal = analysisPreviewBal.value;
  if (!bal) return;
  if (!paywall.canExport()) {
    toast.show(t('settings.exportLimit'), 'info');
    return;
  }
  const ca = costAnalysisMap.value.get(`${bal.elevatorId}::${bal.cultureName}`);
  if (!ca) {
    toast.show(t('common.error'), 'error');
    return;
  }
  hapticLight();
  const ops = getOps(bal.elevatorId, bal.cultureName);
  try {
    await ledgerPdfExport.generateAnalysisReport(bal, ops, ca, settings.language, nf.currencySymbol.value);
  } catch (e) {
    console.error('Analysis PDF generation failed:', e);
    toast.show(t('common.error'), 'error');
  }
}

async function archiveBalance(elevatorId: string, elevatorName: string, cultureName: string) {
  // Task #10/3 — heavy impact before destructive confirm (Apple HIG).
  hapticHeavy();
  const ok = await confirm({
    title: t('ledger.confirmArchive', { elevator: elevatorName, culture: cultureName }),
    confirmLabel: t('ledger.archive'),
  });
  if (!ok) return;
  await ledger.archiveBalance(elevatorId, cultureName);
  toast.show(t('ledger.archiveDone'), 'success');
  expandedKey.value = null;
  formMode.value = null;
}

async function unarchive(elevatorId: string, cultureName: string) {
  await ledger.unarchiveBalance(elevatorId, cultureName);
  toast.show(t('ledger.unarchiveDone'), 'success');
}

// ─── Total ───────────────────────────────────────────────
const totalBalance = computed(() => {
  let w = 0, v = 0;
  for (const b of filteredBalances.value) { w += b.balance; v += b.totalValue; }
  return { weight: Math.round(w * 1000) / 1000, value: Math.round(v * 100) / 100 };
});

// Show general buttons only when no balance is expanded
const showGeneralButtons = computed(() => !expandedKey.value);
</script>

<template>
  <PullToRefresh @refresh="onPullRefresh">
  <div class="ledger-view">
    <h2>{{ t('ledger.title') }}</h2>

    <!-- Filter -->
    <AppSelect
      v-model="filterElevatorId"
      :label="t('history.elevator')"
      :options="elevatorFilterOptions"
    />

    <!-- General action buttons (when no balance card is expanded) -->
    <div v-if="showGeneralButtons" class="ledger-actions">
      <button
        class="btn-action btn-action--receive"
        :class="{ 'btn-action--active': formMode === 'general-receipt' }"
        @click="openGeneralForm('receipt')"
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
        {{ t('ledger.receive') }}
      </button>
      <button
        class="btn-action btn-action--dispatch"
        :class="{ 'btn-action--active': formMode === 'general-dispatch' }"
        @click="openGeneralForm('dispatch')"
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
        {{ t('ledger.dispatch') }}
      </button>
    </div>

    <!-- General form (top-level, elevator+culture editable) -->
    <SectionCard v-if="formMode?.startsWith('general')" :title="isReceipt ? t('ledger.receive') : t('ledger.dispatch')">
      <AppSelect v-model="formElevatorId" :label="t('history.elevator')" :options="formElevatorOptions" />
      <AppSelect v-model="formCulture" :label="t('calc.culture')" :options="isReceipt ? receiptCultureOptions : dispatchCultureOptions" />
      <!-- shared form body -->
      <template v-if="formElevatorId && formCulture">
        <div v-if="formBase" class="base-info">
          <span>{{ t('calc.baseHumidity') }}: {{ formBase.baseHumidity }}</span>
          <span>{{ t('calc.baseMixin') }}: {{ formBase.baseMixin }}</span>
        </div>
        <div class="input-grid">
          <AppInput v-model="formWeight" :label="t('ledger.physicalWeightLabel')" :min="0" :intDigits="6" :decDigits="3" suffix="т" />
          <div class="form-group">
            <label class="form-label">{{ t('cultures.priceDate') }}</label>
            <input v-model="formDate" type="date" class="form-input" />
          </div>
        </div>
        <div class="input-grid">
          <AppInput v-model="formHumidity" :label="t('ledger.humidityLabel')" :min="0" :max="100" :intDigits="2" :decDigits="2" suffix="%" :placeholder="formBase ? String(formBase.baseHumidity) : ''" />
          <AppInput v-model="formMixin" :label="t('ledger.mixinLabel')" :min="0" :max="100" :intDigits="2" :decDigits="2" suffix="%" :placeholder="formBase ? String(formBase.baseMixin) : ''" />
        </div>
        <AppInput v-model="formPrice" :label="isReceipt ? t('calc.grainPrice') : t('ledger.salePrice')" :min="0" :intDigits="8" :decDigits="2" :suffix="nf.currencySymbol.value + '/т'" :placeholder="isDispatch ? t('ledger.salePricePlaceholder') : ''" />
        <div class="form-group">
          <label class="form-label">{{ t('ledger.note') }}</label>
          <textarea v-model="formNote" class="form-input form-textarea" rows="1" :placeholder="t('ledger.notePlaceholder')"></textarea>
        </div>
        <div v-if="formCredited !== null && formWeight" class="form-preview">
          <div class="form-preview-row">
            <span>{{ t('ledger.creditedWeightPreview') }}</span>
            <span class="form-preview-val">{{ nf.formatNumber(formCredited, 3) }} т</span>
          </div>
          <div class="form-preview-sub">{{ nf.formatNumber(formWeight, 3) }} т → {{ nf.formatNumber(formCredited, 3) }} т</div>
          <div v-if="isDispatch && formWriteOffValue > 0" class="form-preview-row">
            <span>
              {{ t('ledger.writeOffValue') }}
              <small style="opacity:0.7;display:block;font-size:11px;">
                {{ t('ledger.writeOffValueHint') }}
                <!-- Method hint only when pool is locked to a non-default method (avoid noise) -->
                <template v-if="formWriteOffSnapshot && formWriteOffSnapshot.method !== settings.valuationMethod">
                  · {{ t('dashboard.method') }}: <strong>{{ t(`dashboard.method_${formWriteOffSnapshot.method}`) }}</strong>
                </template>
              </small>
            </span>
            <span class="form-preview-val">≈ {{ nf.formatMoney(formWriteOffValue) }}</span>
          </div>
          <div v-if="formDispatchOverBalance" class="form-preview-row" style="color:var(--color-error);font-weight:600;">
            <span>{{ t('ledger.overBalanceWarn', { balance: nf.formatNumber(formPoolBalance, 3) }) }}</span>
          </div>
          <div v-if="isReceipt && formPrice && formPrice > 0" class="form-preview-row">
            <span>{{ t('ledger.value') }}</span>
            <span class="form-preview-val">≈ {{ nf.formatMoney(Math.round(formCredited * formPrice * 100) / 100) }}</span>
          </div>
        </div>
        <button class="btn btn-primary btn-block" :disabled="!formCanSubmit" @click="submitForm">{{ t('ledger.writeToRegister') }}</button>
      </template>
    </SectionCard>

    <!-- Skeleton on FIRST load only (loading + no data yet). Refresh keeps existing UI. -->
    <Skeleton v-if="ledger.loading && ledger.operations.length === 0" :rows="3" :label="t('ledger.title')" />

    <!-- Total -->
    <div v-if="filteredBalances.length > 0" class="total-row">
      <span>{{ t('ledger.totalBalance') }}:</span>
      <span class="total-value">{{ nf.formatNumber(totalBalance.weight, 3) }} т</span>
      <span v-if="totalBalance.value > 0" class="total-money">≈ {{ nf.formatMoney(totalBalance.value) }}</span>
    </div>

    <!-- Empty: only when load finished and truly no data -->
    <div v-if="!ledger.loading && filteredBalances.length === 0 && !formMode" class="empty-state">
      {{ t('ledger.empty') }}
    </div>

    <!-- Balance cards -->
    <SwipeItem
      v-for="(b, bIdx) in filteredBalances"
      :key="b.elevatorId + '::' + b.cultureName"
      :actions-width="200"
      :left-actions-width="100"
      :disabled="expandedKey === b.elevatorId + '::' + b.cultureName"
    >
    <SectionCard :class="{ 'balance-card--alt': bIdx % 2 === 1 }">
      <div class="balance-card" @click="toggleOps(b.elevatorId, b.cultureName)">
        <div class="balance-header">
          <span class="balance-elevator">{{ b.elevatorName }}</span>
          <span class="balance-culture">{{ b.cultureName }}</span>
        </div>
        <div class="balance-grid">
          <div class="balance-item">
            <span class="balance-label">{{ t('ledger.received') }}</span>
            <span class="balance-num">{{ nf.formatNumber(b.totalCredited, 3) }}</span>
          </div>
          <div class="balance-item">
            <span class="balance-label">{{ t('ledger.dispatched') }}</span>
            <span class="balance-num">{{ nf.formatNumber(b.totalDispatched, 3) }}</span>
          </div>
        </div>
        <div class="balance-row-hl">
          <span class="balance-label">{{ t('ledger.balance') }}</span>
          <span class="balance-num balance-num--primary">{{ nf.formatNumber(b.balance, 3) }} {{ t('calc.unitTonne') }}</span>
          <span v-if="b.avgPricePerTonne > 0" class="balance-value">{{ nf.formatMoney(b.totalValue) }}</span>
        </div>

        <!-- Inline cost analysis -->
        <div v-if="b.balance > 0 && costAnalysisMap.get(b.elevatorId + '::' + b.cultureName)" class="cost-analysis">
          <!-- Task #A9 — method indicator shown ONLY when pool is locked to a
               method that differs from current Settings.valuationMethod
               (i.e. real signal: "this pool's math is different than the default").
               Otherwise hidden — no permanent noise on every card. -->
          <div
            v-if="costAnalysisMap.get(b.elevatorId + '::' + b.cultureName)!.method !== settings.valuationMethod"
            class="cost-method-badge"
            :class="`cost-method-badge--${costAnalysisMap.get(b.elevatorId + '::' + b.cultureName)!.method}`"
          >
            <span>{{ t('dashboard.method') }}:</span>
            <strong>{{ t(`dashboard.method_${costAnalysisMap.get(b.elevatorId + '::' + b.cultureName)!.method}`) }}</strong>
          </div>
          <div class="cost-row">
            <span class="cost-label">{{ t('dashboard.purchasePrice') }}</span>
            <span class="cost-val">{{ nf.formatMoney(costAnalysisMap.get(b.elevatorId + '::' + b.cultureName)!.avgPurchasePrice) }}{{ t('calc.unitPerTonne') }}</span>
          </div>
          <div v-if="costAnalysisMap.get(b.elevatorId + '::' + b.cultureName)!.avgServiceCost !== null" class="cost-row">
            <span class="cost-label">{{ t('dashboard.serviceCost') }}</span>
            <span class="cost-val">+{{ nf.formatMoney(costAnalysisMap.get(b.elevatorId + '::' + b.cultureName)!.avgServiceCost!) }}{{ t('calc.unitPerTonne') }}</span>
          </div>
          <div v-if="costAnalysisMap.get(b.elevatorId + '::' + b.cultureName)!.ongoingStoragePerTonne !== null" class="cost-row">
            <span class="cost-label">{{ t('dashboard.storageCost') }}</span>
            <span class="cost-val">+{{ nf.formatMoney(costAnalysisMap.get(b.elevatorId + '::' + b.cultureName)!.ongoingStoragePerTonne!) }}{{ t('calc.unitPerTonne') }}</span>
          </div>
          <div v-if="costAnalysisMap.get(b.elevatorId + '::' + b.cultureName)!.fullCostPerTonne !== null" class="cost-row cost-row--basis">
            <span class="cost-label cost-label--bold">{{ t('dashboard.fullCost') }}</span>
            <span class="cost-val cost-val--bold">{{ nf.formatMoney(costAnalysisMap.get(b.elevatorId + '::' + b.cultureName)!.fullCostPerTonne!) }}{{ t('calc.unitPerTonne') }}</span>
          </div>
          <!-- Task #29 — inline-editable market price.
               Minimalism: input only, no buttons. Enter saves, Esc cancels,
               blur saves (or cancels if value invalid). Dotted underline cue. -->
          <div class="cost-row cost-row--market">
            <span class="cost-label">{{ t('dashboard.marketPrice') }}</span>
            <template v-if="editingPriceKey === priceKey(b.elevatorId, b.cultureName)">
              <input
                ref="priceInputRef"
                type="number"
                inputmode="decimal"
                class="cost-price-input"
                v-model.number="editingPriceValue"
                step="1"
                min="0"
                @keydown.enter="savePrice(b.elevatorId, b.cultureName)"
                @keydown.escape="cancelEditPrice"
                @blur="savePrice(b.elevatorId, b.cultureName)"
                @click.stop
              />
            </template>
            <span
              v-else
              class="cost-val cost-val--editable"
              role="button"
              tabindex="0"
              :aria-label="t('dashboard.marketPrice')"
              @click.stop="startEditPrice(b.elevatorId, b.cultureName, costAnalysisMap.get(b.elevatorId + '::' + b.cultureName)!.sellPrice)"
              @keydown.enter.prevent="startEditPrice(b.elevatorId, b.cultureName, costAnalysisMap.get(b.elevatorId + '::' + b.cultureName)!.sellPrice)"
              @keydown.space.prevent="startEditPrice(b.elevatorId, b.cultureName, costAnalysisMap.get(b.elevatorId + '::' + b.cultureName)!.sellPrice)"
            >
              <template v-if="costAnalysisMap.get(b.elevatorId + '::' + b.cultureName)!.sellPrice > 0">
                {{ nf.formatMoney(costAnalysisMap.get(b.elevatorId + '::' + b.cultureName)!.sellPrice) }}{{ t('calc.unitPerTonne') }}
              </template>
              <template v-else>
                <em style="opacity:0.6;">{{ t('dashboard.marketPriceTap') }}</em>
              </template>
            </span>
          </div>
          <div v-if="costAnalysisMap.get(b.elevatorId + '::' + b.cultureName)!.profitPerTonne !== null" class="cost-row" :class="costAnalysisMap.get(b.elevatorId + '::' + b.cultureName)!.profitPerTonne! >= 0 ? 'cost-row--profit' : 'cost-row--loss'">
            <span class="cost-label cost-label--bold">{{ t('dashboard.profitLoss') }}</span>
            <span class="cost-val cost-val--bold">{{ costAnalysisMap.get(b.elevatorId + '::' + b.cultureName)!.profitPerTonne! >= 0 ? '+' : '' }}{{ nf.formatMoney(costAnalysisMap.get(b.elevatorId + '::' + b.cultureName)!.profitPerTonne!) }}{{ t('calc.unitPerTonne') }}</span>
          </div>
        </div>
      </div>

      <!-- Expanded: operations + context action buttons -->
      <template v-if="expandedKey === b.elevatorId + '::' + b.cultureName">
        <!-- Context action buttons -->
        <div class="context-actions">
          <button
            class="btn-ctx btn-ctx--receive"
            :class="{ 'btn-ctx--active': formMode === 'context-receipt' && formContextElevatorId === b.elevatorId && formContextCulture === b.cultureName }"
            @click.stop="openContextForm('receipt', b.elevatorId, b.elevatorName, b.cultureName)"
            :title="t('ledger.receive')"
          ><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg></button>
          <button
            v-if="b.balance > 0"
            class="btn-ctx btn-ctx--dispatch"
            :class="{ 'btn-ctx--active': formMode === 'context-dispatch' && formContextElevatorId === b.elevatorId && formContextCulture === b.cultureName }"
            @click.stop="openContextForm('dispatch', b.elevatorId, b.elevatorName, b.cultureName)"
            :title="t('ledger.dispatch')"
          ><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg></button>
        </div>

        <!-- Context form (elevator+culture locked) -->
        <div
          v-if="formMode?.startsWith('context') && formContextElevatorId === b.elevatorId && formContextCulture === b.cultureName"
          class="context-form"
        >
          <div v-if="formBase" class="base-info">
            <span>{{ t('calc.baseHumidity') }}: {{ formBase.baseHumidity }}</span>
            <span>{{ t('calc.baseMixin') }}: {{ formBase.baseMixin }}</span>
          </div>
          <div class="input-grid">
            <AppInput v-model="formWeight" :label="t('ledger.physicalWeightLabel')" :min="0" :intDigits="6" :decDigits="3" suffix="т" />
            <div class="form-group">
              <label class="form-label">{{ t('cultures.priceDate') }}</label>
              <input v-model="formDate" type="date" class="form-input" />
            </div>
          </div>
          <div class="input-grid">
            <AppInput v-model="formHumidity" :label="t('ledger.humidityLabel')" :min="0" :max="100" :intDigits="2" :decDigits="2" suffix="%" :placeholder="formBase ? String(formBase.baseHumidity) : ''" />
            <AppInput v-model="formMixin" :label="t('ledger.mixinLabel')" :min="0" :max="100" :intDigits="2" :decDigits="2" suffix="%" :placeholder="formBase ? String(formBase.baseMixin) : ''" />
          </div>
          <AppInput v-model="formPrice" :label="isReceipt ? t('calc.grainPrice') : t('ledger.salePrice')" :min="0" :intDigits="8" :decDigits="2" :suffix="nf.currencySymbol.value + '/т'" :placeholder="isDispatch ? t('ledger.salePricePlaceholder') : ''" />
          <div class="form-group">
            <label class="form-label">{{ t('ledger.note') }}</label>
            <textarea v-model="formNote" class="form-input form-textarea" rows="1" :placeholder="t('ledger.notePlaceholder')"></textarea>
          </div>
          <div v-if="formCredited !== null && formWeight" class="form-preview">
            <div class="form-preview-row">
              <span>{{ t('ledger.creditedWeightPreview') }}</span>
              <span class="form-preview-val">{{ nf.formatNumber(formCredited, 3) }} т</span>
            </div>
            <div class="form-preview-sub">{{ nf.formatNumber(formWeight, 3) }} т → {{ nf.formatNumber(formCredited, 3) }} т</div>
            <div v-if="isDispatch && formWriteOffValue > 0" class="form-preview-row">
              <span>{{ t('ledger.writeOffValue') }}</span>
              <span class="form-preview-val">≈ {{ nf.formatMoney(formWriteOffValue) }}</span>
            </div>
            <div v-if="isReceipt && formPrice && formPrice > 0" class="form-preview-row">
              <span>{{ t('ledger.value') }}</span>
              <span class="form-preview-val">≈ {{ nf.formatMoney(Math.round(formCredited * formPrice * 100) / 100) }}</span>
            </div>
          </div>
          <button class="btn btn-primary btn-block" :disabled="!formCanSubmit" @click="submitForm">{{ t('ledger.writeToRegister') }}</button>
        </div>

        <!-- Operations list — TransitionGroup fades in newly-added ops (M3 short3 150ms) -->
        <TransitionGroup name="op-list" tag="div" class="ops-list">
          <SwipeItem
            v-for="op in getOps(b.elevatorId, b.cultureName)"
            :key="op.id"
            :actions-width="140"
            :disabled="editingOpId === op.id"
          >
            <div class="op-row" :class="'op-row--' + op.type" :data-op-id="op.id">
            <!-- Info mode -->
            <template v-if="editingOpId !== op.id">
              <div class="op-row-header">
                <span class="op-type-badge">{{ opTypeLabel(op.type) }}</span>
                <span class="op-date">{{ formatDate(op.date) }}</span>
              </div>
              <div class="op-row-details">
                <span class="op-phys">{{ op.type === 'dispatch' ? '−' : '+' }}{{ nf.formatNumber(op.physicalWeight, 3) }} т</span>
                <span v-if="op.humidity != null || op.mixin != null" class="op-quality">{{ op.humidity != null ? op.humidity + '%' : '' }}{{ op.humidity != null && op.mixin != null ? ' / ' : '' }}{{ op.mixin != null ? op.mixin + '%' : '' }}</span>
                <span class="op-arrow">→</span>
                <span class="op-cred">{{ nf.formatNumber(op.creditedWeight, 3) }} т</span>
                <span v-if="op.pricePerTonne" class="op-price">{{ nf.formatMoney(op.pricePerTonne) }}/т</span>
              </div>
              <div v-if="op.note" class="op-note">{{ op.note }}</div>
            </template>
            <!-- Edit mode -->
            <template v-else>
              <div class="edit-form">
                <div class="edit-form-header">
                  <span class="op-type-badge">{{ opTypeLabel(op.type) }}</span>
                </div>
                <div class="input-grid">
                  <AppInput v-model="editPhysicalWeight" :label="t('ledger.physicalWeightLabel')" :min="0" :intDigits="6" :decDigits="3" suffix="т" />
                  <div class="form-group">
                    <label class="form-label">{{ t('cultures.priceDate') }}</label>
                    <input v-model="editDate" type="date" class="form-input" />
                  </div>
                </div>
                <div class="input-grid">
                  <AppInput v-model="editHumidity" :label="t('ledger.humidityLabel')" :min="0" :max="100" :intDigits="2" :decDigits="2" suffix="%" />
                  <AppInput v-model="editMixin" :label="t('ledger.mixinLabel')" :min="0" :max="100" :intDigits="2" :decDigits="2" suffix="%" />
                </div>
                <AppInput v-if="editType === 'receipt'" v-model="editPricePerTonne" :label="t('calc.grainPrice')" :min="0" :intDigits="8" :decDigits="2" :suffix="nf.currencySymbol.value + '/т'" />
                <div class="form-group">
                  <label class="form-label">{{ t('ledger.note') }}</label>
                  <textarea v-model="editNote" class="form-input form-textarea" rows="1" :placeholder="t('ledger.notePlaceholder')"></textarea>
                </div>
                <div v-if="editCredited !== null" class="form-preview">
                  <div class="form-preview-row">
                    <span>{{ t('ledger.creditedWeightPreview') }}</span>
                    <span class="form-preview-val">{{ nf.formatNumber(editCredited, 3) }} т</span>
                  </div>
                </div>
                <div class="edit-form-actions">
                  <button class="btn btn-secondary btn-sm" @click.stop="cancelEdit()">{{ t('common.cancel') }}</button>
                  <button class="btn btn-primary btn-sm" @click.stop="submitEdit()" :disabled="!editPhysicalWeight">{{ t('common.save') }}</button>
                </div>
              </div>
            </template>
            </div>
            <template #actions>
              <button class="swipe-btn-edit" @click="startEdit(op)">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
                {{ t('common.edit') }}
              </button>
              <button class="swipe-btn-delete" @click="deleteOperation(op.id)">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
                {{ t('common.delete') }}
              </button>
            </template>
          </SwipeItem>
        </TransitionGroup>
      </template>
    </SectionCard>
      <!-- v72.1 fix: split actions on both sides so 3 buttons don't overflow.
           LEFT swipe (right-reveal) → archive (destructive-ish, single action).
           RIGHT swipe (left-reveal) → preview + analysis (informational pair). -->
      <template #left-actions>
        <button class="swipe-btn-archive" @click="archiveBalance(b.elevatorId, b.elevatorName, b.cultureName)">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="21 8 21 21 3 21 3 8"/><rect x="1" y="3" width="22" height="5"/><line x1="10" y1="12" x2="14" y2="12"/></svg>
          {{ t('ledger.archive') }}
        </button>
      </template>
      <template #actions>
        <button class="swipe-btn-preview" @click="openLedgerPreview(b)">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>
          {{ t('ledger.preview') }}
        </button>
        <button class="swipe-btn-analysis" @click="openAnalysisPreview(b)">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3v18h18"/><path d="M7 14l4-4 4 4 5-5"/></svg>
          {{ t('ledger.analysis') }}
        </button>
      </template>
    </SwipeItem>

    <!-- Archive toggle -->
    <div v-if="filteredArchivedBalances.length > 0" class="archive-toggle">
      <button class="btn-link" @click="showArchive = !showArchive">
        {{ showArchive ? t('ledger.hideArchive') : t('ledger.showArchive') }}
        ({{ filteredArchivedBalances.length }})
      </button>
    </div>

    <!-- Archived balances -->
    <template v-if="showArchive">
      <SwipeItem
        v-for="(b, idx) in filteredArchivedBalances"
        :key="'arch-' + b.elevatorId + '::' + b.cultureName + '::' + (b.periodTo || idx)"
        :actions-width="canUnarchive(b) ? 100 : 0"
      >
        <SectionCard class="archived-card" :collapsible="true" :collapsed="true" :title="b.elevatorName + ' — ' + b.cultureName">
          <div class="balance-card">
            <div class="balance-grid">
              <div class="balance-item">
                <span class="balance-label">{{ t('ledger.received') }}</span>
                <span class="balance-num">{{ nf.formatNumber(b.totalCredited, 3) }}</span>
              </div>
              <div class="balance-item">
                <span class="balance-label">{{ t('ledger.dispatched') }}</span>
                <span class="balance-num">{{ nf.formatNumber(b.totalDispatched, 3) }}</span>
              </div>
            </div>
            <div class="balance-row-hl">
              <span class="balance-label">{{ t('ledger.balance') }}</span>
              <span class="balance-num balance-num--primary">{{ nf.formatNumber(b.balance, 3) }} {{ t('calc.unitTonne') }}</span>
            </div>
            <!-- Archived operations -->
            <div class="ops-list">
              <div
                v-for="op in getArchivedOps(b)"
                :key="op.id"
                class="op-row" :class="'op-row--' + op.type"
              >
                <div class="op-row-header">
                  <span class="op-type-badge">{{ opTypeLabel(op.type) }}</span>
                  <span class="op-date">{{ formatDate(op.date) }}</span>
                </div>
                <div class="op-row-details">
                  <span class="op-phys">{{ op.type === 'dispatch' ? '−' : '+' }}{{ nf.formatNumber(op.physicalWeight, 3) }} т</span>
                  <span v-if="op.humidity != null || op.mixin != null" class="op-quality">{{ op.humidity != null ? op.humidity + '%' : '' }}{{ op.humidity != null && op.mixin != null ? ' / ' : '' }}{{ op.mixin != null ? op.mixin + '%' : '' }}</span>
                  <span class="op-arrow">→</span>
                  <span class="op-cred">{{ nf.formatNumber(op.creditedWeight, 3) }} т</span>
                  <span v-if="op.pricePerTonne" class="op-price">{{ nf.formatMoney(op.pricePerTonne) }}/т</span>
                </div>
                <div v-if="op.note" class="op-note">{{ op.note }}</div>
              </div>
            </div>
          </div>
        </SectionCard>
        <template v-if="canUnarchive(b)" #actions>
          <button class="swipe-btn-edit" @click="unarchive(b.elevatorId, b.cultureName)">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="21 8 21 21 3 21 3 8"/><rect x="1" y="3" width="22" height="5"/><polyline points="12 16 12 10"/><polyline points="9 13 12 10 15 13"/></svg>
            {{ t('ledger.unarchive') }}
          </button>
        </template>
      </SwipeItem>
    </template>

    <!-- Ledger preview bottom sheet -->
    <BottomSheet :open="previewOpen" :title="t('ledger.preview')" @close="previewOpen = false">
      <iframe class="preview-frame" :srcdoc="previewHtml" sandbox="allow-same-origin"></iframe>
      <div class="preview-actions">
        <button class="btn btn-primary" @click="previewShare()">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/></svg>
          {{ t('common.share') }}
        </button>
      </div>
    </BottomSheet>

    <!-- v72.5 — Analysis preview bottom sheet -->
    <BottomSheet :open="analysisPreviewOpen" :title="t('ledger.analysis')" @close="analysisPreviewOpen = false">
      <iframe class="preview-frame" :srcdoc="analysisPreviewHtml" sandbox="allow-same-origin"></iframe>
      <div class="preview-actions">
        <button class="btn btn-primary" @click="analysisPreviewShare()">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/></svg>
          {{ t('common.share') }}
        </button>
      </div>
    </BottomSheet>
  </div>
  </PullToRefresh>
</template>

<style scoped>
.ledger-view { padding: 12px; padding-bottom: 60px; }
h2 { font-size: 20px; margin: 0 0 10px 0; }

/* Action buttons */
.ledger-actions { display: flex; gap: 8px; margin: 12px 0; }
.btn-action {
  flex: 1; display: flex; align-items: center; justify-content: center; gap: 6px;
  padding: 12px 16px; min-height: 48px; box-sizing: border-box;
  border: 2px solid var(--color-border); border-radius: 10px;
  background: var(--color-card-bg, #fff); font-size: 15px; font-weight: 600;
  cursor: pointer; color: var(--color-text); transition: all 0.15s;
}
.btn-action--receive { border-color: #c8e6c9; color: #2e7d32; }
.btn-action--receive.btn-action--active, .btn-action--receive:active { background: #e8f5e9; border-color: #2e7d32; }
.btn-action--dispatch { border-color: #ffe0b2; color: #e65100; }
.btn-action--dispatch.btn-action--active, .btn-action--dispatch:active { background: #fff3e0; border-color: #e65100; }

/* Context buttons (inside expanded balance) */
.context-actions { display: flex; gap: 8px; margin: 8px 0; padding-top: 8px; border-top: 1px dashed var(--color-border); flex-wrap: wrap; }
.btn-ctx {
  display: flex; align-items: center; justify-content: center;
  width: 44px; height: 44px; border: 1.5px solid var(--color-border); border-radius: 10px;
  background: transparent; cursor: pointer; transition: all 0.15s; flex: 0 0 auto;
}
.btn-ctx svg { display: block; }
.btn-ctx--receive { color: #2e7d32; border-color: #c8e6c9; }
.btn-ctx--receive.btn-ctx--active { background: #e8f5e9; border-color: #2e7d32; }
.btn-ctx--dispatch { color: #e65100; border-color: #ffe0b2; }
.btn-ctx--dispatch.btn-ctx--active { background: #fff3e0; border-color: #e65100; }
.btn-ctx--preview { color: #1565c0; border-color: #bbdefb; margin-left: auto; }
.btn-ctx--archive { color: var(--color-text-secondary); border-color: var(--color-border); }

.context-form { padding: 8px 0 4px; }

/* Cost analysis (inline on balance cards) */
.cost-analysis {
  margin-top: 8px; padding: 8px 10px;
  background: var(--color-secondary-bg); border-radius: 8px;
  font-size: 13px;
}
.cost-row { display: flex; justify-content: space-between; padding: 2px 0; }
.cost-label { color: var(--color-text-secondary); }
.cost-label--bold { font-weight: 600; color: var(--color-text); }
.cost-val { font-weight: 600; font-variant-numeric: tabular-nums; }
.cost-val--bold { font-weight: 700; }
.cost-days { font-size: 12px; opacity: 0.75; }
.cost-row--basis { margin-top: 2px; padding-top: 4px; border-top: 1px dashed var(--color-border); }
.cost-row--profit, .cost-row--loss {
  margin-top: 4px; padding: 4px 6px; border-radius: 4px;
}
.cost-row--profit { background: #e8f5e9; }
.cost-row--loss { background: #ffebee; }
.cost-row--profit .cost-label,
.cost-row--profit .cost-val { color: #1b5e20; }
.cost-row--loss .cost-label,
.cost-row--loss .cost-val { color: #b71c1c; }
/* Task #10/Polish — Material 3 softer pastels for profit/loss in dark mode.
   Source: Material Design 3 finance/dashboard guidance (May 2026) — recommends
   green-300 / red-300 range for OLED-friendly text. Verified WCAG AA on #121212+:
     #81c784 vs #1e1e1e ≈ 9:1 (AAA), #e57373 vs #1e1e1e ≈ 5.3:1 (AA).
   Background tint at 0.10 — subtle hue without burning at night. */
.theme-dark .cost-row--profit { background: rgba(129, 199, 132, 0.10); }
.theme-dark .cost-row--loss { background: rgba(229, 115, 115, 0.10); }
.theme-dark .cost-row--profit .cost-label,
.theme-dark .cost-row--profit .cost-val { color: #81c784; }
.theme-dark .cost-row--loss .cost-label,
.theme-dark .cost-row--loss .cost-val { color: #e57373; }

/* Task #A9 — valuation method badge */
.cost-method-badge {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 2px 8px;
  border-radius: 10px;
  font-size: 11px;
  margin-bottom: 4px;
  background: var(--color-secondary-bg);
  color: var(--color-text-secondary);
}
.cost-method-badge strong { font-weight: 600; color: var(--color-text); }
.cost-method-badge--fifo strong { color: #1565c0; }
.cost-method-badge--weighted_average strong { color: #6a1b9a; }
.theme-dark .cost-method-badge--fifo strong { color: #64b5f6; }
.theme-dark .cost-method-badge--weighted_average strong { color: #ce93d8; }

/* Task #29 — inline market price edit (minimalist: no buttons, dotted underline cue) */
.cost-val--editable {
  cursor: pointer;
  user-select: none;
  /* Dotted underline = subtle "this is editable" hint without emoji clutter. */
  border-bottom: 1px dotted var(--color-text-secondary);
}
.cost-val--editable:focus-visible {
  outline: 2px solid var(--color-primary);
  outline-offset: 2px;
  border-radius: 2px;
}
.cost-price-input {
  width: 80px;
  padding: 2px 6px;
  font: inherit;
  text-align: right;
  border: 1px solid var(--color-border);
  border-radius: 4px;
  background: var(--color-bg);
  color: var(--color-text);
}

/* Base indicators info */
.base-info {
  display: flex; gap: 16px; font-size: 12px; color: var(--color-text-secondary);
  padding: 6px 10px; background: var(--color-secondary-bg); border-radius: 6px; margin-bottom: 8px;
}

.input-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 0 12px; }
@media (max-width: 479px) {
  .input-grid { grid-template-columns: 1fr; }
}

/* Buttons */
.btn { padding: 10px 16px; border: none; border-radius: 8px; font-size: 14px; font-weight: 600; cursor: pointer; }
.btn-primary { background: var(--color-primary); color: white; }
.btn-secondary { background: var(--color-secondary-bg); color: var(--color-text); }
.btn-danger { background: #d32f2f; color: white; }
.btn-block { display: block; width: 100%; }
.btn-sm { padding: 8px 12px; font-size: 13px; white-space: nowrap; }
.btn:disabled { opacity: 0.5; }
.btn-icon { width: 44px; height: 44px; display: flex; align-items: center; justify-content: center; border: none; border-radius: 8px; background: transparent; cursor: pointer; color: var(--color-text-secondary); -webkit-tap-highlight-color: transparent; }
.btn-icon:active { background: var(--color-secondary-bg); }
.btn-icon--danger { color: #d32f2f; }

/* Preview */
.form-preview { background: var(--color-primary-alpha); border-radius: 8px; padding: 10px 12px; margin: 8px 0 12px; }
.form-preview-row { display: flex; justify-content: space-between; font-size: 14px; padding: 2px 0; }
.form-preview-val { font-weight: 700; color: var(--color-primary); }
.form-preview-sub { font-size: 13px; color: var(--color-text-secondary); text-align: center; padding: 4px 0; }

/* Total */
.total-row { display: flex; align-items: center; gap: 8px; padding: 10px 12px; background: var(--color-primary-alpha); border-radius: 8px; margin-bottom: 12px; font-size: 14px; }
.total-value { font-weight: 700; color: var(--color-primary); }
.total-money { color: var(--color-text-secondary); }

.empty-state { text-align: center; color: var(--color-text-secondary); padding: 40px 16px; font-size: 15px; }

/* Balance card */
:deep(.balance-card--alt) {
  background: rgba(128, 128, 128, 0.06);
}
.balance-card { cursor: pointer; -webkit-tap-highlight-color: transparent; }
.balance-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; }
.balance-elevator { font-size: 15px; font-weight: 600; }
.balance-culture { font-size: 14px; color: var(--color-primary); font-weight: 600; }
.balance-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 2px 12px; }
.balance-item { display: flex; justify-content: space-between; padding: 2px 0; }
.balance-label { font-size: 13px; color: var(--color-text-secondary); white-space: nowrap; }
.balance-num { font-size: 14px; font-weight: 600; font-variant-numeric: tabular-nums; white-space: nowrap; }
.balance-num--primary { color: var(--color-primary); font-size: 15px; }
.balance-row-hl {
  display: flex; align-items: baseline; gap: 8px;
  padding: 6px 8px; background: var(--color-primary-alpha); border-radius: 6px; margin-top: 4px;
}
.balance-row-hl .balance-label { flex-shrink: 0; }
.balance-row-hl .balance-num--primary { flex-shrink: 0; }
.balance-value { font-size: 13px; color: var(--color-text-secondary); margin-left: auto; white-space: nowrap; font-variant-numeric: tabular-nums; }

/* Operations */
.ops-list { margin-top: 8px; }
/* Task #10/4 — fade-in for newly-added operations (M3 short3 150ms, standard-decelerate). */
.op-list-enter-active { transition: opacity 150ms cubic-bezier(0, 0, 0, 1), transform 150ms cubic-bezier(0, 0, 0, 1); }
.op-list-enter-from { opacity: 0; transform: translateY(-4px); }
.op-list-leave-active { transition: opacity 100ms cubic-bezier(0.3, 0, 1, 1); position: absolute; width: 100%; }
.op-list-leave-to { opacity: 0; }
@media (prefers-reduced-motion: reduce) {
  .op-list-enter-active, .op-list-leave-active { transition: none; }
  .op-list-enter-from { opacity: 1; transform: none; }
}
.op-row { padding: 8px 4px; border-bottom: 1px solid var(--color-divider); }
.op-row:last-child { border-bottom: none; }
.op-row-header { display: flex; align-items: center; gap: 6px; margin-bottom: 2px; }
.op-type-badge { font-size: 12px; font-weight: 700; text-transform: uppercase; padding: 3px 8px; border-radius: 4px; }
.op-row--receipt .op-type-badge { background: #e8f5e9; color: #2e7d32; }
.op-row--dispatch .op-type-badge { background: #fff3e0; color: #e65100; }
.op-row--adjustment .op-type-badge { background: #e3f2fd; color: #1565c0; }
.op-date { font-size: 12px; color: var(--color-text-secondary); }
.op-row-details { display: flex; gap: 6px; align-items: baseline; font-size: 13px; color: var(--color-text); flex-wrap: wrap; }
.op-phys { font-weight: 600; }
.op-quality { color: var(--color-text-secondary); font-size: 12px; }
.op-arrow { color: var(--color-text-secondary); font-size: 12px; }
.op-cred { font-weight: 600; color: #2E7D32; }
.op-row--dispatch .op-cred { color: #e65100; }
.op-price { color: var(--color-text-secondary); font-size: 12px; margin-left: auto; }
.op-note { font-size: 12px; color: var(--color-text-secondary); font-style: italic; margin-top: 2px; }

/* Edit form */
.edit-form { padding: 8px 0; }
.edit-form-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; }
.edit-form-actions { display: flex; gap: 8px; justify-content: flex-end; margin-top: 8px; }

/* Form inputs */
.form-group { margin-bottom: 8px; }
.form-group:last-child { margin-bottom: 0; }
.form-label { display: block; font-size: 13px; color: var(--color-text-secondary); margin-bottom: 4px; }
.form-input { width: 100%; padding: 10px 12px; font-size: 16px; border: 1px solid var(--color-border); border-radius: 8px; background: var(--color-input-bg); color: var(--color-text); outline: none; -webkit-appearance: none; box-sizing: border-box; }
.form-input:focus { border-color: var(--color-primary); }
.form-textarea { resize: vertical; min-height: 44px; font-size: 14px; font-family: inherit; }

/* Archive */
.archive-toggle { text-align: center; margin: 12px 0; }
.btn-link { background: none; border: none; color: var(--color-text-secondary); font-size: 14px; cursor: pointer; text-decoration: underline; padding: 10px 12px; -webkit-tap-highlight-color: transparent; }
.btn-link:active { opacity: 0.6; }
.archived-card { opacity: 0.6; }

/* Ledger preview */
.preview-frame {
  width: 100%; height: 55vh; border: 1px solid var(--color-border);
  border-radius: 8px; margin-bottom: 12px; background: #fff;
}
.preview-actions {
  display: flex; gap: 8px;
}
.preview-actions .btn {
  flex: 1; display: flex; align-items: center; justify-content: center; gap: 6px;
  padding: 10px 14px; border-radius: 10px; font-size: 14px; font-weight: 600; cursor: pointer;
}
.btn-outline {
  background: transparent; border: 1.5px solid var(--color-border); color: var(--color-text);
}
.btn-primary {
  background: #2E7D32; border: none; color: #fff;
}
</style>
