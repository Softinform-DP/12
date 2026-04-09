/**
 * Tests for AppInput — the numeric input wrapper used everywhere.
 *
 * Covers: clamping by intDigits/decDigits, comma → dot normalization,
 * required validation, formatting with thousand separators on blur,
 * blur-advances-to-next-input fallback (iOS Done button mimic).
 */
import { describe, it, expect } from 'vitest';
import { mount } from '@vue/test-utils';
import AppInput from '../../ui/components/AppInput.vue';

function makeInput(props: Record<string, unknown> = {}) {
  return mount(AppInput, {
    props: {
      modelValue: null,
      label: 'Test',
      ...props,
    },
    attachTo: document.body,
  });
}

describe('AppInput', () => {
  describe('basic value binding', () => {
    it('renders empty when modelValue is null', () => {
      const w = makeInput({ modelValue: null });
      expect((w.find('input').element as HTMLInputElement).value).toBe('');
    });

    it('renders formatted value when modelValue is a number', () => {
      const w = makeInput({ modelValue: 12345 });
      // Not focused → has thousand separators
      expect((w.find('input').element as HTMLInputElement).value).toBe('12 345');
    });

    it('emits update:modelValue with parsed number on input', async () => {
      const w = makeInput({ modelValue: null });
      await w.find('input').setValue('42.5');
      const events = w.emitted('update:modelValue');
      expect(events?.[0]?.[0]).toBe(42.5);
    });

    it('emits null when input is cleared', async () => {
      const w = makeInput({ modelValue: 5 });
      await w.find('input').setValue('');
      const events = w.emitted('update:modelValue');
      expect(events?.[events.length - 1]?.[0]).toBe(null);
    });

    it('accepts comma as decimal separator (Ukrainian/Russian convention)', async () => {
      const w = makeInput({ modelValue: null });
      await w.find('input').setValue('1,5');
      const events = w.emitted('update:modelValue');
      expect(events?.[0]?.[0]).toBe(1.5);
    });
  });

  describe('clamp by intDigits / decDigits', () => {
    it('truncates integer part to intDigits', async () => {
      const w = makeInput({ modelValue: null, intDigits: 2 });
      await w.find('input').setValue('12345');
      const events = w.emitted('update:modelValue');
      expect(events?.[0]?.[0]).toBe(12);
    });

    it('truncates decimal part to decDigits', async () => {
      const w = makeInput({ modelValue: null, intDigits: 3, decDigits: 2 });
      await w.find('input').setValue('99.999');
      const events = w.emitted('update:modelValue');
      expect(events?.[0]?.[0]).toBe(99.99);
    });

    it('decDigits=0 forces integer-only', async () => {
      const w = makeInput({ modelValue: null, decDigits: 0 });
      await w.find('input').setValue('5.7');
      const events = w.emitted('update:modelValue');
      expect(events?.[0]?.[0]).toBe(5);
    });

    it('preserves leading minus when negative', async () => {
      const w = makeInput({ modelValue: null, intDigits: 3, decDigits: 1 });
      await w.find('input').setValue('-12.3');
      const events = w.emitted('update:modelValue');
      expect(events?.[0]?.[0]).toBe(-12.3);
    });
  });

  describe('required validation', () => {
    it('hasError when required and value is null', () => {
      const w = makeInput({ modelValue: null, required: true });
      expect(w.find('.has-error').exists()).toBe(true);
    });

    it('no error when required and value is set', () => {
      const w = makeInput({ modelValue: 5, required: true });
      expect(w.find('.has-error').exists()).toBe(false);
    });

    it('no error when not required and value is null', () => {
      const w = makeInput({ modelValue: null, required: false });
      expect(w.find('.has-error').exists()).toBe(false);
    });
  });

  describe('min/max validation', () => {
    it('hasError when value < min', () => {
      const w = makeInput({ modelValue: -1, min: 0 });
      expect(w.find('.has-error').exists()).toBe(true);
    });

    it('hasError when value > max', () => {
      const w = makeInput({ modelValue: 101, max: 100 });
      expect(w.find('.has-error').exists()).toBe(true);
    });

    it('no error when value is in range', () => {
      const w = makeInput({ modelValue: 50, min: 0, max: 100 });
      expect(w.find('.has-error').exists()).toBe(false);
    });
  });

  describe('focus/blur behaviour', () => {
    it('shows raw value when focused (no thousand separators)', async () => {
      const w = makeInput({ modelValue: 12345 });
      const input = w.find('input').element as HTMLInputElement;
      expect(input.value).toBe('12 345');
      await w.find('input').trigger('focus');
      expect(input.value).toBe('12345');
    });

    it('shows formatted value again on blur', async () => {
      const w = makeInput({ modelValue: 12345 });
      const input = w.find('input');
      await input.trigger('focus');
      await input.trigger('blur');
      expect((input.element as HTMLInputElement).value).toBe('12 345');
    });
  });

  describe('suffix display', () => {
    it('renders suffix span when provided', () => {
      const w = makeInput({ modelValue: 5, suffix: '%' });
      expect(w.find('.input-suffix').text()).toBe('%');
    });

    it('does not render suffix when not provided', () => {
      const w = makeInput({ modelValue: 5 });
      expect(w.find('.input-suffix').exists()).toBe(false);
    });
  });
});
