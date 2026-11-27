'use client';

import { createPlatePlugin } from 'platejs/react';
import { PageBreakElement } from '@/components/ui/page-break-node';
import {
  caretTargetAroundPageBreak,
  isPageBreak,
  removePageBreakBesideCaret,
} from '@/components/editor/page-break-transforms';

/**
 * A page break is stored as a node between blocks but behaves like the edge
 * of the page: the caret steps over it, Backspace at the top of the next
 * page removes it, and it has no handle to select or drag.
 */
export const PageBreakPlugin = createPlatePlugin({
  key: 'pagebreak',
  node: {
    isElement: true,
    isVoid: true,
  },
})
  .overrideEditor(({ editor, tf: { apply, deleteBackward, deleteForward } }) => ({
    transforms: {
      apply(operation) {
        const before = editor.selection?.anchor.path[0];
        apply(operation);
        if (operation.type !== 'set_selection') return;
        const selection = editor.selection;
        if (!selection || !editor.api.isCollapsed()) return;
        const index = selection.anchor.path[0];
        if (index === undefined || !isPageBreak(editor.children[index])) return;
        const target = caretTargetAroundPageBreak(editor, index, before === undefined || before <= index);
        if (target) editor.tf.select(target);
      },
      deleteBackward(unit) {
        if (removePageBreakBesideCaret(editor, 'backward')) return;
        deleteBackward(unit);
      },
      deleteForward(unit) {
        if (removePageBreakBesideCaret(editor, 'forward')) return;
        deleteForward(unit);
      },
    },
  }))
  .withComponent(PageBreakElement);

export const PageBreakKit = [PageBreakPlugin];
