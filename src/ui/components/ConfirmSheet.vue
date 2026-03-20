<script setup lang="ts">
import { useConfirmSheet } from '../composables/useConfirmSheet';
import BottomSheet from './BottomSheet.vue';
import { useI18n } from 'vue-i18n';

const { visible, options, handleConfirm, handleCancel } = useConfirmSheet();
const { t } = useI18n();
</script>

<template>
  <BottomSheet :open="visible" @close="handleCancel">
    <div class="confirm-body">
      <h3 class="confirm-title">{{ options.title }}</h3>
      <p v-if="options.message" class="confirm-message">{{ options.message }}</p>
      <div class="confirm-buttons">
        <button class="confirm-btn confirm-btn--cancel" @click="handleCancel">
          {{ options.cancelLabel || t('common.cancel') }}
        </button>
        <button
          class="confirm-btn"
          :class="options.destructive ? 'confirm-btn--danger' : 'confirm-btn--primary'"
          @click="handleConfirm"
        >
          {{ options.confirmLabel || t('common.confirm') }}
        </button>
      </div>
    </div>
  </BottomSheet>
</template>

<style scoped>
.confirm-body {
  text-align: center;
  padding: 8px 0 8px;
}
.confirm-title {
  font-size: 18px;
  font-weight: 700;
  margin-bottom: 8px;
  color: var(--color-text);
}
.confirm-message {
  font-size: 15px;
  color: var(--color-text-secondary);
  margin-bottom: 24px;
  line-height: 1.5;
}
.confirm-buttons {
  display: flex;
  gap: 12px;
}
.confirm-btn {
  flex: 1;
  padding: 14px 16px;
  border: none;
  border-radius: 12px;
  font-size: 16px;
  font-weight: 600;
  cursor: pointer;
  transition: opacity 0.15s;
}
.confirm-btn:active {
  opacity: 0.7;
}
.confirm-btn--cancel {
  background: var(--color-secondary-bg);
  color: var(--color-text);
}
.confirm-btn--primary {
  background: var(--color-primary);
  color: #fff;
}
.confirm-btn--danger {
  background: var(--color-error);
  color: #fff;
}
</style>
