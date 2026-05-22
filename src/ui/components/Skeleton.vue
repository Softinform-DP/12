<script setup lang="ts">
/**
 * Skeleton loading placeholder.
 *
 * Specs (verified May 2026 — Adrian Roselli + AllyWay accessibility guides):
 *   - role="status" + aria-busy="true" on container so screen readers announce loading
 *   - aria-hidden="true" on individual shimmer bars (decorative)
 *   - shimmer animation ≤ 1.5s loop (M3 / iOS soft pulse)
 *   - prefers-reduced-motion: animation off, plain gray fill
 *   - elements are NOT focusable / NOT in tab order
 *
 * Usage:
 *   <Skeleton v-if="store.loading" :rows="3" />
 *   <RealContent v-else ... />
 */

defineProps<{
  /** Number of skeleton "cards" to render. Default 3. */
  rows?: number;
  /** Optional label for screen readers ("Завантаження операцій…"). */
  label?: string;
}>();
</script>

<template>
  <div class="skel-container" role="status" :aria-busy="true" :aria-label="label || 'Завантаження'">
    <div
      v-for="i in (rows ?? 3)"
      :key="i"
      class="skel-card"
      aria-hidden="true"
    >
      <div class="skel skel-title" />
      <div class="skel skel-line" />
      <div class="skel skel-line skel-line--short" />
    </div>
    <!-- Visually hidden text for screen readers when no items yet exist. -->
    <span class="sr-only">{{ label || 'Завантаження' }}</span>
  </div>
</template>

<style scoped>
.skel-container {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 8px 0;
}
.skel-card {
  background: var(--color-card-bg);
  border-radius: 10px;
  padding: 14px;
  border: 1px solid var(--color-border);
}
.skel {
  background: linear-gradient(
    90deg,
    var(--color-secondary-bg) 25%,
    color-mix(in oklch, var(--color-secondary-bg) 60%, var(--color-text-secondary) 8%) 50%,
    var(--color-secondary-bg) 75%
  );
  background-size: 200% 100%;
  animation: skel-shimmer 1.5s ease-in-out infinite;
  border-radius: 4px;
}
.skel-title { height: 18px; width: 55%; margin-bottom: 10px; }
.skel-line  { height: 12px; margin-bottom: 6px; }
.skel-line--short { width: 38%; }
@keyframes skel-shimmer {
  0%   { background-position: 200% 0; }
  100% { background-position: -200% 0; }
}
.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}
@media (prefers-reduced-motion: reduce) {
  .skel {
    animation: none;
    background: var(--color-secondary-bg);
  }
}
/* Fallback if color-mix unsupported */
@supports not (background: color-mix(in oklch, white 50%, transparent)) {
  .skel {
    background: linear-gradient(
      90deg,
      var(--color-secondary-bg) 25%,
      rgba(128, 128, 128, 0.08) 50%,
      var(--color-secondary-bg) 75%
    );
    background-size: 200% 100%;
  }
}
</style>
