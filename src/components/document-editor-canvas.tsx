import type React from 'react';

import { Editor, EditorContainer } from '@/components/ui/editor';
import { EditorBlocksNav } from '@/components/editor-blocks-nav';
import { UNDERLEAF_EDITOR_SCROLL_ATTRIBUTE } from '@/components/editor/plugins/block-selection-kit';
import { useUnderleafEditor } from '@/editor/create-editor';
import { cn } from '@/lib/utils';

interface DocumentEditorCanvasProps {
  editor: ReturnType<typeof useUnderleafEditor>;
  scrollContainerRef: React.RefObject<HTMLDivElement | null>;
  setScrollContainerRef: (node: HTMLDivElement | null) => void;
  showBlocksNav: boolean;
  onEditorPaste: (event: React.ClipboardEvent<HTMLDivElement>) => void;
  isMutationLocked?: boolean;
}

export function DocumentEditorCanvas({
  editor,
  scrollContainerRef,
  setScrollContainerRef,
  showBlocksNav,
  onEditorPaste,
  isMutationLocked,
}: DocumentEditorCanvasProps) {
  return (
    <div
      ref={setScrollContainerRef}
      {...{ [UNDERLEAF_EDITOR_SCROLL_ATTRIBUTE]: editor.meta.uid ?? 'underleaf-editor' }}
      className="absolute inset-0 overflow-x-hidden overflow-y-auto bg-transparent selection:bg-brand/25 motion-reduce:scroll-auto"
    >
      <div className="relative mx-auto flex w-full justify-center px-3">
        {showBlocksNav && <div className="hidden w-24 shrink-0 pointer-events-none xl:block" />}

        <main className="w-full min-w-0 px-2 py-5 sm:px-3 sm:py-6">
          <EditorContainer
            className={cn('editor-surface min-h-[500px]', isMutationLocked && 'opacity-60 pointer-events-none')}
            onPasteCapture={(event) => {
              if (isMutationLocked) { event.preventDefault(); event.stopPropagation(); return; }
              onEditorPaste(event);
            }}
          >
            <Editor variant="default" disabled={isMutationLocked} readOnly={isMutationLocked} placeholder="Start writing, or type '/' for commands…" spellCheck />
          </EditorContainer>
        </main>

        {showBlocksNav && (
          <aside className="sticky top-8 hidden w-24 shrink-0 self-start translate-x-32 pt-12 pb-8 pl-4 pr-0 xl:block" aria-label="Blocks navigation">
            <EditorBlocksNav editor={editor} minItems={3} scrollContainerRef={scrollContainerRef} />
          </aside>
        )}
      </div>
    </div>
  );
}
