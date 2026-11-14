import { create } from 'zustand';

interface SessionState {
  /** The API refused our token and it could not be renewed. */
  expired: boolean;
  expire: () => void;
  clear: () => void;
}

export const useSessionState = create<SessionState>((set) => ({
  expired: false,
  expire: () => set({ expired: true }),
  clear: () => set({ expired: false }),
}));
