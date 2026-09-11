import type { DocumentBlockChange } from "@/editor/document/diff"

export interface DiffNavigationState {
  activeIndex: number
}

export type DiffNavigationAction =
  | { type: "next"; count: number }
  | { type: "previous"; count: number }
  | { type: "reset"; count: number }

function normalizeIndex(index: number, count: number): number {
  if (count <= 0) return 0
  return ((index % count) + count) % count
}

/** Pure reducer for keyboard/button navigation through diff hunks. */
export function reduceDiffNavigation(
  state: DiffNavigationState,
  action: DiffNavigationAction,
): DiffNavigationState {
  if (action.count <= 0) return { activeIndex: 0 }

  switch (action.type) {
    case "next":
      return { activeIndex: normalizeIndex(state.activeIndex + 1, action.count) }
    case "previous":
      return { activeIndex: normalizeIndex(state.activeIndex - 1, action.count) }
    case "reset":
      return { activeIndex: normalizeIndex(state.activeIndex, action.count) }
  }
}

export function getDiffNavigationTarget(
  changes: readonly DocumentBlockChange[],
  state: DiffNavigationState,
): DocumentBlockChange | undefined {
  return changes[normalizeIndex(state.activeIndex, changes.length)]
}
