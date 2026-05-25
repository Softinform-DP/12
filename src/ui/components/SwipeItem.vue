<script setup lang="ts">
import { ref, watch, useSlots, onMounted, onBeforeUnmount } from 'vue';
import { hapticLight } from '../../services/Haptics';

const props = withDefaults(defineProps<{
  /** Width of the right actions panel (left swipe) in px */
  actionsWidth?: number;
  /** Width of the left actions panel (right swipe) in px */
  leftActionsWidth?: number;
  disabled?: boolean;
}>(), {
  actionsWidth: 140,
  leftActionsWidth: 0,
  disabled: false,
});

const slots = useSlots();
const hasLeftActions = () => !!slots['left-actions'] && props.leftActionsWidth > 0;

// Auto-close when disabled changes to true
watch(() => props.disabled, (val) => {
  if (val && opened.value !== 'none') close();
});

const emit = defineEmits<{
  'swipe-open': [];
  'swipe-close': [];
}>();

const containerRef = ref<HTMLElement | null>(null);
const offsetX = ref(0);
const swiping = ref(false);
const opened = ref<'none' | 'right' | 'left'>('none');

// Close on outside touch/click
function onDocumentTouch(e: Event) {
  if (opened.value === 'none') return;
  if (containerRef.value && !containerRef.value.contains(e.target as Node)) {
    close();
  }
}

onMounted(() => {
  document.addEventListener('touchstart', onDocumentTouch, { passive: true });
  document.addEventListener('mousedown', onDocumentTouch);
});

onBeforeUnmount(() => {
  document.removeEventListener('touchstart', onDocumentTouch);
  document.removeEventListener('mousedown', onDocumentTouch);
});

let startX = 0;
let startY = 0;
let startOffset = 0;
let directionLocked: 'h' | 'v' | null = null;
// Task #10/3 — track threshold crossing for one-shot haptic per gesture.
// Apple HIG: light impact when user's swipe crosses the "will commit on release" point.
let hapticFiredThisGesture = false;

function onTouchStart(e: TouchEvent) {
  if (props.disabled) return;
  startX = e.touches[0].clientX;
  startY = e.touches[0].clientY;
  startOffset = offsetX.value;
  directionLocked = null;
  swiping.value = true;
  hapticFiredThisGesture = false;
}

function onTouchMove(e: TouchEvent) {
  if (!swiping.value) return;
  const dx = e.touches[0].clientX - startX;
  const dy = e.touches[0].clientY - startY;
  const adx = Math.abs(dx);
  const ady = Math.abs(dy);

  // v72.4 + v72.3 fix — ratio-based direction lock with guaranteed commit.
  //   • Clear intent (one axis > other × 1.3) → lock immediately at ≥6px.
  //   • Ambiguous diagonal → keep watching, BUT force-lock to the dominant axis
  //     once total movement ≥16px. (v72.2 BUG: pure ratio gate left diagonal
  //     swipes permanently unlocked → swipe never engaged. This restores it.)
  if (!directionLocked) {
    if (adx + ady < 6) return; // dead zone — wait for real intent
    if (adx > ady * 1.3) directionLocked = 'h';
    else if (ady > adx * 1.3) directionLocked = 'v';
    else if (adx + ady >= 16) directionLocked = adx >= ady ? 'h' : 'v'; // force commit
    else return; // still ambiguous, < 16px — keep watching
  }

  if (directionLocked === 'v') return;

  e.preventDefault();
  let newOffset = startOffset + dx;

  const rightLimit = -props.actionsWidth;
  const leftLimit = hasLeftActions() ? props.leftActionsWidth : 0;

  // Rubber band beyond limits
  if (newOffset > leftLimit) {
    const over = newOffset - leftLimit;
    newOffset = leftLimit + over * 0.2;
  }
  if (newOffset < rightLimit) {
    const over = rightLimit - newOffset;
    newOffset = rightLimit - over * 0.2;
  }
  // Block right swipe if no left actions
  if (!hasLeftActions() && newOffset > 0) {
    newOffset = newOffset * 0.2;
  }

  offsetX.value = newOffset;

  // Task #10/3 — light impact when user crosses the snap-open threshold
  // during the swipe (Apple HIG: tactile preview of commit point).
  // Same threshold values used in onTouchEnd for snap decision.
  const rightThreshold = props.actionsWidth * 0.35;
  const leftThreshold = props.leftActionsWidth * 0.35;
  const past = newOffset < -rightThreshold || (hasLeftActions() && newOffset > leftThreshold);
  if (past && !hapticFiredThisGesture) {
    hapticLight();
    hapticFiredThisGesture = true;
  }
}

function onTouchEnd() {
  if (!swiping.value) return;
  swiping.value = false;

  const rightThreshold = props.actionsWidth * 0.35;
  const leftThreshold = props.leftActionsWidth * 0.35;

  if (offsetX.value < -rightThreshold) {
    // Open right actions (left swipe)
    offsetX.value = -props.actionsWidth;
    if (opened.value !== 'right') { opened.value = 'right'; emit('swipe-open'); }
  } else if (hasLeftActions() && offsetX.value > leftThreshold) {
    // Open left actions (right swipe)
    offsetX.value = props.leftActionsWidth;
    if (opened.value !== 'left') { opened.value = 'left'; emit('swipe-open'); }
  } else {
    // Close
    offsetX.value = 0;
    if (opened.value !== 'none') { opened.value = 'none'; emit('swipe-close'); }
  }
}

function close() {
  offsetX.value = 0;
  opened.value = 'none';
}

defineExpose({ close, opened });
</script>

<template>
  <div ref="containerRef" class="swipe-container" :class="{ 'swipe-swiping': swiping }">
    <!-- Left actions (revealed on right swipe) -->
    <div
      v-if="hasLeftActions()"
      class="swipe-left-actions"
      :style="{ width: leftActionsWidth + 'px' }"
    >
      <div class="swipe-actions-inner">
        <slot name="left-actions" :close="close" />
      </div>
    </div>
    <div
      class="swipe-content"
      :style="{ transform: `translateX(${offsetX}px)` }"
      @touchstart.passive="onTouchStart"
      @touchmove="onTouchMove"
      @touchend="onTouchEnd"
    >
      <slot />
    </div>
    <!-- Right actions (revealed on left swipe) -->
    <div
      class="swipe-actions"
      :style="{ width: actionsWidth + 'px' }"
    >
      <div class="swipe-actions-inner">
        <slot name="actions" :close="close" />
      </div>
    </div>
  </div>
</template>

<style scoped>
.swipe-container {
  position: relative;
  overflow: hidden;
}
.swipe-content {
  position: relative;
  z-index: 1;
  background: var(--color-card-bg);
  transition: transform 0.25s cubic-bezier(0.25, 0.46, 0.45, 0.94);
}
.swipe-swiping .swipe-content {
  transition: none;
}
.swipe-actions {
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 0;
}
.swipe-left-actions {
  position: absolute;
  top: 0;
  left: 0;
  bottom: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 0;
}
.swipe-actions :deep(button),
.swipe-left-actions :deep(button) {
  display: flex;
  align-items: center;
  justify-content: center;
  border: none;
  color: #fff;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  padding: 12px 8px;
  gap: 4px;
  flex-direction: column;
  border-radius: 0;
  min-height: 0;
  width: 100%;
}
.swipe-actions :deep(.swipe-btn-edit) {
  background: #1976D2;
}
.swipe-actions :deep(.swipe-btn-delete) {
  background: #D32F2F;
}
.swipe-actions :deep(.swipe-btn-archive) {
  background: #F57C00;
}
.swipe-actions :deep(.swipe-btn-preview) {
  background: #1565C0;
}
.swipe-actions :deep(.swipe-btn-analysis) {
  background: #6a1b9a;
}
.swipe-actions-inner {
  display: flex;
  flex-direction: row;
  align-items: stretch;
  border-radius: 8px;
  overflow: hidden;
}
</style>
