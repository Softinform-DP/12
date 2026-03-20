<script setup lang="ts">
import { ref, watch } from 'vue';

const props = defineProps<{
  open: boolean;
  title?: string;
}>();

const emit = defineEmits<{
  close: [];
}>();

const sheetRef = ref<HTMLElement | null>(null);
const dragY = ref(0);
const dragging = ref(false);
let startY = 0;
let startTime = 0;

watch(() => props.open, (val) => {
  document.body.style.overflow = val ? 'hidden' : '';
  if (val) { dragY.value = 0; dragging.value = false; }
});

function onTouchStart(e: TouchEvent) {
  const el = sheetRef.value;
  if (!el) return;
  // Only start drag if content is scrolled to top
  if (el.scrollTop > 0) return;
  startY = e.touches[0].clientY;
  startTime = Date.now();
  dragging.value = true;
}

function onTouchMove(e: TouchEvent) {
  if (!dragging.value) return;
  const dy = e.touches[0].clientY - startY;
  if (dy < 0) { dragY.value = 0; return; }
  dragY.value = dy;
  // Prevent scroll while dragging down
  if (dy > 10) e.preventDefault();
}

function onTouchEnd() {
  if (!dragging.value) return;
  dragging.value = false;
  const velocity = dragY.value / (Date.now() - startTime) * 1000;
  // Dismiss if dragged far enough or fast enough
  if (dragY.value > 100 || velocity > 500) {
    emit('close');
  }
  dragY.value = 0;
}
</script>

<template>
  <Teleport to="body">
    <Transition name="sheet">
      <div v-if="open" class="sheet-overlay" @click.self="emit('close')">
        <div
          ref="sheetRef"
          class="sheet-content"
          :class="{ 'sheet-dragging': dragging }"
          :style="dragY > 0 ? { transform: `translateY(${dragY}px)` } : undefined"
          @touchstart.passive="onTouchStart"
          @touchmove="onTouchMove"
          @touchend="onTouchEnd"
        >
          <div class="sheet-handle" @click="emit('close')">
            <span class="sheet-handle-bar"></span>
          </div>
          <h3 v-if="title" class="sheet-title">{{ title }}</h3>
          <div class="sheet-body">
            <slot />
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.sheet-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.4);
  display: flex;
  align-items: flex-end;
  z-index: 1000;
}
.sheet-content {
  width: 100%;
  max-height: 85vh;
  background: var(--color-card-bg);
  border-radius: 16px 16px 0 0;
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
  transition: transform 0.2s ease;
  padding-bottom: env(safe-area-inset-bottom, 0px);
}
.sheet-content.sheet-dragging {
  transition: none;
}
.sheet-handle {
  display: flex;
  justify-content: center;
  padding: 10px 0 4px;
  cursor: pointer;
}
.sheet-handle-bar {
  width: 36px;
  height: 4px;
  border-radius: 2px;
  background: var(--color-border);
}
.sheet-title {
  font-size: 16px;
  font-weight: 700;
  text-align: center;
  margin: 0;
  padding: 4px 16px 12px;
  color: var(--color-text);
}
.sheet-body {
  padding: 0 16px 24px;
}
/* Transitions */
.sheet-enter-active,
.sheet-leave-active {
  transition: opacity 0.25s ease;
}
.sheet-enter-active .sheet-content,
.sheet-leave-active .sheet-content {
  transition: transform 0.25s ease;
}
.sheet-enter-from,
.sheet-leave-to {
  opacity: 0;
}
.sheet-enter-from .sheet-content,
.sheet-leave-to .sheet-content {
  transform: translateY(100%);
}
</style>
