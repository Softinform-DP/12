<script setup lang="ts">
defineProps<{
  label: string;
  value: string | number;
  highlight?: boolean;
}>();
</script>

<template>
  <div
    class="result-row"
    :class="{ 'result-row--highlight': highlight }"
    role="row"
    :aria-label="`${label}: ${value}`"
  >
    <span class="result-label">{{ label }}</span>
    <span class="result-value">{{ value }}</span>
  </div>
</template>

<style scoped>
.result-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  min-height: 44px;
  padding: 8px 0;
  border-bottom: 1px solid var(--color-divider);
  gap: 12px;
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
  margin: 0 -16px;
  padding: 10px 16px;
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
