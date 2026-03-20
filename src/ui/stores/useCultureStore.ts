import { defineStore } from 'pinia';
import { ref } from 'vue';
import { container } from '../../services/Container';
import type { Culture } from '../../domain/interfaces/types';

export const useCultureStore = defineStore('cultures', () => {
  const cultures = ref<Culture[]>([]);
  const loading = ref(false);

  async function load() {
    loading.value = true;
    try {
      cultures.value = await container.cultureRepository.findAll();
    } catch {
      cultures.value = [];
    } finally {
      loading.value = false;
    }
  }

  async function add(name: string, price: number, date?: string, baseHumidity = 0, baseMixin = 0): Promise<boolean> {
    try {
      const culture = await container.cultureRepository.save(name, price, date, baseHumidity, baseMixin);
      cultures.value.push(culture);
      return true;
    } catch {
      return false;
    }
  }

  async function rename(id: string, name: string): Promise<boolean> {
    try {
      const updated = await container.cultureRepository.rename(id, name);
      if (!updated) return false;
      const idx = cultures.value.findIndex(c => c.id === id);
      if (idx !== -1) cultures.value[idx] = updated;
      return true;
    } catch {
      return false;
    }
  }

  async function addPrice(id: string, price: number, date?: string): Promise<boolean> {
    try {
      const updated = await container.cultureRepository.addPrice(id, price, date);
      if (!updated) return false;
      const idx = cultures.value.findIndex(c => c.id === id);
      if (idx !== -1) cultures.value[idx] = updated;
      return true;
    } catch {
      return false;
    }
  }

  async function remove(id: string): Promise<boolean> {
    try {
      const ok = await container.cultureRepository.delete(id);
      if (ok) cultures.value = cultures.value.filter(c => c.id !== id);
      return ok;
    } catch {
      return false;
    }
  }

  async function updateBaseIndicators(id: string, baseHumidity: number, baseMixin: number): Promise<boolean> {
    try {
      const updated = await container.cultureRepository.updateBaseIndicators(id, baseHumidity, baseMixin);
      if (!updated) return false;
      const idx = cultures.value.findIndex(c => c.id === id);
      if (idx !== -1) cultures.value[idx] = updated;
      return true;
    } catch {
      return false;
    }
  }

  function getCurrentPrice(culture: Culture): number {
    if (culture.prices.length === 0) return 0;
    return culture.prices[culture.prices.length - 1].price;
  }

  return { cultures, loading, load, add, rename, addPrice, remove, updateBaseIndicators, getCurrentPrice };
});
