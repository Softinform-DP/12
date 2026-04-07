<script setup lang="ts">
import { ref, onMounted, onUnmounted, computed } from 'vue';
import { useI18n } from 'vue-i18n';

const { t } = useI18n();

const visible = ref(false);
const keyboardHeight = ref(0);
const hasNext = ref(false);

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

function getInputs(activeEl: Element): HTMLInputElement[] {
  const container = activeEl.closest('.elevator-form-view, .calculator-view, .culture-form, form') ?? document.body;
  return Array.from(container.querySelectorAll<HTMLInputElement>(
    'input:not([type="hidden"]):not([disabled]):not([readonly]), textarea',
  )).filter(inp => (inp as HTMLElement).offsetParent !== null);
}

function updateHasNext() {
  const active = document.activeElement;
  if (!active || !isInputElement(active)) {
    hasNext.value = false;
    return;
  }
  const inputs = getInputs(active);
  const idx = inputs.indexOf(active as HTMLInputElement);
  hasNext.value = idx >= 0 && idx < inputs.length - 1;
}

function onAction(e: MouseEvent) {
  e.preventDefault();
  e.stopPropagation();
  const active = document.activeElement;
  if (!active || !isInputElement(active)) return;

  const inputs = getInputs(active);
  const idx = inputs.indexOf(active as HTMLInputElement);

  if (idx >= 0 && idx < inputs.length - 1) {
    inputs[idx + 1].focus();
  } else {
    (active as HTMLInputElement).blur();
  }
}

onMounted(async () => {
  focusHandler = (e: FocusEvent) => {
    if (isInputElement(e.target as Element)) {
      visible.value = true;
      updateHasNext();
    }
  };
  blurHandler = () => {
    setTimeout(() => {
      if (!isInputElement(document.activeElement)) visible.value = false;
      else updateHasNext();
    }, 50);
  };
  document.addEventListener('focusin', focusHandler);
  document.addEventListener('focusout', blurHandler);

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

const buttonLabel = computed(() => hasNext.value ? t('common.next') : t('common.done'));
</script>

<template>
  <Transition name="kbtoolbar">
    <div
      v-if="visible && keyboardHeight > 0"
      class="kb-toolbar"
      :style="{ bottom: `${keyboardHeight}px` }"
      @mousedown.prevent
      @touchstart.prevent
    >
      <button class="kb-action" @click="onAction" @mousedown.prevent>
        {{ buttonLabel }}
        <svg v-if="hasNext" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
          <line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/>
        </svg>
        <svg v-else width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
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
  height: 40px;
  background: rgba(247, 247, 247, 0.96);
  backdrop-filter: saturate(180%) blur(20px);
  -webkit-backdrop-filter: saturate(180%) blur(20px);
  border-top: 0.5px solid rgba(0, 0, 0, 0.1);
  display: flex;
  align-items: center;
  justify-content: flex-end;
  padding: 0 12px;
  z-index: 9999;
}
.theme-dark .kb-toolbar {
  background: rgba(40, 40, 40, 0.96);
  border-top-color: rgba(255, 255, 255, 0.08);
}
.kb-action {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 6px 12px;
  background: transparent;
  color: var(--color-primary);
  border: none;
  border-radius: 8px;
  font-size: 16px;
  font-weight: 600;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
  transition: opacity 0.1s;
}
.kb-action:active {
  opacity: 0.4;
}
.kbtoolbar-enter-active, .kbtoolbar-leave-active {
  transition: opacity 0.18s ease;
}
.kbtoolbar-enter-from, .kbtoolbar-leave-to {
  opacity: 0;
}
</style>
