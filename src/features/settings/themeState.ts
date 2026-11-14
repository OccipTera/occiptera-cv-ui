import { create } from 'zustand';

/** The theme on screen right now ("system" already resolved), for things that draw differently in each (the logo, the sun/moon icon). */
export const useThemeState = create<{ effective: 'light' | 'dark' }>(() => ({ effective: 'light' }));
