<script setup lang="ts">
import { ref, watch } from 'vue';

const props = withDefaults(defineProps<{
  title?: string;
  collapsible?: boolean;
  collapsed?: boolean;
}>(), {
  collapsible: false,
  collapsed: false,
});

const isCollapsed = ref(props.collapsed);
const bodyRef = ref<HTMLElement | null>(null);
const animating = ref(false);
// Once the user has toggled this section, ignore reactive prop changes
// from the parent. Otherwise the watch overrides the user's choice and
// causes inline-style desync (the original "sometimes won't collapse" bug).
const userToggled = ref(false);

watch(() => props.collapsed, (val) => {
  if (userToggled.value) return;
  isCollapsed.value = val;
});

function clearInlineStyles(el: HTMLElement) {
  el.style.maxHeight = '';
  el.style.overflow = '';
  el.style.transition = '';
}

function toggle() {
  if (!props.collapsible || animating.value) return;
  const el = bodyRef.value;
  if (!el) { isCollapsed.value = !isCollapsed.value; userToggled.value = true; return; }

  userToggled.value = true;
  animating.value = true;

  // Safety net: if transitionend never fires (e.g. element gets
  // hidden by parent re-render mid-animation), this guarantees we
  // don't get stuck with animating=true blocking all future clicks.
  const safety = setTimeout(() => {
    clearInlineStyles(el);
    if (isCollapsed.value) el.style.display = 'none';
    animating.value = false;
  }, 400);

  function finish(collapsed: boolean) {
    clearTimeout(safety);
    clearInlineStyles(el!);
    if (collapsed) el!.style.display = 'none';
    isCollapsed.value = collapsed;
    animating.value = false;
  }

  if (isCollapsed.value) {
    // Expand: measure full height, animate from 0
    el.style.display = '';
    el.style.overflow = 'hidden';
    const height = el.scrollHeight;
    el.style.maxHeight = '0px';
    void el.offsetHeight; // force reflow
    el.style.transition = 'max-height 0.25s ease';
    el.style.maxHeight = height + 'px';
    isCollapsed.value = false;
    el.addEventListener('transitionend', () => finish(false), { once: true });
  } else {
    // Collapse: animate from current height to 0
    const height = el.scrollHeight;
    el.style.overflow = 'hidden';
    el.style.maxHeight = height + 'px';
    void el.offsetHeight;
    el.style.transition = 'max-height 0.25s ease';
    el.style.maxHeight = '0px';
    el.addEventListener('transitionend', () => finish(true), { once: true });
  }
}
</script>

<template>
  <div class="section-card" :class="{ 'section-card--collapsed': collapsible && isCollapsed && !animating }">
    <h3
      v-if="title"
      class="section-title"
      :class="{ 'section-title--collapsible': collapsible }"
      :role="collapsible ? 'button' : undefined"
      :tabindex="collapsible ? 0 : undefined"
      :aria-expanded="collapsible ? !isCollapsed : undefined"
      @click="toggle"
      @keydown.enter.prevent="toggle"
      @keydown.space.prevent="toggle"
    >
      <span>{{ title }}</span>
      <span v-if="collapsible" class="collapse-chevron" :class="{ 'collapse-chevron--open': !isCollapsed }" aria-hidden="true">
        &#9660;
      </span>
    </h3>
    <div
      ref="bodyRef"
      class="section-body"
      :style="collapsible && isCollapsed && !animating ? { display: 'none' } : undefined"
    >
      <slot />
    </div>
  </div>
</template>

<style scoped>
.section-card {
  background: var(--color-card-bg);
  border-radius: 12px;
  padding: 12px;
  margin-bottom: 10px;
  box-shadow: var(--shadow-card);
}
.section-card--collapsed {
  padding-bottom: 12px;
}
.section-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--color-text);
  margin: 0 0 8px 0;
  text-transform: uppercase;
  letter-spacing: 0.5px;
}
.section-title--collapsible {
  display: flex;
  justify-content: space-between;
  align-items: center;
  cursor: pointer;
  user-select: none;
  -webkit-tap-highlight-color: transparent;
  margin-bottom: 0;
}
.section-card:not(.section-card--collapsed) .section-title--collapsible {
  margin-bottom: 8px;
}
.section-body > :last-child {
  margin-bottom: 0 !important;
}
.collapse-chevron {
  font-size: 10px;
  color: var(--color-text-secondary);
  transition: transform 0.25s ease;
  transform: rotate(-90deg);
}
.collapse-chevron--open {
  transform: rotate(0deg);
}
</style>
