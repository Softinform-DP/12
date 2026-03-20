<script setup lang="ts">
import { useToast } from '../composables/useToast';

const { toasts, dismiss } = useToast();
</script>

<template>
  <Teleport to="body">
    <TransitionGroup name="toast" tag="div" class="toast-container" role="status" aria-live="polite" aria-atomic="true">
      <div
        v-for="toast in toasts"
        :key="toast.id"
        class="toast-item"
        :class="['toast-' + toast.type, { 'toast-has-action': toast.action }]"
        @click="!toast.action && dismiss(toast.id)"
      >
        <span class="toast-message">{{ toast.message }}</span>
        <button
          v-if="toast.action"
          class="toast-action-btn"
          @click.stop="toast.action.callback()"
        >{{ toast.action.label }}</button>
      </div>
    </TransitionGroup>
  </Teleport>
</template>

<style scoped>
.toast-container {
  position: fixed;
  bottom: calc(env(safe-area-inset-bottom, 0px) + 72px);
  left: 16px;
  right: 16px;
  z-index: 9999;
  display: flex;
  flex-direction: column;
  gap: 8px;
  pointer-events: none;
}
.toast-item {
  pointer-events: auto;
  padding: 12px 16px;
  border-radius: 12px;
  font-size: 14px;
  font-weight: 500;
  text-align: center;
  cursor: pointer;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.2);
}
.toast-has-action {
  display: flex;
  align-items: center;
  justify-content: space-between;
  text-align: left;
  cursor: default;
}
.toast-message {
  flex: 1;
}
.toast-action-btn {
  background: none;
  border: none;
  color: inherit;
  font-size: 14px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.5px;
  padding: 4px 12px;
  margin-left: 12px;
  border-radius: 6px;
  cursor: pointer;
  white-space: nowrap;
  opacity: 0.95;
}
.toast-action-btn:active {
  opacity: 0.7;
}
.toast-success {
  background: #2E7D32;
  color: #fff;
}
.toast-success .toast-action-btn {
  color: #a5f3a5;
}
.toast-error {
  background: #D32F2F;
  color: #fff;
}
.toast-error .toast-action-btn {
  color: #fca5a5;
}
.toast-info {
  background: #333;
  color: #fff;
}
.toast-info .toast-action-btn {
  color: #60a5fa;
}

.toast-enter-active {
  transition: all 0.3s cubic-bezier(0.34, 1.56, 0.64, 1);
}
.toast-leave-active {
  transition: all 0.2s ease-in;
}
.toast-enter-from {
  opacity: 0;
  transform: translateY(20px) scale(0.95);
}
.toast-leave-to {
  opacity: 0;
  transform: translateY(10px) scale(0.95);
}
</style>
