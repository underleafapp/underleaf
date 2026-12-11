import { create } from 'zustand';
import { persist } from 'zustand/middleware';

/**
 * What Chipi remembers about the person, on this computer only: the name they
 * gave in the welcome flow (Chipi greets them by it in the Agent panel and the
 * tour). Every window of the app shares it through `localStorage`.
 */
export const useChipiStore = create<{ name: string; setName: (name: string) => void }>()(
  persist((set) => ({ name: '', setName: (name) => set({ name: name.trim().slice(0, 40) }) }), {
    name: 'underleaf-chipi',
  }),
);

/** The person's first name, as Chipi says it, or '' when they gave none. */
export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] ?? '';
}
