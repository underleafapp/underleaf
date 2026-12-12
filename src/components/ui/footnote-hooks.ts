import * as React from 'react';

import { PathApi, type Path } from 'platejs';
import { NavigationFeedbackPlugin, useEditorRef, useEditorSelector, usePluginOption, type useNavigationHighlight } from 'platejs/react';

/**
 * `useNavigationHighlight` without a per-change editor selector: it reads the
 * stored target (which changes only when a jump starts or ends) and matches the
 * path while rendering. Plate's own hook runs on every keystroke for every
 * footnote in the document.
 */
export function useNavigationTarget(target: Path | undefined): ReturnType<typeof useNavigationHighlight> {
  const editor = useEditorRef();
  const stored = (usePluginOption(NavigationFeedbackPlugin, 'state') as { activeTarget?: unknown } | undefined)?.activeTarget;
  if (!stored || !target) return null;
  const active = editor.api.navigation.activeTarget();
  return active && PathApi.equals(active.path, target) ? active : null;
}

/**
 * Reports whether the caret sits collapsed inside a void inline at `path`.
 * Mount it only while the element is selected, so the selector runs for one
 * element instead of every one in the document.
 */
export function CaretInside({ path, onChange }: { path: Path | undefined; onChange: (inside: boolean) => void }): null {
  const inside = useEditorSelector((editor) => {
    const selection = editor.selection;
    if (!path || !selection) return false;
    const leaf = path.concat([0]);
    return PathApi.equals(selection.anchor.path, leaf) && PathApi.equals(selection.focus.path, leaf) && selection.anchor.offset === selection.focus.offset;
  }, [path]);
  React.useEffect(() => {
    onChange(inside);
    return () => onChange(false);
  }, [inside, onChange]);
  return null;
}
