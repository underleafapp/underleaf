'use client';

import * as React from 'react';
import { DndContext, DndProvider } from 'react-dnd';
import { HTML5Backend } from 'react-dnd-html5-backend';
import { createDragDropManager, type DragDropManager } from 'dnd-core';

import { DndPlugin } from '@platejs/dnd';
import { PlaceholderPlugin, withHistoryMark } from '@platejs/media/react';

import { KEYS, PathApi } from 'platejs';
import type { Path } from 'platejs';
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
