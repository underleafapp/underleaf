'use client';

import * as React from 'react';
import { DndContext, DndProvider } from 'react-dnd';
import { HTML5Backend } from 'react-dnd-html5-backend';
import { createDragDropManager, type DragDropManager } from 'dnd-core';

import { DndPlugin } from '@platejs/dnd';
import { PlaceholderPlugin } from '@platejs/media/react';

import { KEYS, PathApi } from 'platejs';
import { BlockDraggable } from '@/components/ui/block-draggable';

const DND_MANAGER_KEY = Symbol.for('__UNDERLEAF_DND_MANAGER__');

export function getGlobalDragDropManager(): DragDropManager | null {
  if (typeof window === 'undefined') return null;
  const win = window as any;
  if (!win[DND_MANAGER_KEY]) {
    if (win.__isReactDndBackendSetUp) {
      delete win.__isReactDndBackendSetUp;
    }
    win[DND_MANAGER_KEY] = createDragDropManager(HTML5Backend);
  }
  return win[DND_MANAGER_KEY];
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

export const DndKit = [
  DndPlugin.configure({
    options: {
      enableScroller: true,
      scrollerProps: {},
      onDropFiles: ({ dragItem, editor, target }) => {
        const files = Array.from(dragItem.files ?? []);
        if (files.length === 0) return;

        const api = editor.getApi(PlaceholderPlugin);
        let currentAt = target;

        editor.tf.withoutMerging(() => {
          for (const file of files) {
            const id = crypto.randomUUID();
            const isImage = file.type.startsWith('image/');
            api.placeholder.addUploadingFile(id, file);
            editor.tf.insertNodes(
              {
                id,
                children: [{ text: '' }],
                mediaType: isImage ? KEYS.img : KEYS.file,
                type: editor.getType(KEYS.placeholder),
              },
              { at: currentAt, nextBlock: false }
            );
            if (currentAt) {
              currentAt = PathApi.next(currentAt);
            }
          }
        });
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
