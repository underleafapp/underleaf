import { LOCAL_AGENT_SELECTION_MAX } from '@underleaf/contracts/agent/local-agent';
import { BlockSelectionPlugin } from '@platejs/selection/react';
import { NodeApi, type Descendant } from 'platejs';
import type { PlateEditor } from 'platejs/react';

/** The text and block IDs for an agent working on the current highlight. */
export interface EditorSelection {
  text: string;
  blockIds: string[];
  truncated: boolean;
}

export function readEditorSelection(editor: PlateEditor): EditorSelection | null {
  const blocks = editor.getApi(BlockSelectionPlugin).blockSelection?.getNodes({ sort: true }) ?? [];
  if (blocks.length > 0) {
    return selectionOf(blocks.map(([node]) => node));
  }
  if (!editor.selection || editor.api.isCollapsed()) return null;
  const fragment = editor.api.fragment(editor.selection);
  if (!fragment) return null;
  const selection = selectionOf(fragment);
  return selection.text.trim() ? selection : null;
}

function selectionOf(nodes: Descendant[]): EditorSelection {
  const text = nodes.map((node) => NodeApi.string(node)).join('\n');
  const blockIds = nodes.flatMap((node) => {
    const id = (node as { id?: unknown }).id;
    return typeof id === 'string' && id.length > 0 && id.length <= 128 ? [id] : [];
  });
  const truncated = text.length > LOCAL_AGENT_SELECTION_MAX || blockIds.length > 50;
  return {
    text: text.length > LOCAL_AGENT_SELECTION_MAX
      ? text.slice(0, LOCAL_AGENT_SELECTION_MAX).replace(/[\uD800-\uDBFF]$/, '')
      : text,
    blockIds: blockIds.slice(0, 50),
    truncated,
  };
}
