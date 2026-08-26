'use client';

import { useCallback, useRef, useState } from 'react';
import { Link } from '@tanstack/react-router';
import 'katex/dist/katex.min.css';

import { Plate } from 'platejs/react';
import { SpinnerGapIcon } from '@phosphor-icons/react';

import { Editor, EditorContainer } from '@/components/ui/editor';
import { TooltipProvider } from '@/components/ui/plate/tooltip';
import { ExportDialog } from '@/components/export-dialog';
import { Button } from '@/components/ui/button';
import {
  DocumentEditorHeader,
  type DocumentViewMode,
} from '@/components/document-editor-header';
import { EditorBlocksNav } from '@/components/editor-blocks-nav';
import { PdfLivePreview } from '@/components/pdf-live-preview';
import { useUnderleafEditor } from '@/editor/create-editor';
import {
  useDocument,
  useDocumentAutosave,
  type UseDocumentResult,
} from '@/editor/document/use-document';

/**
 * The primary Underleaf editing surface: a V2 UnderleafDocument hydrated into
 * a Plate editor. Both document routes (/new and /compose) render this page.
 *
 * Provides distraction-free document composition, split-screen Typst live
 * compilation, and real-time formatting.
 */
export function DocumentEditorPage() {
  const document = useDocument();

  if (!document.isLoaded) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background text-sm text-muted-foreground">
        <div className="flex items-center gap-2">
          <SpinnerGapIcon className="size-4 animate-spin text-primary" />
          <span>Loading document…</span>
        </div>
      </div>
    );
  }

  if (document.errorReason === 'legacy-format') {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-background px-6 text-center">
        <p className="text-base font-semibold text-foreground">Legacy document format</p>
        <p className="max-w-md text-sm text-muted-foreground leading-relaxed">
          This document was created with an older Underleaf format. The new
          Plate-native editor cannot load it; reopen it after the format
          migration, or start a new document.
        </p>
        <Link to="/" className="mt-2">
          <Button variant="outline" size="sm">
            Back to Documents
          </Button>
        </Link>
      </div>
    );
  }

  if (document.errorReason) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-background px-6 text-center">
        <p className="text-base font-semibold text-foreground">Unable to open document</p>
        <p className="max-w-md text-sm text-muted-foreground leading-relaxed">
          The document could not be loaded because its saved format is invalid
          or the network request failed.
        </p>
        <Link to="/" className="mt-2">
          <Button variant="outline" size="sm">
            Back to Documents
          </Button>
        </Link>
      </div>
    );
  }

  return <DocumentEditor document={document} />;
}

function DocumentEditor({ document }: { document: UseDocumentResult }) {
  const editor = useUnderleafEditor({
    value: document.initialContent ?? [{ type: 'p', children: [{ text: '' }] }],
  });
  const { onValueChange } = useDocumentAutosave(editor);
  const [exportOpen, setExportOpen] = useState(false);
  const [viewMode, setViewMode] = useState<DocumentViewMode>('editor');
  const [showFixedToolbar, setShowFixedToolbar] = useState(true);
  const [showBlocksNav, setShowBlocksNav] = useState(true);

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const splitScrollContainerRef = useRef<HTMLDivElement>(null);

  const handleTitleChange = useCallback(
    (title: string) => {
      document.setTitle(title.slice(0, 500));
    },
    [document]
  );

  const handleTitleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === 'Enter' || e.key === 'ArrowDown') {
        e.preventDefault();
        editor.tf.focus({ edge: 'start' });
      }
    },
    [editor]
  );

  return (
    <TooltipProvider>
      <div className="h-screen bg-background flex flex-col overflow-hidden select-text">
      {/* Top Application Header */}
      <DocumentEditorHeader
        editor={editor}
        viewMode={viewMode}
        onViewModeChange={setViewMode}
        showFixedToolbar={showFixedToolbar}
        onToggleFixedToolbar={() => setShowFixedToolbar((s) => !s)}
        showBlocksNav={showBlocksNav}
        onToggleBlocksNav={() => setShowBlocksNav((s) => !s)}
        onOpenExportDialog={() => setExportOpen(true)}
      />

      {/* Main Workspace Body */}
      {viewMode === 'editor' && (
        <div
          ref={scrollContainerRef}
          className="flex-1 overflow-y-auto bg-background selection:bg-brand/20 scroll-smooth"
        >
          <div className="relative mx-auto flex w-full max-w-[1360px] justify-center px-4 sm:px-6">
            {/* Left: LineNav for Blocks */}
            {showBlocksNav && (
              <aside
                className="hidden xl:block w-56 2xl:w-64 shrink-0 sticky top-6 self-start max-h-[calc(100vh-5rem)] overflow-y-auto py-8 pr-4 pl-2"
                aria-label="Blocks navigation"
              >
                <EditorBlocksNav
                  editor={editor}
                  scrollContainerRef={scrollContainerRef}
                />
              </aside>
            )}

            {/* Center: Main Editor Canvas */}
            <main className="w-full max-w-[820px] px-4 sm:px-8 py-10 lg:py-14 min-w-0">
              <div className="mb-6">
                <input
                  value={document.title}
                  onChange={(event) => handleTitleChange(event.target.value)}
                  onKeyDown={handleTitleKeyDown}
                  aria-label="Document title"
                  placeholder="Untitled document"
                  className="w-full border-0 bg-transparent p-0 text-3xl sm:text-4xl lg:text-[42px] font-bold tracking-tight font-heading text-foreground outline-none placeholder:text-muted-foreground/30 transition-colors"
                />
              </div>

              <Plate editor={editor} onValueChange={onValueChange}>
                <EditorContainer className="min-h-[500px]">
                  <Editor
                    variant="default"
                    placeholder="Start writing, or type '/' for commands…"
                    spellCheck
                  />
                </EditorContainer>
              </Plate>
            </main>

            {/* Right Spacer for exact center alignment when left aside is visible */}
            {showBlocksNav && (
              <div className="hidden xl:block w-56 2xl:w-64 shrink-0 pointer-events-none" />
            )}
          </div>
        </div>
      )}

      {viewMode === 'split' && (
        <div className="flex-1 flex min-h-0 overflow-hidden">
          {/* Left: Plate Document Canvas */}
          <div
            ref={splitScrollContainerRef}
            className="w-1/2 overflow-y-auto bg-background border-r border-border/60"
          >
            <div className="relative mx-auto flex w-full max-w-[960px] justify-center px-4 sm:px-6">
              {showBlocksNav && (
                <aside
                  className="hidden 2xl:block w-48 shrink-0 sticky top-6 self-start max-h-[calc(100vh-5rem)] overflow-y-auto py-6 pr-3 pl-1"
                  aria-label="Blocks navigation"
                >
                  <EditorBlocksNav
                    editor={editor}
                    scrollContainerRef={splitScrollContainerRef}
                  />
                </aside>
              )}

              <main className="w-full max-w-[680px] px-4 sm:px-6 py-8 min-w-0">
                <div className="mb-5">
                  <input
                    value={document.title}
                    onChange={(event) => handleTitleChange(event.target.value)}
                    onKeyDown={handleTitleKeyDown}
                    aria-label="Document title"
                    placeholder="Untitled document"
                    className="w-full border-0 bg-transparent p-0 text-2xl sm:text-3xl font-bold tracking-tight font-heading text-foreground outline-none placeholder:text-muted-foreground/30"
                  />
                </div>

                <Plate editor={editor} onValueChange={onValueChange}>
                  <EditorContainer className="min-h-[400px]">
                    <Editor
                      variant="default"
                      placeholder="Start writing, or type '/' for commands…"
                      spellCheck
                    />
                  </EditorContainer>
                </Plate>
              </main>
            </div>
          </div>

          {/* Right: Real-time Typst PDF Live Preview */}
          <div className="w-1/2 min-h-0 h-full bg-muted/30">
            <PdfLivePreview editor={editor} />
          </div>
        </div>
      )}

      {viewMode === 'pdf' && (
        <div className="flex-1 min-h-0 h-full">
          <PdfLivePreview editor={editor} className="border-l-0" />
        </div>
      )}

      {/* Export Dialog */}
      <ExportDialog
        open={exportOpen}
        onOpenChange={setExportOpen}
        editor={editor}
      />
      </div>
    </TooltipProvider>
  );
}
