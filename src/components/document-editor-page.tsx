'use client';

import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from '@tanstack/react-router';

import { Plate, useEditorSelector } from 'platejs/react';
import { DndPlugin } from '@platejs/dnd';
import { CursorIcon, SpinnerGapIcon } from '@phosphor-icons/react';

import { Editor, EditorContainer } from '@/components/ui/editor';
import { TooltipProvider } from '@/components/ui/plate/tooltip';
import { Button } from '@/components/ui/button';
import {
  DocumentEditorHeader,
  type DocumentViewMode,
} from '@/components/document-editor-header';
import { AppSidebar } from '@/components/app-sidebar';
import { EditorBlocksNav } from '@/components/editor-blocks-nav';
import { useUnderleafEditor } from '@/editor/create-editor';
import { BlockSelectionPlugin } from '@platejs/selection/react';
import {
  useDocument,
  useDocumentAutosave,
  type UseDocumentResult,
} from '@/editor/document/use-document';
import { useSidebarWidth } from '@/lib/sidebar-storage';
import { cn } from '@/lib/utils';
import { CurrentBlockSourceSheet } from '@/components/current-block-source-sheet';
import { DocumentConflictDialog } from '@/components/document-conflict-dialog';
import { useDocumentStore } from '@/editor/document/store';
import { markPerformance } from '@/lib/performance';
import { useOptionalCommandMenu, useRegisterCommands, type Command } from '@/components/command-menu-context';
import { EDITOR_ACTIONS } from '@/editor/action-registry';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { moveSelectedBlocks } from '@/components/editor/transforms';
import { ChatSidebar } from '@/components/chat-sidebar';

const PdfLivePreview = lazy(() => import('@/components/pdf-live-preview').then((module) => ({ default: module.PdfLivePreview })));
const ExportDialog = lazy(() => import('@/components/export-dialog').then((module) => ({ default: module.ExportDialog })));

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
  const [showAppSidebar, setShowAppSidebar] = useState(() => {
    try {
      return localStorage.getItem('underleaf:show-editor-sidebar') !== 'false';
    } catch {
      return true;
    }
  });
  const [sidebarWidth, setSidebarWidth] = useSidebarWidth();
  const [mobileAppSidebarOpen, setMobileAppSidebarOpen] = useState(false);
  const [showBlocksNav, setShowBlocksNav] = useState(true);
  const [mobileBlocksNavOpen, setMobileBlocksNavOpen] = useState(false);
  const [showChatSidebar, setShowChatSidebar] = useState(() => {
    try {
      return localStorage.getItem('underleaf:show-chat-sidebar') !== 'false';
    } catch {
      return false;
    }
  });
  const [mobileChatSidebarOpen, setMobileChatSidebarOpen] = useState(false);
  const [sourceBlockId, setSourceBlockId] = useState<string | null>(null);
  const saveStatus = useDocumentStore((state) => state.saveStatus);
  const commandMenu = useOptionalCommandMenu();

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const splitScrollContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    markPerformance('underleaf.editor-ready', { blockCount: editor.children.length });
  }, [editor]);

  useEffect(() => {
    try {
      localStorage.setItem('underleaf:show-editor-sidebar', String(showAppSidebar));
    } catch {
      // Storage may be unavailable in private browsing
    }
  }, [showAppSidebar]);

  useEffect(() => {
    try {
      localStorage.setItem('underleaf:show-chat-sidebar', String(showChatSidebar));
    } catch {
      // Storage may be unavailable in private browsing; the setting still works for this session.
    }
  }, [showChatSidebar]);

  useEffect(() => {
    if (scrollContainerRef.current) {
      editor.setOption(DndPlugin, 'scrollerProps', { containerRef: scrollContainerRef });
    }
  }, [editor, viewMode]);

  useEffect(() => {
    const handleOpenSource = (event: Event) => {
      const id = (event as CustomEvent<{ id?: unknown }>).detail?.id;
      if (typeof id === 'string' && id.length > 0) setSourceBlockId(id);
    };
    window.addEventListener('underleaf:open-block-source', handleOpenSource);
    return () => window.removeEventListener('underleaf:open-block-source', handleOpenSource);
  }, []);

  useEffect(() => {
    const handleGlobalShortcuts = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest('input, textarea, [contenteditable="false"]')) return;

      const isMod = event.metaKey || event.ctrlKey;
      const isAlt = event.altKey;
      const isShift = event.shiftKey;
      const key = event.key.toLowerCase();

      // Toggle Left Navigation Sidebar: Mod+\ or Mod+B
      if ((isMod && key === '\\' && !isShift && !isAlt) || (isMod && key === 'b' && !isShift && !isAlt)) {
        event.preventDefault();
        setShowAppSidebar((current) => !current);
        return;
      }

      // Duplicate: Mod+D
      if (isMod && key === 'd' && !isShift && !isAlt) {
        const selection = editor.getApi(BlockSelectionPlugin).blockSelection;
        if (selection.getNodes({ sort: true }).length > 0) {
          event.preventDefault();
          editor.getTransforms(BlockSelectionPlugin).blockSelection.duplicate();
          editor.tf.focus();
        }
        return;
      }

      // Move selected blocks: Alt+Shift+ArrowUp / Alt+Shift+ArrowDown or Mod+Shift+ArrowUp/Down
      if ((isAlt && isShift) || (isMod && isShift)) {
        if (event.key === 'ArrowUp') {
          event.preventDefault();
          moveSelectedBlocks(editor, 'up');
          return;
        }
        if (event.key === 'ArrowDown') {
          event.preventDefault();
          moveSelectedBlocks(editor, 'down');
          return;
        }
      }

      // Toggle AI Assistant sidebar: Mod+J or Mod+Shift+A
      if ((isMod && key === 'j' && !isShift && !isAlt) || (isMod && isShift && key === 'a' && !isAlt)) {
        event.preventDefault();
        setShowChatSidebar((current) => !current);
        return;
      }

      // Escape to select current block (Block mode)
      if (event.key === 'Escape' && !isMod && !isAlt && !isShift) {
        const blockSelection = editor.getApi(BlockSelectionPlugin).blockSelection;
        if (blockSelection.getNodes({ sort: true }).length === 0 && editor.selection) {
          const topLevelIndex = editor.selection.anchor.path[0];
          const activeNode = editor.children[topLevelIndex] as { id?: string } | undefined;
          if (activeNode?.id) {
            event.preventDefault();
            blockSelection.set(activeNode.id);
          }
        }
        return;
      }

      // Enter to edit selected block (Text mode)
      if (event.key === 'Enter' && !isMod && !isAlt && !isShift) {
        const blockSelection = editor.getApi(BlockSelectionPlugin).blockSelection;
        const selectedNodes = blockSelection.getNodes({ sort: true });
        if (selectedNodes.length > 0) {
          event.preventDefault();
          const firstPath = selectedNodes[0][1];
          blockSelection.unselect();
          const startPoint = editor.api.start(firstPath);
          if (startPoint) {
            editor.tf.select(startPoint);
          }
          editor.tf.focus();
        }
        return;
      }
    };

    window.document.addEventListener('keydown', handleGlobalShortcuts);
    return () => window.document.removeEventListener('keydown', handleGlobalShortcuts);
  }, [editor]);

  const handleReloadRemote = useCallback((value: import('platejs').Value, version: number, title: string) => {
    editor.tf.withoutNormalizing(() => {
      for (let index = editor.children.length - 1; index >= 0; index -= 1) {
        editor.tf.removeNodes({ at: [index] });
      }
      editor.tf.insertNodes(value, { at: [0], select: true });
    });
    useDocumentStore.getState().setCloudVersion(version);
    useDocumentStore.getState().setTitle(title);
    useDocumentStore.getState().markSaved();
    useDocumentStore.getState().setSaveStatus('saved');
  }, [editor]);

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
      <div className="flex flex-col h-dvh overflow-hidden select-text bg-muted dark:bg-card mac:bg-transparent mac:dark:bg-transparent">
        <div className="flex flex-1 min-h-0 relative">
          {/* Desktop Left Navigation Sidebar (Craft Docs style) */}
          <aside
            aria-label="Navigation sidebar"
            style={{ width: showAppSidebar ? `${sidebarWidth}px` : 0 }}
            className={cn(
              "hidden md:flex flex-col shrink-0 bg-muted dark:bg-card mac:bg-transparent mac:dark:bg-transparent mac:border-r mac:border-border/60 transition-[opacity] duration-200 ease-in-out overflow-hidden z-10 relative",
              showAppSidebar ? "opacity-100" : "w-0 opacity-0 pointer-events-none"
            )}
          >
            {showAppSidebar && (
              <AppSidebar
                activeDraftId={document.id}
                onToggleCollapse={() => setShowAppSidebar(false)}
                width={sidebarWidth}
                onWidthChange={setSidebarWidth}
              />
            )}
          </aside>

          {/* Mobile AppSidebar Drawer Sheet */}
          <Sheet open={mobileAppSidebarOpen} onOpenChange={setMobileAppSidebarOpen}>
            <SheetContent side="left" className="w-80 p-0" showCloseButton={false}>
              <AppSidebar
                activeDraftId={document.id}
                onClose={() => setMobileAppSidebarOpen(false)}
              />
            </SheetContent>
          </Sheet>

          {/* Main Craft Docs Card Canvas */}
          <main className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden relative bg-background dark:bg-background rounded-none md:rounded-2xl m-0 md:mb-3 md:mr-3 md:mt-3 border border-border/40 shadow-xs">
            {/* Top Application Header */}
            <DocumentEditorHeader
              editor={editor}
              viewMode={viewMode}
              onViewModeChange={setViewMode}
              showBlocksNav={showBlocksNav}
              onToggleBlocksNav={() => setShowBlocksNav((s) => !s)}
              onOpenMobileBlocksNav={() => setMobileBlocksNavOpen(true)}
              showChatSidebar={showChatSidebar}
              onToggleChatSidebar={() => setShowChatSidebar((s) => !s)}
              onOpenMobileChatSidebar={() => setMobileChatSidebarOpen(true)}
              showAppSidebar={showAppSidebar}
              onToggleAppSidebar={() => setShowAppSidebar((s) => !s)}
              onOpenMobileAppSidebar={() => setMobileAppSidebarOpen(true)}
              onOpenCommandMenu={() => commandMenu?.setOpen(true)}
              onOpenExportDialog={() => setExportOpen(true)}
            />

            {/* Keep one Plate tree mounted. Layout changes only hide/reflow its canvas,
                so undo history, composition state, and plugin state survive view changes. */}
            <div className="relative flex-1 min-h-0 overflow-hidden flex flex-row">
              <div className="relative flex-1 min-w-0 min-h-0 overflow-hidden">
                <Plate editor={editor} onValueChange={onValueChange}>
                <DocumentEditorCommands
                  editor={editor}
                  viewMode={viewMode}
                  showBlocksNav={showBlocksNav}
                  showChatSidebar={showChatSidebar}
                  showAppSidebar={showAppSidebar}
                  onViewModeChange={setViewMode}
                  onToggleBlocksNav={() => setShowBlocksNav((current) => !current)}
                  onToggleChatSidebar={() => setShowChatSidebar((current) => !current)}
                  onToggleAppSidebar={() => setShowAppSidebar((current) => !current)}
                />
                <div
                  ref={(node) => {
                    scrollContainerRef.current = node;
                    splitScrollContainerRef.current = node;
                  }}
                  className={viewMode === 'split'
                    ? 'absolute inset-y-0 left-0 w-1/2 overflow-y-auto border-r border-border/60 bg-background selection:bg-brand/25 motion-reduce:scroll-auto'
                    : viewMode === 'pdf'
                      ? 'absolute inset-0 overflow-hidden opacity-0 pointer-events-none'
                      : 'absolute inset-0 overflow-y-auto bg-background selection:bg-brand/25 motion-reduce:scroll-auto'}
                >
                  <div className={viewMode === 'split'
                    ? 'relative mx-auto flex w-full max-w-[960px] justify-center px-4 sm:px-6'
                    : 'relative mx-auto flex w-full max-w-[1360px] justify-center px-4 sm:px-6'}>
                    {showBlocksNav && (
                      <div
                        className={cn(
                          'shrink-0 pointer-events-none',
                          viewMode === 'split' ? 'hidden 2xl:block w-20' : 'hidden xl:block w-24',
                        )}
                      />
                    )}

                    <main className={cn(
                      'w-full min-w-0',
                      viewMode === 'split' ? 'max-w-[720px] pl-14 sm:pl-16 pr-4 sm:pr-6 py-8' : 'max-w-[860px] pl-14 sm:pl-16 pr-4 sm:pr-8 py-10 lg:py-14',
                    )}>
                      <div className={viewMode === 'split' ? 'mb-5' : 'mb-6'}>
                        <input
                          value={document.title}
                          onChange={(event) => handleTitleChange(event.target.value)}
                          onKeyDown={handleTitleKeyDown}
                          aria-label="Document title"
                          placeholder="Untitled document"
                          className="w-full border-0 bg-transparent p-0 text-3xl sm:text-4xl lg:text-[42px] font-bold tracking-tight font-heading text-foreground outline-none placeholder:text-muted-foreground/30 transition-colors"
                        />
                      </div>
                      <EditorContainer className="min-h-[500px]">
                        <Editor
                          variant="default"
                          placeholder="Start writing, or type '/' for commands…"
                          spellCheck
                        />
                      </EditorContainer>
                    </main>

                    {showBlocksNav && (
                      <aside
                        className={cn(
                          'shrink-0 sticky top-6 self-start py-8 pl-4 pr-2',
                          viewMode === 'split' ? 'hidden 2xl:block w-20' : 'hidden xl:block w-24',
                        )}
                        aria-label="Blocks navigation"
                      >
                        <EditorBlocksNav
                          editor={editor}
                          scrollContainerRef={viewMode === 'split' ? splitScrollContainerRef : scrollContainerRef}
                        />
                      </aside>
                    )}
                  </div>
                </div>

                {viewMode === 'split' && (
                  <div className="absolute inset-y-0 right-0 w-1/2 min-h-0 bg-muted/30">
                    <Suspense fallback={<PreviewLoading />}>
                      <PdfLivePreview editor={editor} />
                    </Suspense>
                  </div>
                )}
                {viewMode === 'pdf' && (
                  <div className="absolute inset-0">
                    <Suspense fallback={<PreviewLoading />}>
                      <PdfLivePreview editor={editor} className="border-l-0" />
                    </Suspense>
                  </div>
                )}
                </Plate>
              </div>

              {/* Right AI Assistant Chat Sidebar */}
              <ChatSidebar
                editor={editor}
                open={showChatSidebar && viewMode !== 'pdf'}
                onOpenChange={setShowChatSidebar}
                mobileOpen={mobileChatSidebarOpen}
                onMobileOpenChange={setMobileChatSidebarOpen}
                viewMode={viewMode}
              />
            </div>

            {/* Floating AI Assistant Button — desktop only, hidden when sidebar is open */}
            {!showChatSidebar && viewMode !== 'pdf' && (
              <button
                type="button"
                onClick={() => setShowChatSidebar(true)}
                title="Open AI Assistant (⌘J)"
                aria-label="Open AI Assistant"
                className="hidden md:flex items-center justify-center absolute bottom-6 right-6 z-30 size-12 rounded-full bg-primary text-primary-foreground shadow-lg hover:bg-primary/90 hover:shadow-xl active:scale-95 transition-all duration-150 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
              >
                <CursorIcon weight="fill" className="size-5" />
              </button>
            )}
          </main>
        </div>

        {/* Export Dialog */}
        {exportOpen && (
          <Suspense fallback={null}>
            <ExportDialog open={exportOpen} onOpenChange={setExportOpen} editor={editor} />
          </Suspense>
        )}
        <CurrentBlockSourceSheet
          editor={editor}
          blockId={sourceBlockId}
          open={sourceBlockId !== null}
          onOpenChange={(open) => { if (!open) setSourceBlockId(null); }}
        />
        <Sheet open={mobileBlocksNavOpen} onOpenChange={setMobileBlocksNavOpen}>
          <SheetContent
            side="right"
            className={cn(
              'w-[min(22rem,calc(100vw-2rem))] gap-0 p-0',
              viewMode === 'split' ? '2xl:hidden' : 'xl:hidden',
            )}
          >
            <SheetHeader className="border-b border-border/70 px-5 py-4">
              <SheetTitle>Blocks navigation</SheetTitle>
              <SheetDescription>Jump to any block in this document.</SheetDescription>
            </SheetHeader>
            <div className="min-h-0 flex-1 overflow-y-auto p-4">
              <EditorBlocksNav
                editor={editor}
                scrollContainerRef={scrollContainerRef}
                onItemClick={() => setMobileBlocksNavOpen(false)}
              />
            </div>
          </SheetContent>
        </Sheet>
        <DocumentConflictDialog
          editor={editor}
          documentId={document.id}
          open={saveStatus === 'conflict'}
          onOpenChange={(open) => {
            if (!open && useDocumentStore.getState().saveStatus === 'conflict') {
              useDocumentStore.getState().setSaveStatus('error');
            }
          }}
          onReloadRemote={handleReloadRemote}
        />
      </div>
    </TooltipProvider>
  );
}

function PreviewLoading() {
  return (
    <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
      <SpinnerGapIcon className="mr-2 size-4 animate-spin text-primary" />
      Loading PDF preview…
    </div>
  );
}

function DocumentEditorCommands({
  editor,
  viewMode,
  showBlocksNav,
  showChatSidebar,
  showAppSidebar,
  onViewModeChange,
  onToggleBlocksNav,
  onToggleChatSidebar,
  onToggleAppSidebar,
}: {
  editor: ReturnType<typeof useUnderleafEditor>;
  viewMode: DocumentViewMode;
  showBlocksNav: boolean;
  showChatSidebar: boolean;
  showAppSidebar?: boolean;
  onViewModeChange: (mode: DocumentViewMode) => void;
  onToggleBlocksNav: () => void;
  onToggleChatSidebar: () => void;
  onToggleAppSidebar?: () => void;
}) {
  const selection = useEditorSelector((currentEditor) => currentEditor.selection, []);
  const selectedBlockIds = useMemo(
    () => {
      const blockIds = editor
        .getApi(BlockSelectionPlugin)
        .blockSelection
        .getNodes({ sort: true })
        .map(([node]) => node.id)
        .filter((id): id is string => typeof id === 'string');
      if (blockIds.length > 0) return blockIds;

      const topLevelIndex = editor.selection?.anchor.path[0];
      const activeNode = typeof topLevelIndex === 'number' ? editor.children[topLevelIndex] : undefined;
      const activeId = (activeNode as { id?: unknown } | undefined)?.id;
      return typeof activeId === 'string' ? [activeId] : [];
    },
    [editor, selection],
  );

  const commands = useMemo<Command[]>(() => [
    {
      ...EDITOR_ACTIONS.duplicateBlocks,
      keywords: [...EDITOR_ACTIONS.duplicateBlocks.keywords],
      disabled: selectedBlockIds.length === 0,
      onSelect: () => {
        if (selectedBlockIds.length === 0) return;
        editor.getTransforms(BlockSelectionPlugin).blockSelection.duplicate();
        editor.tf.focus();
      },
    },
    {
      ...EDITOR_ACTIONS.moveBlockUp,
      keywords: [...EDITOR_ACTIONS.moveBlockUp.keywords],
      disabled: selectedBlockIds.length === 0,
      onSelect: () => {
        moveSelectedBlocks(editor, 'up');
      },
    },
    {
      ...EDITOR_ACTIONS.moveBlockDown,
      keywords: [...EDITOR_ACTIONS.moveBlockDown.keywords],
      disabled: selectedBlockIds.length === 0,
      onSelect: () => {
        moveSelectedBlocks(editor, 'down');
      },
    },
    {
      ...EDITOR_ACTIONS.editBlockMarkdown,
      keywords: [...EDITOR_ACTIONS.editBlockMarkdown.keywords],
      disabled: selectedBlockIds.length !== 1,
      onSelect: () => {
        const [id] = selectedBlockIds;
        if (!id || typeof window === 'undefined') return;
        window.dispatchEvent(new CustomEvent('underleaf:open-block-source', { detail: { id } }));
      },
    },
    {
      ...EDITOR_ACTIONS.focusEditor,
      keywords: [...EDITOR_ACTIONS.focusEditor.keywords],
      onSelect: () => editor.tf.focus(),
    },
    {
      ...EDITOR_ACTIONS.showEditor,
      keywords: [...EDITOR_ACTIONS.showEditor.keywords],
      disabled: viewMode === 'editor',
      onSelect: () => onViewModeChange('editor'),
    },
    {
      ...EDITOR_ACTIONS.showSplit,
      keywords: [...EDITOR_ACTIONS.showSplit.keywords],
      disabled: viewMode === 'split',
      onSelect: () => onViewModeChange('split'),
    },
    {
      ...EDITOR_ACTIONS.showPdf,
      keywords: [...EDITOR_ACTIONS.showPdf.keywords],
      disabled: viewMode === 'pdf',
      onSelect: () => onViewModeChange('pdf'),
    },
    {
      ...EDITOR_ACTIONS.toggleBlocksOutline,
      keywords: [...EDITOR_ACTIONS.toggleBlocksOutline.keywords],
      description: `${showBlocksNav ? 'Hide' : 'Show'} document block navigation`,
      onSelect: onToggleBlocksNav,
    },
    {
      ...EDITOR_ACTIONS.toggleChatSidebar,
      keywords: [...EDITOR_ACTIONS.toggleChatSidebar.keywords],
      description: `${showChatSidebar ? 'Hide' : 'Show'} the AI assistant sidebar`,
      onSelect: onToggleChatSidebar,
    },
    ...(onToggleAppSidebar ? [{
      ...EDITOR_ACTIONS.toggleAppSidebar,
      keywords: [...EDITOR_ACTIONS.toggleAppSidebar.keywords],
      description: `${showAppSidebar ? 'Hide' : 'Show'} the navigation sidebar`,
      onSelect: onToggleAppSidebar,
    }] : []),
  ], [editor, onToggleAppSidebar, onToggleBlocksNav, onToggleChatSidebar, onViewModeChange, selectedBlockIds, showAppSidebar, showBlocksNav, showChatSidebar, viewMode]);

  useRegisterCommands('Editor', commands);
  return null;
}
