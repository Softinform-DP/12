import { defineStore } from 'pinia';
import { ref } from 'vue';
import { container } from '../../services/Container';
import { eventBus, AppEvents } from '../../services/EventBus';
import type { ElevatorProfile } from '../../domain/interfaces/types';

export const useElevatorStore = defineStore('elevators', () => {
  const elevators = ref<ElevatorProfile[]>([]);
  const loading = ref(false);
  const error = ref<string | null>(null);

  async function load() {
    loading.value = true;
    error.value = null;
    try {
      elevators.value = await container.elevatorRepository.findAll();
    } catch {
      error.value = 'Failed to load elevators';
    } finally {
      loading.value = false;
    }
  }

  async function save(profile: Omit<ElevatorProfile, 'id' | 'createdAt' | 'updatedAt'>) {
    const saved = await container.elevatorRepository.save(profile);
    elevators.value.push(saved);
    eventBus.emit(AppEvents.ELEVATOR_SAVED, saved);
    return saved;
  }

  async function update(id: string, updates: Partial<Omit<ElevatorProfile, 'id' | 'createdAt'>>) {
    const updated = await container.elevatorRepository.update(id, updates);
    if (updated) {
      const index = elevators.value.findIndex(e => e.id === id);
      if (index !== -1) {
        elevators.value[index] = updated;
      }
    }
    return updated;
  }

  async function remove(id: string) {
    try {
      const success = await container.elevatorRepository.delete(id);
      if (success) {
        elevators.value = elevators.value.filter(e => e.id !== id);
        eventBus.emit(AppEvents.ELEVATOR_DELETED, id);
      }
      return success;
    } catch {
      return false;
    }
  }

  return {
    elevators,
    loading,
    error,
    load,
    save,
    update,
    remove,
  };
});
