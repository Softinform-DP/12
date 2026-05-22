<script setup lang="ts">
import { ref, computed, onMounted } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';
import { useHistoryStore } from '../stores/useHistoryStore';
import { useCalculatorStore } from '../stores/useCalculatorStore';
import { useNumberFormat } from '../composables/useNumberFormat';
import { useToast } from '../composables/useToast';
import SectionCard from '../components/SectionCard.vue';
import SwipeItem from '../components/SwipeItem.vue';
import AppSpinner from '../components/AppSpinner.vue';
import { useConfirmSheet } from '../composables/useConfirmSheet';
import { hapticHeavy, hapticMedium } from '../../services/Haptics';
import PullToRefresh from '../components/PullToRefresh.vue';

async function onPullRefresh(done: () => void) {
  await store.load().catch(() => {});
  done();
}

const { t } = useI18n();
const router = useRouter();
const store = useHistoryStore();
const calc = useCalculatorStore();
const nf = useNumberFormat();
const toast = useToast();
const { confirm } = useConfirmSheet();

const searchQuery = ref('');

onMounted(() => store.load());

function formatDate(iso: string): string {
  const date = new Date(iso);
  if (isNaN(date.getTime())) return '-';
  return date.toLocaleDateString();
}

const filteredRecords = computed(() => {
  if (!searchQuery.value.trim()) return store.records;
  const q = searchQuery.value.toLowerCase().trim();
  return store.records.filter(r =>
    r.elevatorName.toLowerCase().includes(q) ||
    formatDate(r.createdAt).includes(q) ||
    (r.note && r.note.toLowerCase().includes(q))
  );
});

async function clearAll() {
  hapticHeavy(); // Task #10/3 — destructive (clear all history)
  const ok = await confirm({
    title: t('history.confirmClear'),
    destructive: true,
    confirmLabel: t('common.delete'),
  });
  if (!ok) return;
  await store.clearAll();
}

async function removeRecord(id: string) {
  // Task #10/3 — medium impact on swipe-delete tap (no confirm dialog here).
  hapticMedium();
  const ok = await store.remove(id);
  if (!ok) {
    toast.show(t('common.error'), 'error');
  } else {
    toast.show(t('history.deleted'), 'success');
  }
}

function loadRecord(record: (typeof store.records)[number]) {
  // Single store method handles all 23 fields + _skipAutoSave guard
  // (Bugs #87-A through #87-F). Inline assignments removed — historically
  // missed fields and triggered silent elevator-rate overwrite.
  calc.restoreFromRecord(record);
  router.push('/');
}
</script>

<template>
  <PullToRefresh @refresh="onPullRefresh">
  <div class="history-view">
    <div class="header">
      <h2>{{ t('history.title') }}</h2>
      <button
        v-if="store.records.length > 0"
        class="btn-icon--delete"
        @click="clearAll()"
        :aria-label="t('history.clearAll')"
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <polyline points="3 6 5 6 21 6"/>
          <path d="M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2"/>
        </svg>
      </button>
    </div>

    <div v-if="store.records.length > 0" class="search-bar">
      <input
        v-model="searchQuery"
        type="text"
        class="search-input"
        :placeholder="t('common.search')"
        enterkeyhint="search"
      />
    </div>

    <AppSpinner v-if="store.loading" />

    <div v-if="store.records.length === 0 && !store.loading" class="empty-state">
      <div class="empty-icon">
        <div class="empty-clock">
          <div class="empty-clock-hand"></div>
        </div>
      </div>
      <p>{{ t('history.empty') }}</p>
    </div>

    <div v-if="store.records.length > 0 && filteredRecords.length === 0" class="empty-state">
      <p>{{ t('common.noResults') }}</p>
    </div>

    <SwipeItem
      v-for="record in filteredRecords"
      :key="record.id"
      :actions-width="80"
    >
      <SectionCard>
        <div class="record-card" @click="loadRecord(record)">
          <div class="record-header">
            <span class="record-date">{{ formatDate(record.createdAt) }}</span>
            <span class="record-elevator">{{ record.elevatorName }}</span>
          </div>
          <!-- v72.6 — show culture name + grain price used at save time -->
          <div v-if="record.cultureName" class="record-culture-row">
            <span class="record-culture">{{ record.cultureName }}</span>
            <span v-if="record.input.grainPrice > 0" class="record-grain-price">
              {{ nf.formatMoney(record.input.grainPrice) }}/{{ t('calc.unitTonne') }}
            </span>
          </div>
          <div class="record-details">
            <div class="record-row">
              <span>{{ t('history.weight') }}:</span>
              <span>{{ nf.formatWeight(record.input.inputWeight) }}</span>
            </div>
            <div class="record-row record-row--highlight">
              <span>{{ t('calc.creditedWeight') }}:</span>
              <span class="highlight">{{ nf.formatWeight(record.result.creditedWeight) }}</span>
            </div>
            <div class="record-row record-row--highlight">
              <span>{{ t('calc.totalCost') }}:</span>
              <span class="highlight">{{ nf.formatMoney(record.result.totalCost) }}</span>
            </div>
          </div>
          <div v-if="record.note" class="record-note">{{ record.note }}</div>
        </div>
      </SectionCard>
      <template #actions>
        <button class="swipe-btn-delete" @click="removeRecord(record.id)">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="3 6 5 6 21 6"/>
            <path d="M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2"/>
          </svg>
          {{ t('common.delete') }}
        </button>
      </template>
    </SwipeItem>
  </div>
  </PullToRefresh>
</template>

<style scoped>
.history-view {
  padding: 12px;
  padding-bottom: 60px;
}
.header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 10px;
}
.header h2 {
  margin: 0;
  font-size: 20px;
}
.btn-icon--delete {
  width: 44px;
  height: 44px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: none;
  border: none;
  border-radius: 8px;
  color: var(--color-text-secondary);
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
  transition: background 0.15s, color 0.15s;
}
.btn-icon--delete:active {
  background: var(--color-secondary-bg);
  color: var(--color-error);
}
.empty-state {
  text-align: center;
  color: var(--color-text-secondary);
  padding: 48px 16px;
  font-size: 15px;
}
.empty-icon {
  display: flex;
  justify-content: center;
  margin-bottom: 16px;
}
.empty-clock {
  width: 56px;
  height: 56px;
  border: 3px solid var(--color-border);
  border-radius: 50%;
  position: relative;
}
.empty-clock-hand {
  position: absolute;
  bottom: 50%;
  left: 50%;
  width: 2px;
  height: 16px;
  background: var(--color-border);
  border-radius: 1px;
  transform-origin: bottom center;
  transform: translateX(-50%) rotate(-30deg);
}
.empty-state p {
  margin: 0;
}
.record-header {
  display: flex;
  justify-content: space-between;
  margin-bottom: 8px;
}
.record-date {
  font-size: 13px;
  color: var(--color-text-secondary);
}
.record-elevator {
  font-size: 13px;
  font-weight: 600;
  color: var(--color-primary);
}
/* v72.6 — culture name + grain price row */
.record-culture-row {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  margin-bottom: 6px;
  font-size: 13px;
}
.record-culture { font-weight: 600; color: var(--color-text); }
.record-grain-price { color: var(--color-text-secondary); font-size: 12px; }
.record-note {
  font-size: 12px;
  color: var(--color-text-secondary);
  font-style: italic;
  margin-top: 4px;
}
.record-row {
  display: flex;
  justify-content: space-between;
  font-size: 14px;
  padding: 2px 0;
}
.record-row--highlight {
  padding: 4px 0;
}
.highlight {
  font-weight: 600;
  color: var(--color-primary);
}
.record-card {
  position: relative;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
  padding-right: 0;
}
.record-card:active {
  opacity: 0.7;
}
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
</style>
