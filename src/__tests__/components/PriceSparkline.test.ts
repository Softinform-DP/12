import { describe, it, expect } from 'vitest';
import { mount } from '@vue/test-utils';
import PriceSparkline from '../../ui/components/PriceSparkline.vue';

const p = (price: number, date = '2026-04-01') => ({ price, date });

describe('PriceSparkline', () => {
  it('renders nothing when fewer than 2 points', () => {
    const w = mount(PriceSparkline, { props: { prices: [] } });
    expect(w.find('svg').exists()).toBe(false);
    const w1 = mount(PriceSparkline, { props: { prices: [p(100)] } });
    expect(w1.find('svg').exists()).toBe(false);
  });

  it('renders an svg with 2+ points', () => {
    const w = mount(PriceSparkline, { props: { prices: [p(100), p(200)] } });
    const svg = w.find('svg');
    expect(svg.exists()).toBe(true);
    const polyline = svg.find('polyline');
    expect(polyline.exists()).toBe(true);
    const pts = polyline.attributes('points')!.split(' ');
    expect(pts.length).toBe(2);
  });

  it('uses uptrend color (green) when last > first', () => {
    const w = mount(PriceSparkline, { props: { prices: [p(100), p(150)] } });
    expect(w.find('polyline').attributes('stroke')).toBe('#2e7d32');
  });

  it('uses downtrend color (red) when last < first', () => {
    const w = mount(PriceSparkline, { props: { prices: [p(200), p(100)] } });
    expect(w.find('polyline').attributes('stroke')).toBe('#d32f2f');
  });

  it('uses flat color when last == first', () => {
    const w = mount(PriceSparkline, { props: { prices: [p(100), p(100)] } });
    expect(w.find('polyline').attributes('stroke')).toBe('var(--color-primary)');
  });

  it('handles all-equal prices without divide-by-zero', () => {
    const w = mount(PriceSparkline, { props: { prices: [p(100), p(100), p(100)] } });
    const pts = w.find('polyline').attributes('points')!.split(' ');
    // All points should have valid finite y coordinates
    for (const pt of pts) {
      const [x, y] = pt.split(',').map(Number);
      expect(Number.isFinite(x)).toBe(true);
      expect(Number.isFinite(y)).toBe(true);
    }
  });

  it('respects custom width and height', () => {
    const w = mount(PriceSparkline, { props: { prices: [p(100), p(200)], width: 120, height: 40 } });
    const svg = w.find('svg');
    expect(svg.attributes('width')).toBe('120');
    expect(svg.attributes('height')).toBe('40');
  });
});
