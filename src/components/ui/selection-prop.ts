import { ElementApi, RangeApi, getContainerTypes, type TElement } from 'platejs';
import { useEditorSelector, type PlateEditor } from 'platejs/react';

type PropOptions = Omit<Parameters<PlateEditor['api']['prop']>[0], 'nodes'>;

/**
 * Plate's `useSelectionFragmentProp`, without copying the selection on every
 * keystroke. For a caret the fragment is the block it is in (containers such
 * as tables and columns unwrapped), so that block is read in place; an
 * expanded selection still goes through the fragment.
 */
export function useSelectionProp(options: PropOptions): string | undefined {
  return useEditorSelector((editor) => {
    const selection = editor.selection;
    if (selection && RangeApi.isCollapsed(selection)) {
      const path = selection.anchor.path;
      const containers = getContainerTypes(editor);
      let node: unknown = editor.children[path[0]];
      for (let depth = 1; ElementApi.isElement(node) && containers.includes(node.type) && depth < path.length; depth += 1) {
        const child: unknown = node.children[path[depth]];
        if (!ElementApi.isElement(child)) break;
        node = child;
      }
      if (ElementApi.isElement(node)) return editor.api.prop({ nodes: [node as TElement], ...options }) as string | undefined;
    }
    const fragment = editor.api.fragment(selection, { unwrap: getContainerTypes(editor) });
    return editor.api.prop({ nodes: fragment as TElement[], ...options }) as string | undefined;
  }, []);
}
