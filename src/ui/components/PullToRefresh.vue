<script setup lang="ts">
/**
 * Pull-to-refresh — Material 3 + iOS HIG aligned.
 *
 * Spec sources (May 2026):
 *  - Material 3 motion tokens: short3 (150ms) standard-decelerate for indicator fade.
 *  - Sina Samaki — Custom Pull to Refresh: threshold 80dp, rotation proportional to distance.
 *  - Apple HIG: light impact on threshold crossing, success on refresh complete.
 *
 * Behaviour:
 *   1. User pulls list down from top → indicator slides in, rotates proportionally.
 *   2. When pull > 80px → haptic light + visual "snap" (indicator fully visible).
 *   3. Release after threshold → @refresh event fires; spinner animates while parent
 *      awaits async work.
 *   4. Parent calls `done()` (passed in event payload) → indicator fades out + haptic success.
 *   5. Min visible refresh duration 500ms (prevents flash on instant work).
 *
 * Slot: default — wraps the scrollable content.
 *
 * Reduce-motion: animations swap to instant; haptics still fire (they're not motion).
 */
import { ref, onMounted, onBeforeUnmount } from 'vue';
import { hapticLight, hapticSuccess } from '../../services/Haptics';

defineProps<{
  /** Optional disable flag — e.g. while a modal is open above the list. */
  disabled?: boolean;
}>();

const emit = defineEmits<{
  /** Fires when user releases past the threshold. Parent should do async refresh,
   *  then call the provided `done` callback. */
  refresh: [done: () => void];
}>();

const THRESHOLD_PX = 80;          // Material 3 / iOS standard pull distance
const MAX_PULL_PX = 140;          // rubber-band cap (~1.75× threshold)
const MIN_REFRESH_MS = 500;       // anti-flash min visible spinner duration

const rootRef = ref<HTMLElement | null>(null);
const pullDistance = ref(0);
const refreshing = ref(false);
const thresholdReached = ref(false);
const dragging = ref(false); // reactive — drives .gesture-active class to disable transitions during drag

let startY = 0;
let active = false;
let crossedHapticFired = false;

function findScrollableAncestor(el: HTMLElement | null): HTMLElement | null {
  let node: HTMLElement | null = el;
  while (node) {
    const overflowY = getComputedStyle(node).overflowY;
    if ((overflowY === 'auto' || overflowY === 'scroll') && node.scrollHeight > node.clientHeight) {
      return node;
    }
    node = node.parentElement;
  }
  return null;
}

function isAtTop(): boolean {
  // The scrollable parent in this app is .app-content (overflow-y:auto on the layout main).
  // We detect it dynamically to stay decoupled from layout details.
  if (window.scrollY > 0) return false; // safety for non-Capacitor environments
  const scroller = findScrollableAncestor(rootRef.value);
  if (!scroller) return true; // nothing scrolls → always at top
  return scroller.scrollTop <= 0;
}

function onTouchStart(e: TouchEvent) {
  if (refreshing.value) return;
  if (!isAtTop()) return;
  startY = e.touches[0].clientY;
  active = true;
  dragging.value = true;
  crossedHapticFired = false;
}

function onTouchMove(e: TouchEvent) {
  if (!active) return;
  const dy = e.touches[0].clientY - startY;
  if (dy <= 0) { pullDistance.value = 0; return; }
  // Rubber band beyond threshold — divide overshoot for resistance feel.
  let d = dy;
  if (d > THRESHOLD_PX) {
    const over = d - THRESHOLD_PX;
    d = THRESHOLD_PX + over * 0.4;
  }
  if (d > MAX_PULL_PX) d = MAX_PULL_PX;
  pullDistance.value = d;

  // Prevent default browser pull-down once we're actively dragging — but only
  // after meaningful movement (>10px) so micro-jitter doesn't kill scroll handover.
  if (dy > 10) e.preventDefault();

  // Threshold crossing — one-shot light haptic.
  const past = d >= THRESHOLD_PX;
  thresholdReached.value = past;
  if (past && !crossedHapticFired) {
    hapticLight();
    crossedHapticFired = true;
  } else if (!past) {
    crossedHapticFired = false;
  }
}

function onTouchEnd() {
  if (!active) return;
  active = false;
  dragging.value = false; // re-enable transitions so snap-back / snap-to-refreshing animates
  if (pullDistance.value >= THRESHOLD_PX && !refreshing.value) {
    startRefresh();
  } else {
    pullDistance.value = 0;
    thresholdReached.value = false;
  }
}

function startRefresh() {
  refreshing.value = true;
  pullDistance.value = THRESHOLD_PX;
  const startTime = Date.now();
  emit('refresh', () => {
    const elapsed = Date.now() - startTime;
    const wait = Math.max(0, MIN_REFRESH_MS - elapsed);
    setTimeout(() => {
      refreshing.value = false;
      pullDistance.value = 0;
      thresholdReached.value = false;
      hapticSuccess();
    }, wait);
  });
}

onMounted(() => {
  const el = rootRef.value;
  if (!el) return;
  el.addEventListener('touchstart', onTouchStart, { passive: true });
  el.addEventListener('touchmove', onTouchMove, { passive: false });
  el.addEventListener('touchend', onTouchEnd);
  el.addEventListener('touchcancel', onTouchEnd);
});

onBeforeUnmount(() => {
  const el = rootRef.value;
  if (!el) return;
  el.removeEventListener('touchstart', onTouchStart);
  el.removeEventListener('touchmove', onTouchMove);
  el.removeEventListener('touchend', onTouchEnd);
  el.removeEventListener('touchcancel', onTouchEnd);
});
</script>

<template>
  <div ref="rootRef" class="ptr-root" :class="{ 'gesture-active': dragging }">
    <!-- Indicator slides down from -50px to threshold position -->
    <div
      class="ptr-indicator"
      :class="{ 'ptr-indicator--spinning': refreshing, 'ptr-indicator--ready': thresholdReached && !refreshing }"
      :style="{
        transform: `translateX(-50%) translateY(${refreshing ? THRESHOLD_PX / 2 : pullDistance - 50}px) rotate(${refreshing ? 0 : pullDistance * 3}deg)`,
        opacity: pullDistance > 8 || refreshing ? Math.min(1, pullDistance / THRESHOLD_PX) : 0,
      }"
      aria-hidden="true"
    >
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
        <polyline points="23 4 23 10 17 10" />
        <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" />
      </svg>
    </div>
    <!-- v72.3 fix — content transform ONLY applied when actively pulling or refreshing.
         Was: empty transform always present → iOS WKWebView composite-layer subtly offset
         touch hit-test from visual position → user reported "finger above swipe row".
         Now: when idle, NO transform style → DOM box matches touch coords exactly. -->
    <div
      class="ptr-content"
      :style="(refreshing || pullDistance > 0)
        ? { transform: `translateY(${refreshing ? THRESHOLD_PX * 0.5 : pullDistance * 0.5}px)` }
        : {}"
    >
      <slot />
    </div>
  </div>
</template>

<style scoped>
.ptr-root {
  position: relative;
  width: 100%;
  /* No overflow — content's natural scroll continues to work. */
}
.ptr-indicator {
  position: absolute;
  top: 0;
  left: 50%;
  width: 36px;
  height: 36px;
  border-radius: 50%;
  background: var(--color-card-bg);
  color: var(--color-primary);
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.15);
  display: flex;
  align-items: center;
  justify-content: center;
  /* M3 standard-decelerate (cubic-bezier(0, 0, 0, 1)) on release — both opacity and transform animate. */
  transition: opacity 150ms cubic-bezier(0, 0, 0, 1), transform 250ms cubic-bezier(0.05, 0.7, 0.1, 1);
  pointer-events: none;
  z-index: 5;
}
.ptr-indicator--ready { color: var(--color-primary); }
.ptr-indicator--spinning svg {
  animation: ptr-spin 800ms linear infinite;
}
.ptr-content {
  transition: transform 250ms cubic-bezier(0.05, 0.7, 0.1, 1);
}
/* Bypass content transition during the gesture itself for direct finger-follow.
   Vue applies inline style; we just need the easing to kick in on release. */
.ptr-root.gesture-active .ptr-content,
.ptr-root.gesture-active .ptr-indicator {
  transition: none !important;
}
@keyframes ptr-spin {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}
@media (prefers-reduced-motion: reduce) {
  .ptr-indicator, .ptr-content { transition: none; }
  .ptr-indicator--spinning svg { animation: none; }
}
</style>
