<script setup lang="ts">
import AppToast from './ui/components/AppToast.vue';
import ConfirmSheet from './ui/components/ConfirmSheet.vue';
import KeyboardToolbar from './ui/components/KeyboardToolbar.vue';
</script>

<template>
  <router-view />
  <AppToast />
  <ConfirmSheet />
  <KeyboardToolbar />
</template>
