<script setup lang="ts">
import { ref, computed, onMounted } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';
import { useElevatorStore } from '../stores/useElevatorStore';
import { useCalculatorStore } from '../stores/useCalculatorStore';
import { useSettingsStore } from '../stores/useSettingsStore';
import { useToast } from '../composables/useToast';
import { paywall } from '../../services/Paywall';
import SectionCard from '../components/SectionCard.vue';
import SwipeItem from '../components/SwipeItem.vue';
import AppSpinner from '../components/AppSpinner.vue';
import { useConfirmSheet } from '../composables/useConfirmSheet';
import type { ElevatorProfile } from '../../domain/interfaces/types';
import { hapticHeavy } from '../../services/Haptics';

const { t } = useI18n();
const router = useRouter();
const store = useElevatorStore();
const calc = useCalculatorStore();
const settings = useSettingsStore();
const toast = useToast();
const { confirm } = useConfirmSheet();

const searchQuery = ref('');

const filteredElevators = computed(() => {
  if (!searchQuery.value.trim()) return store.elevators;
  const q = searchQuery.value.toLowerCase().trim();
  return store.elevators.filter(e => e.name.toLowerCase().includes(q));
});

onMounted(() => store.load());

function addElevator() {
  if (!paywall.canAddElevator(store.elevators.length)) {
    toast.show(t('settings.elevatorLimit'), 'info');
    return;
  }
  router.push('/elevators/new');
}

function useElevator(elevator: ElevatorProfile) {
  if (elevator.country && elevator.country !== settings.country) {
    settings.setCountry(elevator.country);
  }
  calc.loadFromElevator(elevator);
  calc.calculate();
  router.push('/');
}

async function deleteElevator(elevator: ElevatorProfile) {
  hapticHeavy(); // Task #10/3 — destructive confirm
  const ok = await confirm({
    title: t('elevators.confirmDelete', { name: elevator.name }),
    destructive: true,
    confirmLabel: t('common.delete'),
  });
  if (!ok) return;
  const success = await store.remove(elevator.id);
  if (success) {
    toast.show(t('elevators.deleted'), 'success');
  } else {
    toast.show(t('common.error'), 'error');
  }
}
</script>

<template>
  <div class="elevators-view">
    <div class="header">
      <h2>{{ t('elevators.title') }}</h2>
      <button class="btn btn-primary btn-sm" @click="addElevator">
        + {{ t('elevators.add') }}
      </button>
    </div>

    <div v-if="store.elevators.length > 0" class="search-bar">
      <input
        v-model="searchQuery"
        type="text"
        class="search-input"
        :placeholder="t('common.search')"
        enterkeyhint="search"
      />
    </div>

    <AppSpinner v-if="store.loading" />

    <div v-if="store.elevators.length === 0 && !store.loading" class="empty-state">
      <div class="empty-icon">
        <div class="empty-building">
          <div class="empty-building-body"></div>
          <div class="empty-building-silo"></div>
        </div>
      </div>
      <p>{{ t('elevators.empty') }}</p>
    </div>

    <SwipeItem
      v-for="elevator in filteredElevators"
      :key="elevator.id"
      :actions-width="140"
    >
      <SectionCard>
        <div class="elevator-card" @click="router.push(`/elevators/${elevator.id}`)">
          <div class="elevator-top">
            <div>
              <div class="elevator-name">{{ elevator.name }}</div>
              <div v-if="elevator.cultureBaseIndicators && Object.keys(elevator.cultureBaseIndicators).length > 0" class="elevator-meta">
                {{ Object.keys(elevator.cultureBaseIndicators).length }} {{ t('elevators.culturesCount') }}
              </div>
            </div>
          </div>
        </div>
      </SectionCard>
      <template #actions>
        <button class="swipe-btn-edit" @click="router.push(`/elevators/${elevator.id}`)">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
          {{ t('common.edit') }}
        </button>
        <button class="swipe-btn-delete" @click="deleteElevator(elevator)">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2"/></svg>
          {{ t('common.delete') }}
        </button>
      </template>
    </SwipeItem>

    <div v-if="store.elevators.length > 0 && filteredElevators.length === 0" class="empty-state">
      <p>{{ t('common.noResults') }}</p>
    </div>
  </div>
</template>

<style scoped>
.elevators-view {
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
.empty-state {
  text-align: center;
  color: var(--color-text-secondary);
  padding: 48px 16px;
  font-size: 15px;
}
.empty-state p {
  margin: 0;
}
.empty-icon {
  display: flex;
  justify-content: center;
  margin-bottom: 16px;
}
.empty-building {
  display: flex;
  align-items: flex-end;
  gap: 3px;
  height: 50px;
}
.empty-building-body {
  width: 32px;
  height: 42px;
  border: 3px solid var(--color-border);
  border-radius: 3px 3px 0 0;
}
.empty-building-silo {
  width: 14px;
  height: 34px;
  border: 3px solid var(--color-border);
  border-radius: 3px 3px 0 0;
}
.elevator-card {
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}
.elevator-card:active {
  opacity: 0.7;
}
.elevator-top {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 8px;
}
.elevator-name {
  font-size: 17px;
  font-weight: 600;
  margin-bottom: 4px;
}
.elevator-meta {
  font-size: 13px;
  color: var(--color-text-secondary);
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
.btn-primary {
  background: var(--color-primary);
  color: white;
}
.btn-sm {
  padding: 8px 14px;
  font-size: 13px;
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
