<script setup lang="ts">
import { ref } from 'vue';

defineProps<{
  text: string;
}>();

const open = ref(false);

function toggle() {
  open.value = !open.value;
  if (open.value) {
    setTimeout(() => { open.value = false; }, 5000);
  }
}
</script>

<template>
  <span class="info-tip-wrapper">
    <button class="info-tip-btn" @click.stop="toggle" type="button" aria-label="Info">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <circle cx="12" cy="12" r="10"/>
        <line x1="12" y1="16" x2="12" y2="12"/>
        <line x1="12" y1="8" x2="12.01" y2="8"/>
      </svg>
    </button>
    <Transition name="tip-fade">
      <div v-if="open" class="info-tip-bubble" @click.stop>
        {{ text }}
      </div>
    </Transition>
  </span>
</template>

<style scoped>
.info-tip-wrapper {
  position: relative;
  display: inline-flex;
  align-items: center;
  vertical-align: middle;
}
.info-tip-btn {
  background: none;
  border: none;
  padding: 4px;
  margin: -4px 0 -4px 4px;
  color: var(--color-text-secondary);
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  -webkit-tap-highlight-color: transparent;
}
.info-tip-btn:active {
  color: var(--color-primary);
}
.info-tip-bubble {
  position: absolute;
  bottom: calc(100% + 8px);
  left: 50%;
  transform: translateX(-50%);
  background: var(--color-text);
  color: var(--color-bg);
  font-size: 13px;
  line-height: 1.4;
  padding: 8px 12px;
  border-radius: 8px;
  max-width: 260px;
  min-width: 180px;
  z-index: 100;
  box-shadow: 0 4px 12px rgba(0,0,0,0.15);
  pointer-events: auto;
}
.tip-fade-enter-active,
.tip-fade-leave-active {
  transition: opacity 0.15s ease;
}
.tip-fade-enter-from,
.tip-fade-leave-to {
  opacity: 0;
}
</style>
