<script setup lang="ts">
import { ref, watch } from 'vue';
import { hapticLight } from '../../services/Haptics';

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
  if (val) {
    dragY.value = 0;
    dragging.value = false;
    // Task #10/3 — light haptic on sheet appear (Apple HIG: subtle UI transition).
    hapticLight();
  }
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
/* Task #10/Polish — glassmorphism aligned with iOS 26 Liquid Glass / Material 3 Expressive
   guidance from May-2026 sources (Josh Comeau, Apple HIG, Material Design 3).
   Tunables:
     • Sheet blur 18px (Josh ~16-20 range; iOS Liquid Glass softer than older iOS 16 sheets).
     • Saturation 140% (Josh) — lifts colors behind glass without over-saturating.
     • Brightness ±10% adapts per theme (light: 108% to brighten dim content behind;
       dark: 115% to lift mid-tones for legibility).
     • Surface opacity ~62% (true glass-feel) — was 78% which read as semi-opaque card.
     • Overlay blur 4px (gentle hint, sheet does heavy lifting).
     • color-mix in oklch — perceptually uniform blending (2024+ baseline; srgb fallback). */
.sheet-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.28);
  display: flex;
  align-items: flex-end;
  z-index: 1000;
  -webkit-backdrop-filter: blur(4px);
  backdrop-filter: blur(4px);
}
@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
  .sheet-overlay { background: rgba(0, 0, 0, 0.5); }
}
.sheet-content {
  width: 100%;
  max-height: calc(85vh - env(keyboard-inset-height, 0px));
  background: color-mix(in oklch, var(--color-card-bg) 62%, transparent);
  -webkit-backdrop-filter: blur(18px) saturate(140%) brightness(108%);
  backdrop-filter: blur(18px) saturate(140%) brightness(108%);
  border-radius: 20px 20px 0 0; /* iOS 26 Liquid Glass: softer top corners (20-24) */
  border-top: 1px solid color-mix(in oklch, var(--color-border) 50%, transparent);
  /* Subtle top-light specular hint (Apple Liquid Glass refraction approximation) */
  box-shadow:
    inset 0 1px 0 color-mix(in oklch, white 35%, transparent),
    0 -2px 20px rgba(0, 0, 0, 0.06);
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
  transition: transform 0.2s ease;
  padding-bottom: max(env(safe-area-inset-bottom, 0px), env(keyboard-inset-height, 0px));
}
/* Dark mode: invert brightness adjustment + slightly stronger highlight for depth */
.theme-dark .sheet-content {
  -webkit-backdrop-filter: blur(18px) saturate(140%) brightness(115%);
  backdrop-filter: blur(18px) saturate(140%) brightness(115%);
  box-shadow:
    inset 0 1px 0 color-mix(in oklch, white 12%, transparent),
    0 -2px 20px rgba(0, 0, 0, 0.3);
}
/* Browsers without backdrop-filter — solid fill (graceful degradation) */
@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
  .sheet-content { background: var(--color-card-bg); }
}
/* color-mix in oklch is Chromium 111+/Safari 16.4+. Fallback to srgb form,
   then to solid for very old browsers. */
@supports not (background: color-mix(in oklch, white 50%, transparent)) {
  .sheet-content { background: color-mix(in srgb, var(--color-card-bg) 62%, transparent); }
}
@supports not (background: color-mix(in srgb, white 50%, transparent)) {
  .sheet-content { background: var(--color-card-bg); }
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
