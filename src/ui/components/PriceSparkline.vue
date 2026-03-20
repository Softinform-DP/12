<script setup lang="ts">
import { computed } from 'vue';

const props = withDefaults(defineProps<{
  prices: Array<{ price: number; date: string }>;
  width?: number;
  height?: number;
  color?: string;
}>(), {
  width: 80,
  height: 28,
  color: 'var(--color-primary)',
});

const points = computed(() => {
  if (props.prices.length < 2) return '';
  const values = props.prices.map(p => p.price);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = max - min || 1;
  const pad = 1;
  const w = props.width - pad * 2;
  const h = props.height - pad * 2;
  return values
    .map((v, i) => {
      const x = pad + (i / (values.length - 1)) * w;
      const y = pad + h - ((v - min) / range) * h;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
});

const trend = computed(() => {
  if (props.prices.length < 2) return 0;
  const first = props.prices[0].price;
  const last = props.prices[props.prices.length - 1].price;
  return last > first ? 1 : last < first ? -1 : 0;
});

const strokeColor = computed(() => {
  if (trend.value > 0) return '#2e7d32';
  if (trend.value < 0) return '#d32f2f';
  return props.color;
});
</script>

<template>
  <svg
    v-if="prices.length >= 2"
    :width="width"
    :height="height"
    :viewBox="`0 0 ${width} ${height}`"
    class="sparkline"
  >
    <polyline
      :points="points"
      fill="none"
      :stroke="strokeColor"
      stroke-width="1.5"
      stroke-linecap="round"
      stroke-linejoin="round"
    />
  </svg>
</template>

<style scoped>
.sparkline {
  display: block;
  flex-shrink: 0;
}
</style>
