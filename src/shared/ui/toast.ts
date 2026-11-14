import { create } from 'zustand';

export type ToastTone = 'info' | 'success' | 'error';

export interface Toast {
  id: number;
  /** Same key = same toast: a repeated error shows once, not once per failed request. */
  key: string;
  tone: ToastTone;
  message: string;
}

interface ToastState {
  toasts: Toast[];
  show: (message: string, options?: { tone?: ToastTone; key?: string; ms?: number }) => void;
  dismiss: (id: number) => void;
}

let nextId = 1;
const DEFAULT_MS = 4000;

export const useToasts = create<ToastState>((set, get) => ({
  toasts: [],
  show: (message, { tone = 'info', key = message, ms = DEFAULT_MS } = {}) => {
    if (get().toasts.some((toast) => toast.key === key)) return;
    const id = nextId++;
    set((state) => ({ toasts: [...state.toasts, { id, key, tone, message }] }));
    if (ms > 0) setTimeout(() => get().dismiss(id), ms);
  },
  dismiss: (id) => set((state) => ({ toasts: state.toasts.filter((toast) => toast.id !== id) })),
}));

export const toast = {
  info: (message: string, key?: string) => useToasts.getState().show(message, { tone: 'info', ...(key ? { key } : {}) }),
  success: (message: string, key?: string) => useToasts.getState().show(message, { tone: 'success', ...(key ? { key } : {}) }),
  error: (message: string, key?: string) => useToasts.getState().show(message, { tone: 'error', ...(key ? { key } : {}) }),
};
