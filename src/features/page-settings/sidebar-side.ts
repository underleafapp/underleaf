import { useSyncExternalStore } from 'react';

/** Which edge of the window the side panel docks to; the outline takes the other one. */
export type SidebarSide = 'left' | 'right';

const KEY = 'underleaf-sidebar-side';
const listeners = new Set<() => void>();

export function readSidebarSide(): SidebarSide {
  try {
    return localStorage.getItem(KEY) === 'left' ? 'left' : 'right';
  } catch {
    return 'right';
  }
}

export function setSidebarSide(side: SidebarSide): void {
  try {
    localStorage.setItem(KEY, side);
  } catch {
    // Private storage: the choice lasts for this page only.
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  // Settings is a window of its own: its choice reaches open documents through storage events.
  const onStorage = (event: StorageEvent) => { if (event.key === KEY) listener(); };
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
}

export function useSidebarSide(): SidebarSide {
  return useSyncExternalStore(subscribe, readSidebarSide, () => 'right');
}

/**
 * The sidebar's motion: the edge travels the whole way in, as a native split
 * view's sidebar does, with no fade, and whatever sits beside it moves with it.
 */
export const SIDEBAR_EASE = 'transition-[left,right,margin,transform] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] motion-reduce:transition-none';
