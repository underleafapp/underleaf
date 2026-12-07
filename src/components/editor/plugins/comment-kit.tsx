'use client';

import type { DecoratedRange, TElement } from 'platejs';
import { createPlatePlugin, PlateLeaf, type PlateLeafProps } from 'platejs/react';
import { useCommentsStore } from '@/features/comments/comments-store';

/**
 * Blocks with an open comment are tinted: a decoration over their text, never content.
 * The comments tab calls `editor.api.redecorate()` when the comments change.
 */
const CommentPlugin = createPlatePlugin({
  key: 'comment',
  decorate: ({ editor, entry: [node, path] }) => {
    const element = node as TElement;
    if (!Array.isArray(element.children) || element.children.length === 0 || !element.children.every((child) => typeof (child as { text?: unknown }).text === 'string')) return undefined;
    const { comments } = useCommentsStore.getState();
    if (comments.length === 0) return undefined;
    const open = new Set(comments.filter((c) => !c.done).map((c) => c.blockId));
    if (open.size === 0) return undefined;
    // The block, or the nearest element above it with an id, carries the comment.
    let commented = false;
    for (let depth = path.length; depth > 0 && !commented; depth -= 1) {
      const id = (editor.api.node(path.slice(0, depth))?.[0] as { id?: unknown } | undefined)?.id;
      if (typeof id === 'string') {
        commented = open.has(id);
        break;
      }
    }
    if (!commented) return undefined;
    const last = element.children.length - 1;
    const end = (element.children[last] as { text: string }).text.length;
    return [{ anchor: { path: [...path, 0], offset: 0 }, focus: { path: [...path, last], offset: end }, ulComment: true } as DecoratedRange];
  },
});

function CommentLeaf(props: PlateLeafProps) {
  return <PlateLeaf {...props} className="rounded-[2px] bg-brand/10" />;
}

export const CommentKit = [CommentPlugin, createPlatePlugin({ key: 'ulComment', node: { isLeaf: true, component: CommentLeaf } })];
