import { create } from 'zustand';
import { persist } from 'zustand/middleware';

/** Whether the first-run welcome has been completed (or skipped). */
export const useWelcomeStore = create<{ done: boolean; finish: () => void }>()(
  persist((set) => ({ done: false, finish: () => set({ done: true }) }), {
    name: 'underleaf-welcome',
    partialize: ({ done }) => ({ done }),
  }),
);
