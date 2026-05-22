import { ref } from 'vue';
import { hapticSuccess, hapticError } from '../../services/Haptics';

export type ToastType = 'success' | 'error' | 'info';

export interface ToastAction {
  label: string;
  callback: () => void;
}

interface ToastItem {
  id: number;
  message: string;
  type: ToastType;
  action?: ToastAction;
}

const toasts = ref<ToastItem[]>([]);
let nextId = 0;

export function useToast() {
  function show(message: string, type: ToastType = 'success', duration = 2500) {
    const id = nextId++;
    toasts.value.push({ id, message, type });
    // Task #10/3 — auto-haptic for success/error (Apple HIG: notification feedback).
    // 'info' toasts (e.g. neutral hints) deliberately don't fire — would feel like spam.
    if (type === 'success') hapticSuccess();
    else if (type === 'error') hapticError();
    setTimeout(() => {
      toasts.value = toasts.value.filter(t => t.id !== id);
    }, duration);
  }

  function showWithUndo(message: string, onUndo: () => void, duration = 4000) {
    const id = nextId++;
    toasts.value.push({
      id,
      message,
      type: 'info',
      action: {
        label: 'Undo',
        callback: () => {
          onUndo();
          toasts.value = toasts.value.filter(t => t.id !== id);
        },
      },
    });
    setTimeout(() => {
      toasts.value = toasts.value.filter(t => t.id !== id);
    }, duration);
  }

  function dismiss(id: number) {
    toasts.value = toasts.value.filter(t => t.id !== id);
  }

  return { toasts, show, showWithUndo, dismiss };
}
