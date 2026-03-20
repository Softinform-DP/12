import { ref, markRaw } from 'vue';

export interface ConfirmOptions {
  title: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
}

const visible = ref(false);
const options = ref<ConfirmOptions>({ title: '' });
let resolveFn: ((val: boolean) => void) | null = null;

export function useConfirmSheet() {
  function confirm(opts: ConfirmOptions): Promise<boolean> {
    options.value = opts;
    visible.value = true;
    return new Promise<boolean>((resolve) => {
      resolveFn = resolve;
    });
  }

  function handleConfirm() {
    visible.value = false;
    resolveFn?.(true);
    resolveFn = null;
  }

  function handleCancel() {
    visible.value = false;
    resolveFn?.(false);
    resolveFn = null;
  }

  return { visible, options, confirm, handleConfirm, handleCancel };
}
