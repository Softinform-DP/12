import { defineStore } from 'pinia';
import { ref } from 'vue';
import { container } from '../../services/Container';
import type { CalculationRecord } from '../../domain/interfaces/types';

export const useHistoryStore = defineStore('history', () => {
  const records = ref<CalculationRecord[]>([]);
  const loading = ref(false);
  const error = ref<string | null>(null);

  async function load() {
    loading.value = true;
    error.value = null;
    try {
      records.value = await container.historyRepository.findAll();
    } catch {
      error.value = 'Failed to load history';
    } finally {
      loading.value = false;
    }
  }

  async function remove(id: string) {
    try {
      const success = await container.historyRepository.delete(id);
      if (success) {
        records.value = records.value.filter(r => r.id !== id);
      }
      return success;
    } catch {
      return false;
    }
  }

  async function clearAll() {
    try {
      await container.historyRepository.deleteAll();
      records.value = [];
    } catch {
      // silent
    }
  }

  return { records, loading, error, load, remove, clearAll };
});
