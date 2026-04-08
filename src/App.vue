<script setup lang="ts">
import AppToast from './ui/components/AppToast.vue';
import ConfirmSheet from './ui/components/ConfirmSheet.vue';
</script>

<template>
  <router-view />
  <AppToast />
  <ConfirmSheet />
</template>
