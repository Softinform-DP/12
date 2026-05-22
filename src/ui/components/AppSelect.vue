<script setup lang="ts">
import { computed } from 'vue';
import { hapticSelection } from '../../services/Haptics';

const props = defineProps<{
  modelValue: string;
  label?: string;
  options: { value: string; label: string }[];
  hideLabel?: boolean;
  compact?: boolean;
  placeholder?: string;
}>();

const emit = defineEmits<{
  'update:modelValue': [value: string];
  change: [];
}>();

const selectId = computed(() =>
  'sel-' + (props.label || 'select')
    .toLowerCase()
    .replace(/[^a-zа-яёіїєґ0-9]+/gi, '-')
    .replace(/^-+|-+$/g, '') || 'select'
);

function onChange(event: Event) {
  const newValue = (event.target as HTMLSelectElement).value;
  // Task #10/3 — selection haptic on actual value change (Apple HIG: picker move).
  // Native select fires change only when value differs, so this is always meaningful.
  if (newValue !== props.modelValue) hapticSelection();
  emit('update:modelValue', newValue);
  emit('change');
}
</script>

<template>
  <div class="form-group" :class="{ 'form-group--no-label': hideLabel || compact, 'form-group--compact': compact }">
    <label v-if="!hideLabel && !compact && label" :for="selectId" class="form-label">{{ label }}</label>
    <select
      :id="selectId"
      :value="modelValue"
      class="form-select"
      :class="{ 'form-select--placeholder': !modelValue }"
      @change="onChange"
    >
      <option v-if="placeholder" value="" disabled hidden>{{ placeholder }}</option>
      <option
        v-for="opt in options"
        :key="opt.value"
        :value="opt.value"
      >
        {{ opt.label }}
      </option>
    </select>
  </div>
</template>

<style scoped>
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
.form-select {
  width: 100%;
  height: 44px;
  padding: 0 12px;
  font-size: 16px;
  box-sizing: border-box;
  border: 1px solid var(--color-border);
  border-radius: 8px;
  background: var(--color-input-bg);
  color: var(--color-text);
  outline: none;
  -webkit-appearance: none;
  appearance: none;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 12 12'%3E%3Cpath d='M6 8L1 3h10z' fill='%23666'/%3E%3C/svg%3E");
  background-repeat: no-repeat;
  background-position: right 12px center;
  padding-right: 32px;
}
.form-group--no-label {
  margin-bottom: 4px;
}
.form-group--compact {
  margin-bottom: 0;
  flex-shrink: 1;
  min-width: 0;
  max-width: 100%;
}
.form-group--compact .form-select {
  width: 100%;
  height: 34px;
  padding: 0 28px 0 10px;
  font-size: 14px;
  border-radius: 8px;
  background-position: right 8px center;
  text-overflow: ellipsis;
  overflow: hidden;
}
.form-select--placeholder {
  color: var(--color-text-secondary);
}
.form-select:focus {
  border-color: var(--color-primary);
  box-shadow: 0 0 0 3px var(--color-primary-alpha);
}
</style>
