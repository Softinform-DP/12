/**
 * Tests for SectionCard — the collapsible card primitive used across
 * CalculatorView, ElevatorFormView, etc.
 *
 * The component had a "sometimes won't collapse — by mood" bug whose
 * root cause was a stuck `animating` flag combined with a watch that
 * overrode local state. Both were fixed; these tests lock the contract
 * down so they can't regress silently.
 */
import { describe, it, expect } from 'vitest';
import { mount } from '@vue/test-utils';
import { nextTick } from 'vue';
import SectionCard from '../../ui/components/SectionCard.vue';

function makeCard(props: Record<string, unknown> = {}) {
  return mount(SectionCard, {
    props: {
      title: 'Test',
      collapsible: true,
      collapsed: false,
      ...props,
    },
    slots: {
      default: '<div class="body-content">hello</div>',
    },
    attachTo: document.body, // need real DOM for transitionend
  });
}

describe('SectionCard', () => {
  describe('non-collapsible mode', () => {
    it('renders body and ignores title clicks', async () => {
      const w = mount(SectionCard, {
        props: { title: 'X', collapsible: false },
        slots: { default: '<div class="b">x</div>' },
      });
      expect(w.find('.b').exists()).toBe(true);
      await w.find('.section-title').trigger('click');
      // Body still present, no error thrown
      expect(w.find('.b').exists()).toBe(true);
    });
  });

  describe('collapsible mode', () => {
    it('starts expanded when collapsed=false', () => {
      const w = makeCard({ collapsed: false });
      expect(w.find('.body-content').exists()).toBe(true);
      expect(w.find('.section-card--collapsed').exists()).toBe(false);
    });

    it('starts collapsed when collapsed=true', () => {
      const w = makeCard({ collapsed: true });
      expect(w.find('.section-card--collapsed').exists()).toBe(true);
    });

    it('toggles open → closed via title click', async () => {
      const w = makeCard({ collapsed: false });
      // Initially open
      expect(w.find('.section-card--collapsed').exists()).toBe(false);
      await w.find('.section-title').trigger('click');
      // After click, animation kicks in. The internal isCollapsed
      // becomes true only at animation end OR via the safety timeout.
      // We wait for the safety timeout (400ms) to ensure final state.
      await new Promise(r => setTimeout(r, 450));
      await nextTick();
      expect(w.find('.section-card--collapsed').exists()).toBe(true);
    });

    it('toggles closed → open via title click', async () => {
      const w = makeCard({ collapsed: true });
      expect(w.find('.section-card--collapsed').exists()).toBe(true);
      await w.find('.section-title').trigger('click');
      await new Promise(r => setTimeout(r, 450));
      await nextTick();
      expect(w.find('.section-card--collapsed').exists()).toBe(false);
    });

    it('Bug 2 regression: rapid back-and-forth toggling never gets stuck', async () => {
      // Simulating the user that triggered the original bug — fast taps,
      // mid-animation. With the safety timeout the section must always
      // recover within ~400ms regardless of how messy the events were.
      const w = makeCard({ collapsed: false });
      for (let i = 0; i < 5; i++) {
        await w.find('.section-title').trigger('click');
        await nextTick();
      }
      // After the dust settles, we should NOT be stuck in the
      // "animating forever" trap that locked further clicks.
      await new Promise(r => setTimeout(r, 500));
      // One more click must still toggle
      const before = w.find('.section-card--collapsed').exists();
      await w.find('.section-title').trigger('click');
      await new Promise(r => setTimeout(r, 500));
      const after = w.find('.section-card--collapsed').exists();
      expect(after).not.toBe(before);
    });

    it('userToggled: parent prop change is ignored once user clicked', async () => {
      // Original bug: parent's reactive :collapsed could overwrite user
      // intent. Now after first toggle the prop is ignored.
      const w = makeCard({ collapsed: false });
      // User collapses
      await w.find('.section-title').trigger('click');
      await new Promise(r => setTimeout(r, 500));
      expect(w.find('.section-card--collapsed').exists()).toBe(true);
      // Parent re-renders trying to expand again — should NOT override
      await w.setProps({ collapsed: false });
      await nextTick();
      expect(w.find('.section-card--collapsed').exists()).toBe(true);
    });

    it('keyboard: space/enter on title toggles', async () => {
      const w = makeCard({ collapsed: false });
      await w.find('.section-title').trigger('keydown.enter');
      await new Promise(r => setTimeout(r, 500));
      expect(w.find('.section-card--collapsed').exists()).toBe(true);
      await w.find('.section-title').trigger('keydown.space');
      await new Promise(r => setTimeout(r, 500));
      expect(w.find('.section-card--collapsed').exists()).toBe(false);
    });
  });

  describe('aria attributes', () => {
    it('exposes aria-expanded matching state', async () => {
      const w = makeCard({ collapsed: false });
      expect(w.find('.section-title').attributes('aria-expanded')).toBe('true');
      await w.find('.section-title').trigger('click');
      await new Promise(r => setTimeout(r, 500));
      expect(w.find('.section-title').attributes('aria-expanded')).toBe('false');
    });

    it('non-collapsible has no aria-expanded', () => {
      const w = mount(SectionCard, {
        props: { title: 'x', collapsible: false },
        slots: { default: '<div/>' },
      });
      expect(w.find('.section-title').attributes('aria-expanded')).toBeUndefined();
    });
  });
});
