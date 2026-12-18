import { create } from 'zustand';
import { persist } from 'zustand/middleware';

/**
 * What Chipi remembers about the person, on this computer only: the name they
 * gave in the welcome flow (Chipi greets them by it in the Agent panel and the
 * tour). Every window of the app shares it through `localStorage`.
 */
/** Direction overrides, isolates and invisible characters: in a name they would flip the text around it. */
const HIDDEN_CHARACTERS = /[\u0000-\u001F\u007F-\u009F\u061C\u200B-\u200F\u2028-\u202E\u2060-\u2069\uFEFF]/g;

/** A name as Chipi keeps it: trimmed, at most 40 characters, with nothing that could hide or turn text. */
export function cleanName(name: string): string {
  return name.replace(HIDDEN_CHARACTERS, '').trim().slice(0, 40);
}

export const useChipiStore = create<{ name: string; setName: (name: string) => void }>()(
  persist((set) => ({ name: '', setName: (name) => set({ name: cleanName(name) }) }), {
    name: 'underleaf-chipi',
  }),
);

/** The person's first name, as Chipi says it, or '' when they gave none. */
export function firstName(name: string): string {
  // A name saved before the cleaning (or planted in localStorage) is cleaned as it is read.
  return cleanName(name).split(/\s+/)[0] ?? '';
}
