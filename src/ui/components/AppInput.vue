<script setup lang="ts">
import { ref, computed } from 'vue';

const props = withDefaults(defineProps<{
  modelValue: number | null;
  label: string;
  type?: 'number' | 'text';
  min?: number;
  max?: number;
  step?: string;
  required?: boolean;
  suffix?: string;
  placeholder?: string;
  enterkeyhint?: 'next' | 'done' | 'go' | 'search' | 'send';
  /** Max digits in integer part (e.g. 2 → max 99) */
  intDigits?: number;
  /** Max digits in decimal part (e.g. 2 → max .99) */
  decDigits?: number;
}>(), {
  type: 'number',
  required: false,
  step: 'any',
  enterkeyhint: 'next',
});

const inputRef = ref<HTMLInputElement | null>(null);

const inputId = computed(() =>
  props.label
    .toLowerCase()
    .replace(/[^a-zа-яёіїєґ0-9]+/gi, '-')
    .replace(/^-+|-+$/g, '') || 'input'
);

const emit = defineEmits<{
  'update:modelValue': [value: number | null];
  change: [];
}>();

/**
 * Clamp raw input string to allowed int/dec digit limits.
 * E.g. intDigits=2, decDigits=2: "123.456" → "12.45"
 */
function clampFormat(raw: string): string {
  if (!props.intDigits && !props.decDigits) return raw;
  const normalized = raw.replace(',', '.');
  const dotIdx = normalized.indexOf('.');
  let intPart = dotIdx >= 0 ? normalized.slice(0, dotIdx) : normalized;
  let decPart = dotIdx >= 0 ? normalized.slice(dotIdx + 1) : '';
  // Preserve leading minus
  const negative = intPart.startsWith('-');
  if (negative) intPart = intPart.slice(1);
  if (props.intDigits && intPart.length > props.intDigits) {
    intPart = intPart.slice(0, props.intDigits);
  }
  if (props.decDigits !== undefined && decPart.length > props.decDigits) {
    decPart = decPart.slice(0, props.decDigits);
  }
  if (props.decDigits === 0 && dotIdx >= 0) {
    return (negative ? '-' : '') + intPart;
  }
  return (negative ? '-' : '') + intPart + (dotIdx >= 0 ? '.' + decPart : '');
}

const inputValue = computed({
  get: () => props.modelValue === null ? '' : String(props.modelValue),
  set: (val: string) => {
    if (val === '') {
      emit('update:modelValue', null);
    } else {
      const clamped = clampFormat(val);
      const normalized = clamped.replace(',', '.');
      const num = parseFloat(normalized);
      emit('update:modelValue', isNaN(num) ? null : num);
      // If input was clamped, update the DOM element directly
      if (clamped !== val && inputRef.value) {
        inputRef.value.value = clamped;
      }
    }
    emit('change');
  },
});

const hasError = computed(() => {
  if (!props.required && props.modelValue === null) return false;
  if (props.required && props.modelValue === null) return true;
  if (props.modelValue !== null) {
    if (props.min !== undefined && props.modelValue < props.min) return true;
    if (props.max !== undefined && props.modelValue > props.max) return true;
  }
  return false;
});

function onEnter() {
  const el = inputRef.value;
  if (!el) return;

  if (props.enterkeyhint === 'done') {
    el.blur();
    return;
  }

  // Find all visible inputs in the closest form-like ancestor
  const container = el.closest('.elevator-form-view, .calculator-view, .culture-form, form') ?? document.body;
  const inputs = Array.from(container.querySelectorAll<HTMLInputElement>(
    'input:not([type="hidden"]):not([disabled]):not([readonly])',
  )).filter(inp => inp.offsetParent !== null);

  const idx = inputs.indexOf(el);
  if (idx >= 0 && idx < inputs.length - 1) {
    inputs[idx + 1].focus();
  } else {
    el.blur();
  }
}

defineExpose({ focus: () => inputRef.value?.focus() });
</script>

<template>
  <div class="form-group" :class="{ 'has-error': hasError, 'required': required }">
    <label v-if="label" :for="inputId" class="form-label">{{ label }}</label>
    <div class="input-wrapper">
      <input
        ref="inputRef"
        :id="inputId"
        :type="type"
        :value="inputValue"
        :min="min"
        :max="max"
        :step="step"
        :required="required"
        :placeholder="placeholder"
        :enterkeyhint="enterkeyhint"
        :aria-label="label"
        :aria-invalid="hasError || undefined"
        :aria-required="required || undefined"
        class="form-input"
        :inputmode="decDigits === 0 ? 'numeric' : 'decimal'"
        @input="inputValue = ($event.target as HTMLInputElement).value"
        @keydown.enter.prevent="onEnter"
      />
      <span v-if="suffix" class="input-suffix">{{ suffix }}</span>
    </div>
  </div>
</template>

<style scoped>
.form-group {
  margin-bottom: 12px;
}
.form-label {
  display: block;
  font-size: 13px;
  color: var(--color-text-secondary);
  margin-bottom: 4px;
}
.required .form-label::after {
  content: ' *';
  color: var(--color-error);
}
.input-wrapper {
  position: relative;
  display: flex;
  align-items: center;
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
  transition: border-color 0.2s;
  -webkit-appearance: none;
}
.form-input:focus {
  border-color: var(--color-primary);
  box-shadow: 0 0 0 3px var(--color-primary-alpha);
}
.has-error .form-input {
  border-color: var(--color-error);
}
.input-suffix {
  position: absolute;
  right: 12px;
  color: var(--color-text-secondary);
  font-size: 14px;
  pointer-events: none;
}
</style>
