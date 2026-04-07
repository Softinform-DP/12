<script setup lang="ts">
import { ref, onMounted, onUnmounted } from 'vue';

const visible = ref(false);
const keyboardHeight = ref(0);

let showHandler: { remove: () => void } | null = null;
let hideHandler: { remove: () => void } | null = null;
let focusHandler: ((e: FocusEvent) => void) | null = null;
let blurHandler: ((e: FocusEvent) => void) | null = null;

function isInputElement(el: Element | null): boolean {
  if (!el) return false;
  if (el.tagName === 'INPUT') {
    const type = (el as HTMLInputElement).type;
    return type === 'text' || type === 'number' || type === 'tel' || type === 'email';
  }
  if (el.tagName === 'TEXTAREA') return true;
  return false;
}

function onDoneClick(e: MouseEvent) {
  e.preventDefault();
  e.stopPropagation();
  const active = document.activeElement;
  if (!active || !isInputElement(active)) return;

  // Find next input in the same form/view container
  const container = active.closest('.elevator-form-view, .calculator-view, .culture-form, form') ?? document.body;
  const inputs = Array.from(container.querySelectorAll<HTMLInputElement>(
    'input:not([type="hidden"]):not([disabled]):not([readonly]), textarea',
  )).filter(inp => (inp as HTMLElement).offsetParent !== null);

  const idx = inputs.indexOf(active as HTMLInputElement);
  if (idx >= 0 && idx < inputs.length - 1) {
    inputs[idx + 1].focus();
  } else {
    (active as HTMLInputElement).blur();
  }
}

onMounted(async () => {
  // Show on any input focus, hide on blur
  focusHandler = (e: FocusEvent) => {
    if (isInputElement(e.target as Element)) visible.value = true;
  };
  blurHandler = () => {
    // Slight delay so focus to next input doesn't flicker the bar
    setTimeout(() => {
      if (!isInputElement(document.activeElement)) visible.value = false;
    }, 50);
  };
  document.addEventListener('focusin', focusHandler);
  document.addEventListener('focusout', blurHandler);

  // Listen to native keyboard for height (iOS only)
  try {
    const { Capacitor } = await import('@capacitor/core');
    if (Capacitor.isNativePlatform()) {
      const { Keyboard } = await import('@capacitor/keyboard');
      showHandler = await Keyboard.addListener('keyboardDidShow', (info) => {
        keyboardHeight.value = info.keyboardHeight;
      });
      hideHandler = await Keyboard.addListener('keyboardDidHide', () => {
        keyboardHeight.value = 0;
      });
    }
  } catch { /* not native */ }
});

onUnmounted(() => {
  if (focusHandler) document.removeEventListener('focusin', focusHandler);
  if (blurHandler) document.removeEventListener('focusout', blurHandler);
  showHandler?.remove();
  hideHandler?.remove();
});
</script>

<template>
  <Transition name="kbtoolbar">
    <div
      v-if="visible && keyboardHeight > 0"
      class="kb-toolbar"
      :style="{ bottom: `${keyboardHeight}px` }"
      @mousedown.prevent
    >
      <button class="kb-done" @click="onDoneClick">
        <span>{{ $t('common.done') || 'Done' }}</span>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
          <polyline points="20 6 9 17 4 12"/>
        </svg>
      </button>
    </div>
  </Transition>
</template>

<style scoped>
.kb-toolbar {
  position: fixed;
  left: 0;
  right: 0;
  height: 44px;
  background: var(--color-card-bg);
  border-top: 1px solid var(--color-border);
  display: flex;
  align-items: center;
  justify-content: flex-end;
  padding: 0 12px;
  z-index: 9999;
  box-shadow: 0 -2px 8px rgba(0,0,0,0.05);
}
.kb-done {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 8px 16px;
  background: var(--color-primary);
  color: white;
  border: none;
  border-radius: 8px;
  font-size: 15px;
  font-weight: 600;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}
.kb-done:active {
  opacity: 0.85;
}
.kbtoolbar-enter-active, .kbtoolbar-leave-active {
  transition: transform 0.2s ease, opacity 0.15s ease;
}
.kbtoolbar-enter-from, .kbtoolbar-leave-to {
  opacity: 0;
  transform: translateY(8px);
}
</style>
