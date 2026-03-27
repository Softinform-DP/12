<script setup lang="ts">
defineProps<{
  label: string;
  value: string | number;
  highlight?: boolean;
  clickable?: boolean;
}>();
</script>

<template>
  <div
    class="result-row"
    :class="{ 'result-row--highlight': highlight, 'result-row--clickable': clickable }"
    role="row"
    :aria-label="`${label}: ${value}`"
  >
    <span class="result-label">{{ label }}</span>
    <span class="result-value">{{ value }}</span>
    <svg v-if="clickable" class="result-magnifier" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
    </svg>
  </div>
</template>

<style scoped>
.result-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  min-height: 32px;
  padding: 4px 0;
  border-bottom: 1px solid var(--color-divider);
  gap: 8px;
}
.result-row:last-child {
  border-bottom: none;
}
.result-label {
  font-size: 14px;
  color: var(--color-text-secondary);
  flex: 1;
  min-width: 0;
}
.result-value {
  font-size: 16px;
  font-weight: 500;
  color: var(--color-text);
  font-variant-numeric: tabular-nums;
  text-align: right;
  white-space: nowrap;
  flex-shrink: 0;
}
.result-row--highlight {
  background: var(--color-highlight-bg);
  margin: 0 -12px;
  padding: 6px 12px;
  border-radius: 8px;
}
.result-row--highlight .result-label {
  font-weight: 600;
  color: var(--color-text);
}
.result-row--highlight .result-value {
  font-size: 18px;
  color: var(--color-primary);
  font-weight: 700;
}
.result-row--clickable {
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}
.result-row--clickable:active {
  opacity: 0.7;
}
.result-magnifier {
  flex-shrink: 0;
  color: var(--color-text-secondary);
  opacity: 0.5;
  margin-left: 4px;
}
@keyframes fadeSlideIn {
  from { opacity: 0; transform: translateY(4px); }
  to { opacity: 1; transform: translateY(0); }
}
.result-row {
  animation: fadeSlideIn 0.2s ease-out both;
}
.result-row:nth-child(1) { animation-delay: 0s; }
.result-row:nth-child(2) { animation-delay: 0.03s; }
.result-row:nth-child(3) { animation-delay: 0.06s; }
.result-row:nth-child(4) { animation-delay: 0.09s; }
.result-row:nth-child(5) { animation-delay: 0.12s; }
.result-row:nth-child(6) { animation-delay: 0.15s; }
.result-row:nth-child(7) { animation-delay: 0.18s; }
.result-row:nth-child(8) { animation-delay: 0.21s; }
</style>
