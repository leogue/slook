import { Cancelled, describeError } from './errors';
import { createStore } from './store';

export type ToastState = { text: string; action?: { label: string; onClick: () => void } };

export const toasts = createStore<ToastState | null>(null);
let timer: ReturnType<typeof setTimeout> | undefined;

export function toast(text: string, action?: ToastState['action']) {
  clearTimeout(timer);
  toasts.set({ text, action });
  timer = setTimeout(() => toasts.set(null), 5000);
}

export function toastError(error: unknown) {
  if (!(error instanceof Cancelled)) toast(describeError(error));
}
