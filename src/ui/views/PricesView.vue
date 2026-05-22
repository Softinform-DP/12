<script setup lang="ts">
import { ref, computed, nextTick, onMounted } from 'vue';
import { useI18n } from 'vue-i18n';
import { useCultureStore } from '../stores/useCultureStore';
import { useElevatorStore } from '../stores/useElevatorStore';
import { useSettingsStore } from '../stores/useSettingsStore';
import { useNumberFormat } from '../composables/useNumberFormat';
import { useToast } from '../composables/useToast';
import AppSelect from '../components/AppSelect.vue';
import SwipeItem from '../components/SwipeItem.vue';
import PriceSparkline from '../components/PriceSparkline.vue';
import { GrainPriceType } from '../../domain/interfaces/types';
import type { Culture } from '../../domain/interfaces/types';
import PullToRefresh from '../components/PullToRefresh.vue';

async function onPullRefresh(done: () => void) {
  await Promise.all([
    cultureStore.load(),
    elevatorStore.load(),
  ]).catch(() => {});
  done();
}

const { t } = useI18n();
const cultureStore = useCultureStore();
const elevatorStore = useElevatorStore();
const settings = useSettingsStore();
const nf = useNumberFormat();
const toast = useToast();

onMounted(async () => {
  await Promise.all([cultureStore.load(), elevatorStore.load(), settings.load()]);
});

// ─── Elevator filter ────────────────────────────────────
const selectedElevatorId = ref('');

const elevatorOptions = computed(() => [
  { value: '', label: t('prices.allPrices') },
  ...elevatorStore.elevators.map(e => ({ value: e.id, label: e.name })),
]);

const selectedElevator = computed(() =>
  selectedElevatorId.value ? elevatorStore.elevators.find(e => e.id === selectedElevatorId.value) : null,
);

// ─── Ordered & filtered cultures ────────────────────────
const orderedCultures = computed(() => {
  const order = settings.cultureOrder;
  const hidden = new Set(settings.hiddenCultureIds);
  // Also exclude cultures hidden in the selected elevator
  const elevatorExcluded = new Set(selectedElevator.value?.excludedCultureIds ?? []);
  const all = [...cultureStore.cultures];

  // Sort by order array (cultures not in order go to the end)
  all.sort((a, b) => {
    const ia = order.indexOf(a.id);
    const ib = order.indexOf(b.id);
    if (ia >= 0 && ib >= 0) return ia - ib;
    if (ia >= 0) return -1;
    if (ib >= 0) return 1;
    return 0;
  });

  const visible = all.filter(c => !hidden.has(c.id) && !elevatorExcluded.has(c.id));
  const hiddenList = all.filter(c => hidden.has(c.id) || elevatorExcluded.has(c.id));
  return { visible, hidden: hiddenList };
});

// ─── Price helpers ───────────────────────────────────────
function getPrice(culture: Culture): number {
  if (selectedElevator.value?.culturePrices) {
    const ep = selectedElevator.value.culturePrices[culture.id];
    if (ep && ep > 0) return ep;
  }
  return cultureStore.getCurrentPrice(culture);
}

function isElevatorPrice(culture: Culture): boolean {
  if (!selectedElevator.value?.culturePrices) return false;
  const ep = selectedElevator.value.culturePrices[culture.id];
  return !!ep && ep > 0;
}

/**
 * Pick the right price-history series for the sparkline:
 * - elevator selected with its own history → elevator-specific series
 * - elevator selected but no history yet → fallback to general
 * - no elevator selected → general culture history
 * Both shapes are { price, date }[] so PriceSparkline accepts either.
 */
function sparklinePrices(culture: Culture): Array<{ price: number; date: string }> {
  const elevHist = selectedElevator.value?.culturePriceHistory?.[culture.id];
  if (elevHist && elevHist.length >= 2) return elevHist;
  return culture.prices ?? [];
}

// ─── Inline price editing ───────────────────────────────
const editPriceId = ref<string | null>(null);
const editPriceValue = ref<number | null>(null);

function startEditPrice(culture: Culture) {
  editPriceId.value = culture.id;
  editPriceValue.value = getPrice(culture) || null;
  nextTick(() => {
    const el = document.getElementById('price-input-' + culture.id);
    if (el) { (el as HTMLInputElement).focus(); (el as HTMLInputElement).select(); }
  });
}

async function submitEditPrice(culture: Culture) {
  if (!editPriceId.value || editPriceValue.value === null || editPriceValue.value <= 0) {
    editPriceId.value = null;
    return;
  }

  if (selectedElevator.value) {
    // Save elevator-specific price
    const prices = { ...selectedElevator.value.culturePrices, [culture.id]: editPriceValue.value };
    await elevatorStore.update(selectedElevator.value.id, { culturePrices: prices });
    toast.show(t('common.saved'), 'success');
  } else {
    // Save general culture price
    const ok = await cultureStore.addPrice(culture.id, editPriceValue.value);
    if (ok) toast.show(t('common.saved'), 'success');
  }
  editPriceId.value = null;
}

// ─── Drag reorder ───────────────────────────────────────
const dragIdx = ref<number | null>(null);
const dragOverIdx = ref<number | null>(null);

function onDragStart(idx: number) {
  dragIdx.value = idx;
}

function onDragOver(idx: number, e: DragEvent) {
  e.preventDefault();
  dragOverIdx.value = idx;
}

function onDragEnd() {
  if (dragIdx.value !== null && dragOverIdx.value !== null && dragIdx.value !== dragOverIdx.value) {
    const list = orderedCultures.value.visible.map(c => c.id);
    const [moved] = list.splice(dragIdx.value, 1);
    list.splice(dragOverIdx.value, 0, moved);
    // Append hidden at the end to preserve their relative order
    const hiddenIds = orderedCultures.value.hidden.map(c => c.id);
    settings.setCultureOrder([...list, ...hiddenIds]);
  }
  dragIdx.value = null;
  dragOverIdx.value = null;
}

// Touch-based reorder
let touchStartY = 0;
let touchStartIdx = -1;
const touchDragActive = ref(false);
const touchDragIdx = ref<number | null>(null);
const touchOverIdx = ref<number | null>(null);
let rowEls: HTMLElement[] = [];

function onTouchDragStart(idx: number, e: TouchEvent) {
  touchStartIdx = idx;
  touchStartY = e.touches[0].clientY;
  touchDragActive.value = false;
  touchDragIdx.value = null;
  touchOverIdx.value = null;
}

function onTouchDragMove(e: TouchEvent) {
  if (touchStartIdx < 0) return;
  const dy = Math.abs(e.touches[0].clientY - touchStartY);
  if (!touchDragActive.value && dy > 10) {
    touchDragActive.value = true;
    touchDragIdx.value = touchStartIdx;
    // Collect row elements
    const container = (e.target as HTMLElement).closest('.prices-list');
    if (container) {
      rowEls = Array.from(container.querySelectorAll('.price-row'));
    }
  }
  if (!touchDragActive.value) return;
  e.preventDefault();
  const y = e.touches[0].clientY;
  // Find which row we're over
  for (let i = 0; i < rowEls.length; i++) {
    const rect = rowEls[i].getBoundingClientRect();
    if (y >= rect.top && y <= rect.bottom) {
      touchOverIdx.value = i;
      break;
    }
  }
}

function onTouchDragEnd() {
  if (touchDragActive.value && touchDragIdx.value !== null && touchOverIdx.value !== null && touchDragIdx.value !== touchOverIdx.value) {
    const list = orderedCultures.value.visible.map(c => c.id);
    const [moved] = list.splice(touchDragIdx.value, 1);
    list.splice(touchOverIdx.value, 0, moved);
    const hiddenIds = orderedCultures.value.hidden.map(c => c.id);
    settings.setCultureOrder([...list, ...hiddenIds]);
  }
  touchStartIdx = -1;
  touchDragActive.value = false;
  touchDragIdx.value = null;
  touchOverIdx.value = null;
}

// ─── Toggle visibility ──────────────────────────────────
function toggleVisibility(id: string) {
  settings.toggleHiddenCulture(id);
}

// ─── Price history ──────────────────────────────────────
const historyId = ref<string | null>(null);

function toggleHistory(id: string) {
  historyId.value = historyId.value === id ? null : id;
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  return isNaN(d.getTime()) ? iso : d.toLocaleDateString();
}

const showHidden = ref(false);
</script>

<template>
  <PullToRefresh @refresh="onPullRefresh">
  <div class="prices-view">
    <h2>{{ t('nav.prices') }}</h2>

    <div class="price-type-indicator">
      <span class="price-type-label">{{ t('prices.priceType') }}:</span>
      <span class="price-type-value">{{ settings.defaultGrainPriceType === GrainPriceType.CreditedWeight ? t('calc.grainPriceTypes.credited_weight') : t('calc.grainPriceTypes.physical_weight') }}</span>
    </div>

    <AppSelect
      v-model="selectedElevatorId"
      :label="t('history.elevator')"
      :options="elevatorOptions"
    />

    <!-- Empty state -->
    <div v-if="cultureStore.cultures.length === 0" class="empty-state">
      <p>{{ t('cultures.empty') }}</p>
    </div>

    <!-- Culture prices list -->
    <div v-else class="prices-list">
      <SwipeItem
        v-for="(culture, idx) in orderedCultures.visible"
        :key="culture.id"
        :actions-width="90"
        :left-actions-width="90"
        :disabled="editPriceId === culture.id"
      >
        <div
          class="price-row"
          :class="{
            'price-row--drag-over': (dragOverIdx === idx && dragIdx !== idx) || (touchOverIdx === idx && touchDragIdx !== idx),
            'price-row--dragging': dragIdx === idx || touchDragIdx === idx,
          }"
          :draggable="true"
          @dragstart="onDragStart(idx)"
          @dragover="onDragOver(idx, $event)"
          @dragend="onDragEnd"
        >
          <div
            class="drag-handle"
            @touchstart.passive="onTouchDragStart(idx, $event)"
            @touchmove="onTouchDragMove"
            @touchend="onTouchDragEnd"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <line x1="4" y1="8" x2="20" y2="8"/><line x1="4" y1="12" x2="20" y2="12"/><line x1="4" y1="16" x2="20" y2="16"/>
            </svg>
          </div>

          <div class="price-info">
            <span class="price-name">{{ culture.name }}</span>
            <PriceSparkline
              v-if="sparklinePrices(culture).length >= 2"
              :prices="sparklinePrices(culture)"
              :width="60"
              :height="22"
            />
          </div>

          <div class="price-value-area">
            <div v-if="editPriceId === culture.id" class="inline-price-wrap" @click.stop>
              <input
                :id="'price-input-' + culture.id"
                :value="editPriceValue"
                type="number"
                inputmode="decimal"
                min="0"
                class="inline-price-input"
                enterkeyhint="done"
                @input="editPriceValue = ($event.target as HTMLInputElement).value === '' ? null : parseFloat(($event.target as HTMLInputElement).value)"
                @keydown.enter.prevent="submitEditPrice(culture)"
                @blur="submitEditPrice(culture)"
              />
              <button class="inline-price-ok" @mousedown.prevent @click="submitEditPrice(culture)">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
              </button>
            </div>
            <span
              v-else
              class="price-value"
              :class="{
                'price-value--elevator': selectedElevator && isElevatorPrice(culture),
                'price-value--fallback': selectedElevator && !isElevatorPrice(culture),
              }"
              @click.stop="startEditPrice(culture)"
            >
              {{ nf.formatMoney(getPrice(culture)) }}
              <span v-if="selectedElevator && !isElevatorPrice(culture)" class="price-fallback-hint">{{ t('prices.general') }}</span>
            </span>
          </div>
        </div>

        <!-- Price history (shown below row when toggled) -->
        <div v-if="historyId === culture.id && culture.prices.length > 0" class="price-history">
          <div
            v-for="(entry, i) in [...culture.prices].reverse()"
            :key="i"
            class="price-history-row"
          >
            <span class="price-history-date">{{ formatDate(entry.date) }}</span>
            <span class="price-history-val">{{ nf.formatMoney(entry.price) }}</span>
          </div>
        </div>

        <template #actions="{ close: closeSwipe }">
          <button class="swipe-btn-history" @click="toggleHistory(culture.id); closeSwipe()">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
            {{ t('cultures.priceHistory') }}
          </button>
        </template>

        <template #left-actions>
          <button class="swipe-btn-hide" @click="toggleVisibility(culture.id)">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
              <path d="M17.94 17.94A10.07 10.07 0 0112 20c-7 0-11-8-11-8a18.45 18.45 0 015.06-5.94M9.9 4.24A9.12 9.12 0 0112 4c7 0 11 8 11 8a18.5 18.5 0 01-2.16 3.19m-6.72-1.07a3 3 0 11-4.24-4.24"/>
              <line x1="1" y1="1" x2="23" y2="23"/>
            </svg>
            {{ t('prices.hide') }}
          </button>
        </template>
      </SwipeItem>

      <!-- Hidden cultures toggle -->
      <div v-if="orderedCultures.hidden.length > 0" class="hidden-toggle">
        <button class="btn-link" @click="showHidden = !showHidden">
          {{ showHidden ? t('prices.hideHidden') : t('prices.showHidden') }}
          ({{ orderedCultures.hidden.length }})
        </button>
      </div>

      <template v-if="showHidden">
        <div
          v-for="culture in orderedCultures.hidden"
          :key="'h-' + culture.id"
          class="price-row price-row--hidden"
        >
          <div class="price-info">
            <span class="price-name">{{ culture.name }}</span>
          </div>
          <span class="price-value price-value--muted">{{ nf.formatMoney(getPrice(culture)) }}</span>
          <button class="btn-show" @click.stop="toggleVisibility(culture.id)" :title="t('prices.show')">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
              <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>
            </svg>
          </button>
        </div>
      </template>
    </div>
  </div>
  </PullToRefresh>
</template>

<style scoped>
.prices-view {
  padding: 12px;
  padding-bottom: 60px;
}
h2 {
  font-size: 20px;
  margin: 0 0 10px;
}
.price-type-indicator {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  color: var(--color-text-secondary);
  margin-bottom: 8px;
  padding: 6px 10px;
  background: var(--color-card-bg);
  border-radius: 8px;
  border: 1px solid var(--color-border);
}
.price-type-label {
  color: var(--color-text-secondary);
}
.price-type-value {
  font-weight: 600;
  color: var(--color-primary);
}
.empty-state {
  text-align: center;
  color: var(--color-text-secondary);
  padding: 40px 16px;
  font-size: 15px;
}

/* Price list */
.prices-list {
  margin-top: 8px;
}
.price-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 4px;
  border-bottom: 1px solid var(--color-divider);
  transition: background 0.15s, opacity 0.15s;
}
.price-row:last-child {
  border-bottom: none;
}
.price-row--drag-over {
  background: var(--color-primary-alpha);
}
.price-row--dragging {
  opacity: 0.4;
}
.price-row--hidden {
  opacity: 0.5;
  padding-left: 28px;
}

/* Drag handle — must be ≥44×44 for reliable touch dragging on mobile */
.drag-handle {
  flex: 0 0 44px;
  height: 44px;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--color-text-secondary);
  cursor: grab;
  touch-action: none;
  -webkit-tap-highlight-color: transparent;
}
.drag-handle:active {
  cursor: grabbing;
}

.price-info {
  flex: 1;
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.price-name {
  font-size: 15px;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.price-value-area {
  flex: 0 0 auto;
}
.price-value {
  font-size: 15px;
  font-weight: 700;
  color: var(--color-primary);
  cursor: pointer;
  padding: 6px 10px;
  border-radius: 6px;
  white-space: nowrap;
  -webkit-tap-highlight-color: transparent;
  transition: background 0.15s;
}
.price-value:active {
  background: var(--color-primary-alpha);
}
.price-value--elevator {
  color: #1565c0;
  background: #e3f2fd;
  border-radius: 6px;
}
.price-value--fallback {
  color: var(--color-text-secondary);
  font-weight: 600;
}
.price-fallback-hint {
  display: block;
  font-size: 12px;
  font-weight: 400;
  color: var(--color-text-secondary);
  opacity: 0.75;
  text-align: right;
}
.price-value--muted {
  color: var(--color-text-secondary);
  cursor: default;
}
.inline-price-wrap {
  display: flex;
  align-items: center;
  gap: 4px;
}
.inline-price-input {
  width: 100px;
  padding: 6px 8px;
  font-size: 15px;
  font-weight: 700;
  color: var(--color-primary);
  border: 2px solid var(--color-primary);
  border-radius: 6px;
  background: var(--color-input-bg);
  outline: none;
  text-align: right;
  -webkit-appearance: none;
  box-sizing: border-box;
}
.inline-price-ok {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  border: none;
  border-radius: 50%;
  background: var(--color-primary);
  color: #fff;
  cursor: pointer;
  flex-shrink: 0;
  -webkit-tap-highlight-color: transparent;
}
.inline-price-ok:active {
  opacity: 0.7;
}

/* Swipe action buttons */
.swipe-btn-history {
  background: #1565c0;
}
.swipe-btn-hide {
  background: #757575;
}

/* Price history panel */
.price-history {
  padding: 6px 12px 8px 36px;
  background: var(--color-secondary-bg);
  border-bottom: 1px solid var(--color-divider);
}
.price-history-row {
  display: flex;
  justify-content: space-between;
  font-size: 13px;
  padding: 3px 0;
}
.price-history-date {
  color: var(--color-text-secondary);
}
.price-history-val {
  font-weight: 600;
  color: var(--color-primary);
}

/* Show button for hidden cultures */
.btn-show {
  flex: 0 0 32px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: none;
  border: none;
  cursor: pointer;
  color: var(--color-primary);
  padding: 8px 4px;
  -webkit-tap-highlight-color: transparent;
  opacity: 0.8;
}
.btn-show:active {
  opacity: 1;
}

/* Hidden toggle */
.hidden-toggle {
  text-align: center;
  padding: 8px 0;
}
.btn-link {
  background: none;
  border: none;
  color: var(--color-text-secondary);
  font-size: 13px;
  cursor: pointer;
  text-decoration: underline;
  padding: 8px 12px;
  -webkit-tap-highlight-color: transparent;
}
</style>
