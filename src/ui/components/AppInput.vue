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
  // Use explicit undefined check — decDigits:0 is a meaningful value
  // (force integer-only) and must NOT be skipped like a missing prop.
  if (props.intDigits === undefined && props.decDigits === undefined) return raw;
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

const focused = ref(false);

function formatWithThousands(val: number): string {
  const str = String(val);
  const dotIdx = str.indexOf('.');
  const intPart = dotIdx >= 0 ? str.slice(0, dotIdx) : str;
  const decPart = dotIdx >= 0 ? str.slice(dotIdx) : '';
  const negative = intPart.startsWith('-');
  const digits = negative ? intPart.slice(1) : intPart;
  const formatted = digits.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return (negative ? '-' : '') + formatted + decPart;
}

const inputValue = computed({
  get: () => {
    if (props.modelValue === null) return '';
    if (focused.value) return String(props.modelValue);
    return formatWithThousands(props.modelValue);
  },
  set: (val: string) => {
    // Strip thousand separators
    const clean = val.replace(/\s/g, '');
    if (clean === '') {
      emit('update:modelValue', null);
    } else {
      const clamped = clampFormat(clean);
      const normalized = clamped.replace(',', '.');
      const num = parseFloat(normalized);
      emit('update:modelValue', isNaN(num) ? null : num);
      if (clamped !== clean && inputRef.value) {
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

function findNextInput(el: HTMLInputElement): HTMLInputElement | null {
  const container = el.closest('.elevator-form-view, .calculator-view, .culture-form, form') ?? document.body;
  const inputs = Array.from(container.querySelectorAll<HTMLInputElement>(
    'input:not([type="hidden"]):not([disabled]):not([readonly])',
  )).filter(inp => inp.offsetParent !== null);
  const idx = inputs.indexOf(el);
  if (idx >= 0 && idx < inputs.length - 1) return inputs[idx + 1];
  return null;
}

function onEnter() {
  const el = inputRef.value;
  if (!el) return;
  if (props.enterkeyhint === 'done') {
    el.blur();
    return;
  }
  const next = findNextInput(el);
  if (next) next.focus();
  else el.blur();
}

/**
 * iOS auto-advance: when user taps "Done" on the numeric keyboard accessory bar,
 * iOS only blurs the input. Detect this case (blur with no other input getting focus)
 * and advance to the next field for better UX.
 */
function onBlur() {
  focused.value = false;
  const el = inputRef.value;
  if (!el || props.enterkeyhint === 'done') return;
  // After blur, check what got focus. If nothing/body — user pressed Done.
  setTimeout(() => {
    const active = document.activeElement;
    if (!active || active === document.body || active === el) {
      const next = findNextInput(el);
      if (next) next.focus();
    }
  }, 50);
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
        type="text"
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
        :class="{ 'form-input--has-suffix': !!suffix }"
        :inputmode="decDigits === 0 ? 'numeric' : 'decimal'"
        @input="inputValue = ($event.target as HTMLInputElement).value"
        @focus="focused = true; ($event.target as HTMLInputElement).select()"
        @blur="onBlur"
        @keydown.enter.prevent="onEnter"
      />
      <span v-if="suffix" class="input-suffix">{{ suffix }}</span>
    </div>
  </div>
</template>

<style scoped>
.form-group {
  margin-bottom: 8px;
  min-width: 0;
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
.input-wrapper {
  display: flex;
  align-items: center;
  border: 1px solid var(--color-border);
  border-radius: 8px;
  background: var(--color-input-bg);
  transition: border-color 0.2s;
}
.input-wrapper:focus-within {
  border-color: var(--color-primary);
  box-shadow: 0 0 0 3px var(--color-primary-alpha);
}
.has-error .input-wrapper {
  border-color: var(--color-error);
}
.form-input {
  flex: 1;
  min-width: 0;
  padding: 10px 12px;
  font-size: 16px;
  text-align: right;
  border: none;
  background: transparent;
  color: var(--color-text);
  outline: none;
  -webkit-appearance: none;
}
.form-input--has-suffix {
  padding-right: 4px;
}
.input-suffix {
  flex-shrink: 0;
  padding-right: 10px;
  color: var(--color-text-secondary);
  font-size: 12px;
  white-space: nowrap;
}
</style>
