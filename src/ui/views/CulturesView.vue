<script setup lang="ts">
import { ref, computed, nextTick, onMounted } from 'vue';
import { useI18n } from 'vue-i18n';
import { useCultureStore } from '../stores/useCultureStore';
import { useSettingsStore } from '../stores/useSettingsStore';
import { useNumberFormat } from '../composables/useNumberFormat';
import { useToast } from '../composables/useToast';
import { useConfirmSheet } from '../composables/useConfirmSheet';
import SectionCard from '../components/SectionCard.vue';
import PriceSparkline from '../components/PriceSparkline.vue';
import AppSpinner from '../components/AppSpinner.vue';
import type { Culture } from '../../domain/interfaces/types';
import { hapticHeavy } from '../../services/Haptics';

const { t } = useI18n();
const store = useCultureStore();
const settings = useSettingsStore();
const nf = useNumberFormat();
const toast = useToast();
const { confirm } = useConfirmSheet();

onMounted(() => store.load());

const searchQuery = ref('');

const filteredCultures = computed(() => {
  if (!searchQuery.value.trim()) return store.cultures;
  const q = searchQuery.value.toLowerCase().trim();
  return store.cultures.filter(c => c.name.toLowerCase().includes(q));
});

// New culture form
const newName = ref('');
const newPrice = ref<number | null>(null);
const newBaseHumidity = ref<number | null>(null);
const newBaseMixin = ref<number | null>(null);
const newDate = ref(todayStr());
const newNameRef = ref<HTMLInputElement | null>(null);

// Inline price editing
const editPriceId = ref<string | null>(null);
const editPriceValue = ref<number | null>(null);

// Price history expand
const expandedHistoryId = ref<string | null>(null);
const showAddForm = ref(false);


function todayStr(): string {
  return new Date().toISOString().slice(0, 10);
}

function currentPrice(culture: Culture): number {
  return store.getCurrentPrice(culture);
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  return d.toLocaleDateString();
}

async function addCulture() {
  if (!newName.value.trim() || newPrice.value === null) return;
  const ok = await store.add(
    newName.value.trim(),
    newPrice.value,
    newDate.value || undefined,
    newBaseHumidity.value ?? 0,
    newBaseMixin.value ?? 0,
  );
  if (ok) {
    newName.value = '';
    newPrice.value = null;
    newBaseHumidity.value = null;
    newBaseMixin.value = null;
    newDate.value = todayStr();
    showAddForm.value = false;
    toast.show(t('common.saved'), 'success');
  } else {
    toast.show(t('common.error'), 'error');
  }
}

// Default culture
function setDefaultCulture(id: string) {
  settings.setDefaultCultureId(id === settings.defaultCultureId ? '' : id);
}

// Inline base indicator editing
const editBaseId = ref<string | null>(null);
const editBaseHumidity = ref<number | null>(null);
const editBaseMixin = ref<number | null>(null);

function startEditBase(culture: Culture) {
  editBaseId.value = culture.id;
  editBaseHumidity.value = culture.baseHumidity || null;
  editBaseMixin.value = culture.baseMixin || null;
}

async function saveBaseIndicators() {
  if (!editBaseId.value) return;
  const ok = await store.updateBaseIndicators(
    editBaseId.value,
    editBaseHumidity.value ?? 0,
    editBaseMixin.value ?? 0,
  );
  if (ok) {
    editBaseId.value = null;
    toast.show(t('common.saved'), 'success');
  }
}

function startEditPrice(culture: Culture) {
  editPriceId.value = culture.id;
  editPriceValue.value = currentPrice(culture) || null;
  nextTick(() => {
    const el = document.getElementById('inline-price-' + culture.id);
    if (el) { (el as HTMLInputElement).focus(); (el as HTMLInputElement).select(); }
  });
}

async function submitEditPrice() {
  if (!editPriceId.value || editPriceValue.value === null || editPriceValue.value <= 0) {
    editPriceId.value = null;
    return;
  }
  const ok = await store.addPrice(editPriceId.value, editPriceValue.value, todayStr());
  if (ok) {
    toast.show(t('common.saved'), 'success');
  }
  editPriceId.value = null;
}

async function deleteCulture(culture: Culture) {
  hapticHeavy(); // Task #10/3 — destructive confirm
  const ok = await confirm({
    title: t('common.delete') + ' "' + culture.name + '"?',
    destructive: true,
    confirmLabel: t('common.delete'),
  });
  if (!ok) return;
  const success = await store.remove(culture.id);
  if (success) {
    toast.show(t('cultures.deleted'), 'success');
  } else {
    toast.show(t('common.error'), 'error');
  }
}

function toggleHistory(id: string) {
  expandedHistoryId.value = expandedHistoryId.value === id ? null : id;
}
</script>

<template>
  <div class="cultures-view">
    <div class="header">
      <h2>{{ t('cultures.title') }}</h2>
    </div>

    <!-- Add new culture -->
    <button v-if="!showAddForm" class="btn btn-primary btn-add" @click="showAddForm = true; nextTick(() => newNameRef?.focus())">
      + {{ t('cultures.addNew') }}
    </button>
    <SectionCard v-else :title="t('cultures.addNew')">
      <div class="form-group">
        <label class="form-label">{{ t('elevators.cultureName') }}</label>
        <input
          ref="newNameRef"
          v-model="newName"
          type="text"
          class="form-input"
          :placeholder="t('elevators.cultureName')"
          enterkeyhint="next"
          @keydown.enter.prevent="($refs.newPriceRef as HTMLInputElement)?.focus()"
        />
      </div>
      <div class="add-row">
        <div class="add-row-field">
          <label class="form-label">{{ t('calc.baseHumidity') }}</label>
          <input
            :value="newBaseHumidity === null ? '' : newBaseHumidity"
            type="number"
            class="form-input"
            inputmode="decimal"
            min="0" max="100"
            enterkeyhint="next"
            @input="newBaseHumidity = ($event.target as HTMLInputElement).value === '' ? null : parseFloat(($event.target as HTMLInputElement).value)"
          />
        </div>
        <div class="add-row-field">
          <label class="form-label">{{ t('calc.baseMixin') }}</label>
          <input
            :value="newBaseMixin === null ? '' : newBaseMixin"
            type="number"
            class="form-input"
            inputmode="decimal"
            min="0" max="100"
            enterkeyhint="next"
            @input="newBaseMixin = ($event.target as HTMLInputElement).value === '' ? null : parseFloat(($event.target as HTMLInputElement).value)"
          />
        </div>
      </div>
      <div class="add-row">
        <div class="add-row-field">
          <label class="form-label">{{ t('cultures.pricePerTonne') }}</label>
          <input
            ref="newPriceRef"
            :value="newPrice === null ? '' : newPrice"
            type="number"
            class="form-input"
            inputmode="decimal"
            min="0"
            enterkeyhint="done"
            @input="newPrice = ($event.target as HTMLInputElement).value === '' ? null : parseFloat(($event.target as HTMLInputElement).value)"
            @keydown.enter.prevent="addCulture"
          />
        </div>
        <div class="add-row-field">
          <label class="form-label">{{ t('cultures.priceDate') }}</label>
          <input
            v-model="newDate"
            type="date"
            class="form-input"
          />
        </div>
      </div>
      <div class="add-form-buttons">
        <button
          class="btn btn-primary"
          :disabled="!newName.trim() || newPrice === null"
          @click="addCulture"
        >
          {{ t('cultures.add') }}
        </button>
        <button class="btn btn-secondary" @click="showAddForm = false">
          {{ t('common.cancel') }}
        </button>
      </div>
    </SectionCard>

    <div v-if="store.cultures.length > 0" class="search-bar">
      <input
        v-model="searchQuery"
        type="text"
        class="search-input"
        :placeholder="t('common.search')"
        enterkeyhint="search"
      />
    </div>

    <AppSpinner v-if="store.loading" />

    <!-- Empty state -->
    <div v-if="store.cultures.length === 0 && !store.loading" class="empty-state">
      <div class="empty-icon">
        <div class="empty-wheat">
          <div class="empty-wheat-stem"></div>
          <div class="empty-wheat-grain empty-wheat-grain--1"></div>
          <div class="empty-wheat-grain empty-wheat-grain--2"></div>
          <div class="empty-wheat-grain empty-wheat-grain--3"></div>
        </div>
      </div>
      <p>{{ t('cultures.empty') }}</p>
    </div>

    <div v-if="store.cultures.length > 0 && filteredCultures.length === 0" class="empty-state">
      <p>{{ t('common.noResults') }}</p>
    </div>

    <!-- Culture list -->
    <SectionCard
      v-for="culture in filteredCultures"
      :key="culture.id"
    >
      <div
        class="culture-card"
        :class="{ 'culture-card--default': settings.defaultCultureId === culture.id }"
        @click="setDefaultCulture(culture.id)"
      >
        <span v-if="settings.defaultCultureId === culture.id" class="default-badge">{{ t('elevators.defaultCulture') }}</span>
        <div class="culture-header">
          <span class="culture-name">{{ culture.name }}</span>
          <PriceSparkline v-if="culture.prices.length >= 2" :prices="culture.prices" :width="80" :height="28" />
          <div v-if="editPriceId === culture.id" class="inline-price-wrap" @click.stop>
            <input
              :id="'inline-price-' + culture.id"
              :value="editPriceValue"
              type="number"
              inputmode="decimal"
              min="0"
              class="inline-price-input"
              enterkeyhint="done"
              @input="editPriceValue = ($event.target as HTMLInputElement).value === '' ? null : parseFloat(($event.target as HTMLInputElement).value)"
              @keydown.enter.prevent="submitEditPrice"
              @blur="submitEditPrice"
            />
            <button class="inline-price-ok" @mousedown.prevent @click="submitEditPrice">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
            </button>
          </div>
          <span v-else class="culture-price" @click.stop="startEditPrice(culture)">{{ nf.formatMoney(currentPrice(culture)) }}</span>
        </div>
        <div class="culture-base-info">
          <span>{{ t('calc.baseHumidity') }}: {{ culture.baseHumidity || '—' }}%</span>
          <span>{{ t('calc.baseMixin') }}: {{ culture.baseMixin || '—' }}%</span>
          <button class="base-edit-link" @click.stop="startEditBase(culture)">{{ t('common.edit') }}</button>
        </div>

        <!-- Inline base indicator edit -->
        <div v-if="editBaseId === culture.id" class="edit-base-form" @click.stop>
          <div class="add-row">
            <div class="add-row-field">
              <label class="form-label">{{ t('calc.baseHumidity') }}</label>
              <input
                :value="editBaseHumidity === null ? '' : editBaseHumidity"
                type="number"
                class="form-input"
                inputmode="decimal"
                min="0" max="100"
                @input="editBaseHumidity = ($event.target as HTMLInputElement).value === '' ? null : parseFloat(($event.target as HTMLInputElement).value)"
              />
            </div>
            <div class="add-row-field">
              <label class="form-label">{{ t('calc.baseMixin') }}</label>
              <input
                :value="editBaseMixin === null ? '' : editBaseMixin"
                type="number"
                class="form-input"
                inputmode="decimal"
                min="0" max="100"
                @input="editBaseMixin = ($event.target as HTMLInputElement).value === '' ? null : parseFloat(($event.target as HTMLInputElement).value)"
              />
            </div>
          </div>
          <div class="add-price-buttons">
            <button class="btn btn-sm btn-primary" @click.stop="saveBaseIndicators">{{ t('common.save') }}</button>
            <button class="btn btn-sm btn-secondary" @click.stop="editBaseId = null">{{ t('common.cancel') }}</button>
          </div>
        </div>

        <div class="culture-actions" @click.stop>
          <button class="btn btn-sm btn-secondary" @click="toggleHistory(culture.id)">
            {{ t('cultures.priceHistory') }}
          </button>
          <button
            class="btn-delete-icon"
            @click="deleteCulture(culture)"
            :title="t('common.delete')"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2"/>
            </svg>
          </button>
        </div>

        <!-- Price history -->
        <div v-if="expandedHistoryId === culture.id" class="price-history">
          <div class="price-history-title">{{ t('cultures.priceHistory') }}</div>
          <div
            v-for="(entry, idx) in [...culture.prices].reverse()"
            :key="idx"
            class="price-history-row"
          >
            <span>{{ formatDate(entry.date) }}</span>
            <span class="price-history-value">{{ nf.formatMoney(entry.price) }}</span>
          </div>
        </div>
      </div>
    </SectionCard>
  </div>
</template>

<style scoped>
.cultures-view {
  padding: 12px;
  padding-bottom: 60px;
}
.header {
  margin-bottom: 10px;
}
.header h2 {
  margin: 0;
  font-size: 20px;
}
.empty-state {
  text-align: center;
  color: var(--color-text-secondary);
  padding: 32px 16px;
  font-size: 15px;
}
.empty-state p { margin: 0; }
.search-bar {
  margin-bottom: 12px;
}
.search-input {
  width: 100%;
  padding: 10px 12px;
  font-size: 15px;
  border: 1px solid var(--color-border);
  border-radius: 10px;
  background: var(--color-input-bg);
  color: var(--color-text);
  outline: none;
  box-sizing: border-box;
  -webkit-appearance: none;
}
.search-input:focus {
  border-color: var(--color-primary);
  box-shadow: 0 0 0 3px var(--color-primary-alpha);
}
.search-input::placeholder {
  color: var(--color-text-secondary);
}
.empty-icon {
  display: flex;
  justify-content: center;
  margin-bottom: 16px;
}
.empty-wheat {
  position: relative;
  width: 24px;
  height: 56px;
}
.empty-wheat-stem {
  position: absolute;
  left: 50%;
  bottom: 0;
  width: 2px;
  height: 100%;
  background: var(--color-border);
  transform: translateX(-50%);
}
.empty-wheat-grain {
  position: absolute;
  left: 50%;
  width: 10px;
  height: 6px;
  border: 2px solid var(--color-border);
  border-radius: 50%;
}
.empty-wheat-grain--1 {
  top: 0;
  transform: translateX(-50%);
}
.empty-wheat-grain--2 {
  top: 12px;
  transform: translateX(-100%) rotate(-20deg);
}
.empty-wheat-grain--3 {
  top: 12px;
  transform: rotate(20deg);
}
.form-group {
  margin-bottom: 8px;
}
.form-group:last-child {
  margin-bottom: 0;
}
.form-label {
  display: block;
  font-size: 13px;
  color: var(--color-text-secondary);
  margin-bottom: 4px;
}
.form-input {
  width: 100%;
  padding: 10px 12px;
  font-size: 16px;
  border: 1px solid var(--color-border);
  border-radius: 8px;
  background: var(--color-input-bg);
  color: var(--color-text);
  outline: none;
  -webkit-appearance: none;
  box-sizing: border-box;
}
.form-input:focus {
  border-color: var(--color-primary);
  box-shadow: 0 0 0 3px var(--color-primary-alpha);
}
.add-row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
  margin-bottom: 12px;
}
@media (max-width: 479px) {
  .add-row {
    grid-template-columns: 1fr;
  }
}
.add-row-field {
  min-width: 0;
}
.culture-card {
  position: relative;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
  border-radius: 8px;
  transition: background 0.15s;
}
.culture-card--default {
  background: var(--color-primary-alpha);
  margin: -12px;
  padding: 12px;
  border-radius: 8px;
}
.default-badge {
  position: absolute;
  top: 4px;
  right: 8px;
  font-size: 10px;
  font-weight: 600;
  color: var(--color-primary);
  text-transform: uppercase;
  letter-spacing: 0.5px;
}
.culture-base-info {
  display: flex;
  gap: 12px;
  font-size: 13px;
  color: var(--color-text-secondary);
  margin-bottom: 8px;
}
.base-edit-link {
  background: none;
  border: none;
  color: var(--color-primary);
  font-size: 13px;
  cursor: pointer;
  padding: 8px 12px;
  margin: -8px -12px;
  text-decoration: underline;
  -webkit-tap-highlight-color: transparent;
}
.base-edit-link:active {
  opacity: 0.6;
}
.edit-base-form {
  margin-bottom: 10px;
  padding: 10px;
  background: var(--color-secondary-bg);
  border-radius: 8px;
}
.culture-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 10px;
}
.culture-name {
  font-size: 17px;
  font-weight: 600;
}
.culture-price {
  font-size: 16px;
  font-weight: 600;
  color: var(--color-primary);
  cursor: pointer;
  padding: 4px 8px;
  border-radius: 6px;
  transition: background 0.15s;
  -webkit-tap-highlight-color: transparent;
}
.culture-price:active {
  background: var(--color-primary-alpha);
}
.inline-price-wrap {
  display: flex;
  align-items: center;
  gap: 4px;
}
.inline-price-input {
  width: 110px;
  padding: 6px 8px;
  font-size: 16px;
  font-weight: 600;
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
.culture-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  margin-bottom: 4px;
}
.add-price-buttons {
  display: flex;
  gap: 8px;
}
.price-history {
  margin-top: 10px;
  padding: 10px;
  background: var(--color-secondary-bg);
  border-radius: 8px;
}
.price-history-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--color-text-secondary);
  margin-bottom: 6px;
}
.price-history-row {
  display: flex;
  justify-content: space-between;
  font-size: 14px;
  padding: 3px 0;
}
.price-history-value {
  font-weight: 600;
  color: var(--color-primary);
}
.btn {
  padding: 10px 16px;
  min-height: 44px;
  border: none;
  border-radius: 10px;
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}
.btn:active {
  opacity: 0.7;
}
.btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.btn-sm {
  padding: 10px 14px;
  font-size: 13px;
}
.btn-primary {
  background: var(--color-primary);
  color: white;
}
.btn-secondary {
  background: var(--color-secondary-bg);
  color: var(--color-text);
}
.btn-add {
  width: 100%;
  margin-bottom: 12px;
}
.add-form-buttons {
  display: flex;
  gap: 8px;
}
.add-form-buttons .btn {
  flex: 1;
}
.btn-delete-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  border: none;
  border-radius: 50%;
  background: none;
  color: var(--color-text-secondary);
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
  margin-left: auto;
}
.btn-delete-icon:active {
  color: var(--color-error);
  background: var(--color-error-bg, rgba(211, 47, 47, 0.1));
}
</style>
