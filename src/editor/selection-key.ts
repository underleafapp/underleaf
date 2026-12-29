type SelectionPoint = { path: readonly number[]; offset: number };
type SelectionRange = { anchor: SelectionPoint; focus: SelectionPoint };

/** Compact, allocation-light string key for a selection range (avoids JSON.stringify). */
export function selectionKey(selection: SelectionRange | null | undefined): string {
  if (!selection) return '';
  return `${selection.anchor.path.join(',')}:${selection.anchor.offset}-${selection.focus.path.join(',')}:${selection.focus.offset}`;
}
