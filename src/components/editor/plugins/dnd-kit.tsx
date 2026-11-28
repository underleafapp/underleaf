'use client';

import * as React from 'react';
import { DndContext, DndProvider } from 'react-dnd';
import { HTML5Backend, NativeTypes } from 'react-dnd-html5-backend';
import { createDragDropManager, type DragDropManager } from 'dnd-core';

import { DRAG_ITEM_BLOCK, DndPlugin, getDropPath, onDropNode, onHoverNode, type DragItemNode } from '@platejs/dnd';
import { BlockSelectionPlugin } from '@platejs/selection/react';
import type { DropTargetMonitor } from 'react-dnd';
import { PlaceholderPlugin, withHistoryMark } from '@platejs/media/react';

import { KEYS, PathApi } from 'platejs';
import type { Path, TElement } from 'platejs';
import type { PlateEditor } from 'platejs/react';
import { BlockDraggable } from '@/components/ui/block-draggable';

const DND_MANAGER_KEY = Symbol.for('__UNDERLEAF_DND_MANAGER__');

function isDragDropManager(value: unknown): value is DragDropManager {
  return value !== null && typeof value === 'object'
    && 'getBackend' in value && typeof value.getBackend === 'function'
    && 'getMonitor' in value && typeof value.getMonitor === 'function';
}

export function getGlobalDragDropManager(): DragDropManager | null {
  if (typeof window === 'undefined') return null;
  const existing: unknown = Reflect.get(window, DND_MANAGER_KEY);
  if (!isDragDropManager(existing)) {
    if (Reflect.get(window, '__isReactDndBackendSetUp') === true) {
      Reflect.deleteProperty(window, '__isReactDndBackendSetUp');
    }
    const manager = createDragDropManager(HTML5Backend);
    Reflect.set(window, DND_MANAGER_KEY, manager);
    return manager;
  }
  return existing;
}

export function PlateDndProvider({ children }: { children: React.ReactNode }) {
  const dndContext = React.useContext(DndContext);
  if (dndContext.dragDropManager) {
    return <>{children}</>;
  }

  const manager = getGlobalDragDropManager();
  if (manager) {
    return <DndProvider manager={manager}>{children}</DndProvider>;
  }

  return <DndProvider backend={HTML5Backend}>{children}</DndProvider>;
}

export function insertDroppedFiles(editor: PlateEditor, files: File[], target?: Path) {
  const api = editor.getApi(PlaceholderPlugin);
  let currentAt = target ?? [editor.children.length];

  editor.tf.withoutMerging(() => {
    withHistoryMark(editor, () => editor.tf.withoutNormalizing(() => {
      for (const file of files) {
        const id = crypto.randomUUID();
        api.placeholder.addUploadingFile(id, file);
        editor.tf.insertNodes(
          {
            id,
            children: [{ text: '' }],
            mediaType: file.type.startsWith('image/') ? KEYS.img : KEYS.file,
            type: editor.getType(KEYS.placeholder),
          },
          { at: currentAt, nextBlock: false }
        );
        currentAt = PathApi.next(currentAt);
      }
    }));
  });
}

/**
 * The top-level block nearest to `clientY`: the one the pointer is level with,
 * or else the closest one above or below. Each block's drop zone is only its own
 * box, so the spacing between blocks, the gap between pages, the margins beside
 * the text and the handle column all fall outside every zone; a drag released
 * there is placed against this block instead of being dropped on nothing.
 */
export function nearestTopLevelBlock(editor: PlateEditor, clientY: number): { element: TElement; node: HTMLElement } | null {
  const root = editor.api.toDOMNode(editor);
  if (!root) return null;
  const topLevel = new Map<string, TElement>();
  for (const node of editor.children) if (typeof node.id === 'string') topLevel.set(node.id, node);
  let best: { element: TElement; node: HTMLElement } | null = null;
  let bestDistance = Infinity;
  for (const node of root.querySelectorAll<HTMLElement>('.slate-blockWrapper[data-block-id]')) {
    const element = topLevel.get(node.dataset.blockId ?? '');
    if (!element) continue;
    const rect = node.getBoundingClientRect();
    if (rect.height === 0) continue;
    const distance = clientY < rect.top ? rect.top - clientY : clientY > rect.bottom ? clientY - rect.bottom : 0;
    if (distance < bestDistance) {
      best = { element, node };
      bestDistance = distance;
      if (distance === 0) break;
    }
  }
  return best;
}

type DeskDragItem = DragItemNode | { files?: FileList | File[] };

function deskTarget(editor: PlateEditor, monitor: DropTargetMonitor) {
  const offset = monitor.getClientOffset();
  if (!offset) return null;
  const target = nearestTopLevelBlock(editor, offset.y);
  if (!target) return null;
  return { element: target.element, nodeRef: { current: target.node } };
}

/** Hover outside every block's drop zone: show the drop line on the nearest block. */
export function hoverOutsideBlocks(editor: PlateEditor, item: DeskDragItem, monitor: DropTargetMonitor) {
  if (!monitor.isOver({ shallow: true })) return;
  const target = deskTarget(editor, monitor);
  if (!target) return;
  if ('id' in item && item.id) onHoverNode(editor, { dragItem: item, monitor, ...target });
  else if (editor.getOption(DndPlugin, 'dropTarget')?.id !== target.element.id) {
    // Files: show where they will land, as a block's own target does.
    const result = getDropPath(editor, { dragItem: item as DragItemNode, monitor, ...target });
    if (result) editor.setOption(DndPlugin, 'dropTarget', { id: target.element.id as string, line: result.direction });
  }
}

/** Drop outside every block's drop zone: move the blocks (or insert the files) beside the nearest block. */
export function dropOutsideBlocks(editor: PlateEditor, item: DeskDragItem, monitor: DropTargetMonitor) {
  if (monitor.didDrop()) return;
  const target = deskTarget(editor, monitor);
  if ('id' in item && item.id) {
    if (!target) return;
    onDropNode(editor, { dragItem: item, monitor, ...target });
    editor.getApi(BlockSelectionPlugin).blockSelection?.add(item.id);
    return;
  }
  const files: File[] = Array.from((item as { files?: FileList | File[] }).files ?? []);
  if (files.length === 0) return;
  const at = target ? getDropPath(editor, { dragItem: item as DragItemNode, monitor, ...target })?.to : undefined;
  insertDroppedFiles(editor, files, at);
}

export const DESK_DROP_TYPES = [DRAG_ITEM_BLOCK, NativeTypes.FILE];

export const DndKit = [
  DndPlugin.configure({
    options: {
      enableScroller: true,
      scrollerProps: {},
      onDropFiles: ({ dragItem, editor, target, monitor }) => {
        if (monitor?.didDrop()) return;
        const files = Array.from(dragItem.files ?? []);
        if (files.length === 0) return;
        insertDroppedFiles(editor, files, target);
      },
    },
    render: {
      aboveNodes: BlockDraggable,
      aboveSlate: ({ children }) => (
        <PlateDndProvider>{children}</PlateDndProvider>
      ),
    },
  }),
];
