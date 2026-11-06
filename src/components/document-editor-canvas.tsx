import { useCallback, type RefObject, type ClipboardEvent } from 'react';
import { useDrop } from 'react-dnd';
import { NativeTypes } from 'react-dnd-html5-backend';

import { Editor, EditorContainer } from '@/components/ui/editor';
import { EditorBlocksNav } from '@/components/editor-blocks-nav';
import { UNDERLEAF_EDITOR_SCROLL_ATTRIBUTE } from '@/components/editor/plugins/block-selection-kit';
import { useUnderleafEditor } from '@/editor/create-editor';
import { cn } from '@/lib/utils';
import { insertDroppedFiles } from '@/components/editor/plugins/dnd-kit';
import { RemoteCursorOverlay } from '@/features/live/remote-cursor-overlay';
import { RemoteChangeMarks } from '@/features/live/remote-change-marks';

interface DocumentEditorCanvasProps {
  editor: ReturnType<typeof useUnderleafEditor>;
  scrollContainerRef: RefObject<HTMLDivElement | null>;
  setScrollContainerRef: (node: HTMLDivElement | null) => void;
  showBlocksNav: boolean;
  onEditorPaste: (event: ClipboardEvent<HTMLDivElement>) => void;
  isMutationLocked?: boolean;
  /** View-only access: not dimmed like a lock, just not editable. */
  readOnly?: boolean;
}

export function DocumentEditorCanvas({
  editor,
  scrollContainerRef,
  setScrollContainerRef,
  showBlocksNav,
  onEditorPaste,
  isMutationLocked,
  readOnly,
}: DocumentEditorCanvasProps) {
  const [, dropRef] = useDrop<{ files: File[] }>(() => ({
    accept: NativeTypes.FILE,
    canDrop: () => !isMutationLocked && !readOnly,
    drop: (item, monitor) => {
      // Block targets handle precise placement. The canvas also accepts files
      // in the blank space below the last block, without inserting them twice.
      if (monitor.didDrop()) return;
      insertDroppedFiles(editor, Array.from(item.files ?? []));
    },
  }), [editor, isMutationLocked, readOnly]);
  const setCanvasRef = useCallback((node: HTMLDivElement | null) => {
    setScrollContainerRef(node);
    dropRef(node);
  }, [setScrollContainerRef, dropRef]);

  return (
    <div
      ref={setCanvasRef}
      {...{ [UNDERLEAF_EDITOR_SCROLL_ATTRIBUTE]: editor.meta.uid ?? 'underleaf-editor' }}
      className="group/canvas absolute inset-0 overflow-x-hidden overflow-y-auto bg-transparent selection:bg-brand/25 motion-reduce:scroll-auto"
    >
      {/* A readable measure: past ~46rem of text the page stops widening and centers, so a lone panel still reads like a page. */}
      <div className="relative mx-auto flex w-full max-w-[60rem]">
        <main className="w-full min-w-0 pl-16 pr-4 py-5 sm:pl-18 sm:py-6 xl:pr-6">
          <EditorContainer
            className={cn('editor-surface min-h-[500px]', isMutationLocked && 'opacity-60 pointer-events-none')}
            onPasteCapture={(event) => {
              if (isMutationLocked || readOnly) { event.preventDefault(); event.stopPropagation(); return; }
              onEditorPaste(event);
            }}
          >
            <Editor aria-label="Document editor" variant="default" disabled={isMutationLocked} readOnly={isMutationLocked || readOnly} placeholder="Start writing, or type '/' for commands…" spellCheck />
            <RemoteChangeMarks editor={editor} />
            <RemoteCursorOverlay editor={editor} />
          </EditorContainer>
          <span className="sr-only" role="status" aria-live="polite" aria-atomic="true">
            {isMutationLocked ? "Document editing is temporarily locked." : "Document editor is ready."}
          </span>
        </main>

        {showBlocksNav && (
          <aside className="sticky top-8 hidden w-18 shrink-0 self-start pt-12 pb-8 pr-2 opacity-0 transition-opacity duration-200 focus-within:opacity-100 group-hover/canvas:opacity-100 motion-reduce:transition-none xl:block" aria-label="Blocks navigation">
            <EditorBlocksNav editor={editor} minItems={3} scrollContainerRef={scrollContainerRef} />
          </aside>
        )}
      </div>
    </div>
  );
}
