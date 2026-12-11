'use client';

import type { Descendant } from 'platejs';

import { renderToggleAboveNodes, TogglePlugin } from '@platejs/toggle/react';

import { ToggleElement } from '@/components/ui/toggle-node';

const toggleCache = new WeakMap<object, boolean>();

function containsToggle(nodes: readonly Descendant[]): boolean {
  return nodes.some(
    (node) => 'type' in node && (node.type === 'toggle' || ('children' in node && containsToggle(node.children as Descendant[])))
  );
}

/** Whether the document has a toggle, worked out once per change (the value is replaced on every edit). */
function documentHasToggle(children: readonly Descendant[]): boolean {
  let known = toggleCache.get(children);
  if (known === undefined) {
    known = containsToggle(children);
    toggleCache.set(children, known);
  }
  return known;
}

/**
 * Toggles are retired: nothing creates one and they do not print, but old files still open with them.
 * Plate wraps every element in a hook that follows the whole document's toggle index (one jotai atom
 * per element, rebuilt on every keystroke, about 15 ms at 50 pages), so only wrap when the document
 * actually holds a toggle.
 */
export const ToggleKit = [
  TogglePlugin.configure({
    node: { component: ToggleElement },
    render: {
      aboveNodes: (props) => (documentHasToggle(props.editor.children) ? renderToggleAboveNodes(props as never) : undefined),
    },
  }),
];
