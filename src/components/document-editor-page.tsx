'use client';

import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';

import { Plate, useEditorSelector } from 'platejs/react';
import { DndPlugin } from '@platejs/dnd';
import { CursorIcon, SpinnerGapIcon } from '@phosphor-icons/react';

import { Editor, EditorContainer } from '@/components/ui/editor';
import { TooltipProvider } from '@/components/ui/plate/tooltip';
import { Button } from '@/components/ui/button';
import { DocumentEditorHeader } from '@/components/document-editor-header';
import { AppSidebar } from '@/components/app-sidebar';
import { EditorBlocksNav } from '@/components/editor-blocks-nav';
import { useUnderleafEditor } from '@/editor/create-editor';
import { handleMarkdownPaste } from '@/editor/markdown-paste';
import { BlockSelectionPlugin } from '@platejs/selection/react';
import {
  useDocument,
  useDocumentAutosave,
  type UseDocumentResult,
} from '@/editor/document/use-document';
import { useSidebarWidth } from '@/lib/sidebar-storage';
import { cn } from '@/lib/utils';
import { CurrentBlockSourceSheet } from '@/components/current-block-source-sheet';
import { useDocumentStore } from '@/editor/document/store';
import { markPerformance } from '@/lib/performance';
import { useOptionalCommandMenu, useRegisterCommands, type Command } from '@/components/command-menu-context';
import { EDITOR_ACTIONS } from '@/editor/action-registry';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { moveSelectedBlocks } from '@/components/editor/transforms';
import { DocumentRightSidebar } from '@/components/document-right-sidebar';
import { useEditorUIStore } from '@/lib/editor-ui-store';
const ExportDialog = lazy(() => import('@/components/export-dialog').then((module) => ({ default: module.ExportDialog })));
const DocumentConflictDialog = lazy(() => import('@/components/document-conflict-dialog').then((module) => ({ default: module.DocumentConflictDialog })));

/**
 * The primary Underleaf editing surface: a V2 UnderleafDocument hydrated into
 * a Plate editor. Both document routes (/new and /compose) render this page.
 *
 * Provides distraction-free document composition, an optional right-side
 * workspace for PDF preview and AI assistance, and real-time formatting.
 */
export interface DocumentEditorPageProps {
  /** Draft id supplied by the route's typed search params. */
  selectedDraftId?: string;
  /** One-shot template id supplied when creating a draft. */
  templateId?: string;
  /** Folder to assign when creating a draft. */
  folderId?: string;
  /** One-shot creation hint used by desktop's temporary draft ids. */
  isNew?: boolean;
  /** Called when persistence resolves a temporary/native draft id. */
  onDraftIdChange?: (draftId: string) => void;
}

export function DocumentEditorPage(props: DocumentEditorPageProps = {}) {
  const document = useDocument(props);
  const navigate = useNavigate();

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
        <p className="text-base font-semibold text-foreground">Unsupported legacy format</p>
        <p className="max-w-md text-sm text-muted-foreground leading-relaxed">
          This document uses an unsupported legacy format. Underleaf does not
          migrate old documents; start a new document to continue.
        </p>
        <Button variant="outline" size="sm" className="mt-2" onClick={() => navigate({ to: "/home" })}>
          Back to Documents
        </Button>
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
        <Button variant="outline" size="sm" className="mt-2" onClick={() => navigate({ to: "/home" })}>
          Back to Documents
        </Button>
      </div>
    );
  }

  return <DocumentEditor key={document.id} document={document} />;
}

function DocumentEditor({ document }: { document: UseDocumentResult }) {
  const editor = useUnderleafEditor({
    value: document.initialContent ?? [{ type: 'p', children: [{ text: '' }] }],
  });
  const { onValueChange, saveNow, discardPendingChanges } = useDocumentAutosave(editor);
  const [exportOpen, setExportOpen] = useState(false);
  const [documentSettingsOpen, setDocumentSettingsOpen] = useState(false);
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
  const [mobileRightSidebarOpen, setMobileRightSidebarOpen] = useState(false);
  const [hoveredSidebar, setHoveredSidebar] = useState<'left' | 'right' | null>(null);
  const [sourceBlockId, setSourceBlockId] = useState<string | null>(null);
  const showRightSidebar = useEditorUIStore((state) => state.rightSidebarOpen);
  const rightSidebarTab = useEditorUIStore((state) => state.rightSidebarTab);
  const rightPanelWidth = useEditorUIStore((state) => state.rightPanelWidth);
  const setRightSidebarOpen = useEditorUIStore((state) => state.setRightSidebarOpen);
  const setRightSidebarTab = useEditorUIStore((state) => state.setRightSidebarTab);
  const setRightPanelWidth = useEditorUIStore((state) => state.setRightPanelWidth);
  const saveStatus = useDocumentStore((state) => state.saveStatus);
  const commandMenu = useOptionalCommandMenu();

  const scrollContainerRef = useRef<HTMLDivElement>(null);

  const toggleChatSidebar = useCallback(() => {
    if (showRightSidebar && rightSidebarTab === 'chat') {
      setRightSidebarOpen(false);
      return;
    }
    setRightSidebarTab('chat');
    setRightSidebarOpen(true);
  }, [rightSidebarTab, setRightSidebarOpen, setRightSidebarTab, showRightSidebar]);

  const openMobileChatSidebar = useCallback(() => {
    setRightSidebarTab('chat');
    setMobileRightSidebarOpen(true);
  }, [setRightSidebarTab]);

  useEffect(() => {
    markPerformance('underleaf.editor-ready', { nodeCount: editor.children.length });
  }, [editor]);

  useEffect(() => {
    try {
      localStorage.setItem('underleaf:show-editor-sidebar', String(showAppSidebar));
    } catch {
      // Storage may be unavailable in private browsing
    }
  }, [showAppSidebar]);

  useEffect(() => {
    if (scrollContainerRef.current) {
      editor.setOption(DndPlugin, 'scrollerProps', { containerRef: scrollContainerRef });
    }
  }, [editor]);

  useEffect(() => {
    const handleOpenSource = (event: Event) => {
      const id = (event as CustomEvent<{ id?: unknown }>).detail?.id;
      if (typeof id === 'string' && id.length > 0) setSourceBlockId(id);
    };
    window.addEventListener('underleaf:open-block-source', handleOpenSource);
    return () => window.removeEventListener('underleaf:open-block-source', handleOpenSource);
  }, []);

  useEffect(() => {
    const handleMenuAction = (event: Event) => {
      const action = (event as CustomEvent<string>).detail;
      switch (action) {
        case 'save':
          void saveNow();
          break;
        case 'undo':
          editor.undo();
          break;
        case 'redo':
          editor.redo();
          break;
        case 'export-pdf':
          setExportOpen(true);
          break;
        case 'toggle-preview':
          if (showRightSidebar && rightSidebarTab === 'preview') {
            setRightSidebarOpen(false);
          } else {
            setRightSidebarTab('preview');
            setRightSidebarOpen(true);
          }
          break;
        case 'show-agent-tab':
          setRightSidebarTab('chat');
          setRightSidebarOpen(true);
          break;
      }
    };
    window.addEventListener('underleaf:menu-action', handleMenuAction);
    return () => window.removeEventListener('underleaf:menu-action', handleMenuAction);
  }, [editor, saveNow, setRightSidebarOpen, setRightSidebarTab, showRightSidebar, rightSidebarTab]);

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

      // Toggle AI Agent sidebar: Mod+J or Mod+Shift+A
      if ((isMod && key === 'j' && !isShift && !isAlt) || (isMod && isShift && key === 'a' && !isAlt)) {
        event.preventDefault();
        toggleChatSidebar();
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
  }, [editor, toggleChatSidebar]);

  const handleReloadRemote = useCallback((remote: import('@/editor/document/schema').UnderleafDocument, version: number) => {
    discardPendingChanges();
    useDocumentStore.setState({ isApplyingRemote: true });
    try {
      editor.tf.withoutNormalizing(() => {
        for (let index = editor.children.length - 1; index >= 0; index -= 1) {
          editor.tf.removeNodes({ at: [index] });
        }
        editor.tf.insertNodes(remote.content as import('platejs').Value, { at: [0], select: true });
      });
      // Replace every persisted field in one state update. Calling individual
      // setters marks a remote reload dirty and schedules a stale autosave.
      useDocumentStore.setState((state) => ({
        ...state,
        id: remote.id,
        title: remote.title,
        publishing: remote.publishing,
        variables: remote.variables,
        folderId: remote.folderId ?? null,
        createdAt: remote.createdAt,
        cloudVersion: version,
        savedRevision: state.globalRevision,
        saveStatus: 'saved',
      }));
    } finally {
      queueMicrotask(() => useDocumentStore.setState({ isApplyingRemote: false }));
    }
  }, [discardPendingChanges, editor]);

  const handleTitleChange = useCallback(
    (title: string) => {
      document.setTitle(title.slice(0, 500));
    },
    [document]
  );

  const handleTitleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
      if (e.key === 'Enter' || e.key === 'ArrowDown') {
        e.preventDefault();
        editor.tf.focus({ edge: 'start' });
      }
    },
    [editor]
  );

  const handleEditorPaste = useCallback((event: React.ClipboardEvent<HTMLDivElement>) => {
    void handleMarkdownPaste(event, editor, document.id)
  }, [document.id, editor]);

  return (
    <TooltipProvider>
      <div className="flex flex-col h-dvh overflow-hidden select-text bg-muted dark:bg-card mac:bg-transparent mac:dark:bg-transparent">
        <div className="flex flex-1 min-h-0 relative">
          {!showAppSidebar && (
            <div
              aria-hidden="true"
              onMouseEnter={() => setHoveredSidebar('left')}
              className="fixed inset-y-0 left-0 z-40 hidden w-3 md:block"
            />
          )}

          {!showRightSidebar && (
            <div
              aria-hidden="true"
              onMouseEnter={() => setHoveredSidebar('right')}
              className="fixed inset-y-0 right-0 z-40 hidden w-3 md:block"
            />
          )}

          {/* Desktop Left Navigation Sidebar (Craft Docs style) */}
          <aside
            aria-label="Navigation sidebar"
            style={{ width: showAppSidebar || hoveredSidebar === 'left' ? `${sidebarWidth}px` : 0 }}
            onMouseLeave={() => {
              if (!showAppSidebar && hoveredSidebar === 'left') setHoveredSidebar(null)
            }}
            className={cn(
              "hidden md:mt-1 md:flex flex-col shrink-0 bg-muted dark:bg-card mac:bg-transparent mac:dark:bg-transparent mac:border-r mac:border-border/60 transition-opacity duration-200 ease-in-out overflow-hidden z-10 relative",
              hoveredSidebar === 'left' && !showAppSidebar && "fixed inset-y-0 left-0 z-50 md:mt-0 shadow-xl",
              showAppSidebar || hoveredSidebar === 'left' ? "opacity-100 pointer-events-auto" : "w-0 opacity-0 pointer-events-none"
            )}
          >
            {(showAppSidebar || hoveredSidebar === 'left') && (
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
              {mobileAppSidebarOpen && (
                <AppSidebar
                  activeDraftId={document.id}
                  onClose={() => setMobileAppSidebarOpen(false)}
                />
              )}
            </SheetContent>
          </Sheet>

          {/* Main Craft Docs Card Canvas */}
          <main
            className={cn(
              "flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden relative bg-background dark:bg-background rounded-none md:rounded-2xl m-0 md:mb-3 md:mr-1 md:mt-3 border border-border/40 shadow-xs",
              !showAppSidebar && "md:ml-3",
              "transition-[margin-left] duration-200 ease-in-out"
            )}
          >
            {/* Top Application Header */}
            <DocumentEditorHeader
              showChatSidebar={showRightSidebar && rightSidebarTab === 'chat'}
              onToggleChatSidebar={toggleChatSidebar}
              onOpenMobileChatSidebar={openMobileChatSidebar}
              onOpenMobileBlocksNav={() => setMobileBlocksNavOpen(true)}
              showAppSidebar={showAppSidebar}
              onToggleAppSidebar={() => setShowAppSidebar((s) => !s)}
              onOpenMobileAppSidebar={() => setMobileAppSidebarOpen(true)}
              onOpenCommandMenu={() => commandMenu?.setOpen(true)}
              onOpenExportDialog={() => setExportOpen(true)}
              documentSettingsOpen={documentSettingsOpen}
              onDocumentSettingsOpenChange={setDocumentSettingsOpen}
            />

            {/* Keep one Plate tree mounted. Layout changes only hide/reflow its canvas,
                so undo history, composition state, and plugin state survive view changes. */}
            <div className="relative flex flex-1 min-h-0 overflow-hidden">
              <div className="relative flex-1 min-w-0 min-h-0 overflow-hidden">
                <Plate editor={editor} onValueChange={onValueChange}>
                <DocumentEditorCommands
                  editor={editor}
                  showBlocksNav={showBlocksNav}
                  showRightSidebar={showRightSidebar}
                  rightSidebarTab={rightSidebarTab}
                  showAppSidebar={showAppSidebar}
                  onToggleBlocksNav={() => setShowBlocksNav((current) => !current)}
                  onToggleChatSidebar={toggleChatSidebar}
                  onOpenPreview={() => {
                    setRightSidebarTab('preview');
                    setRightSidebarOpen(true);
                  }}
                  onToggleAppSidebar={() => setShowAppSidebar((current) => !current)}
                />
                <div
                  ref={scrollContainerRef}
                  className="absolute inset-0 overflow-x-hidden overflow-y-auto bg-background selection:bg-brand/25 motion-reduce:scroll-auto"
                >
                  <div className="relative mx-auto flex w-full max-w-[1360px] justify-center px-4 sm:px-6">
                    {showBlocksNav && !showRightSidebar && (
                      <div
                        className={cn(
                          'hidden shrink-0 pointer-events-none xl:block w-24',
                        )}
                      />
                    )}

                    <main className="w-full min-w-0 max-w-[860px] px-4 sm:px-16 py-6 sm:py-10 lg:py-14">
                      <div className="mb-6">
                        <textarea
                          value={document.title}
                          onChange={(event) => handleTitleChange(event.target.value)}
                          onKeyDown={handleTitleKeyDown}
                          aria-label="Document title"
                          placeholder="Untitled document"
                          rows={1}
                          className="field-sizing-content min-h-0 w-full resize-none overflow-hidden border-0 bg-transparent p-0 text-3xl sm:text-4xl lg:text-[42px] font-bold tracking-tight font-heading text-foreground outline-none placeholder:text-muted-foreground/30 transition-colors"
                        />
                      </div>
                      <EditorContainer
                        className="editor-surface min-h-[500px]"
                        onPasteCapture={handleEditorPaste}
                      >
                        <Editor
                          variant="default"
                          placeholder="Start writing, or type '/' for commands…"
                          spellCheck
                        />
                      </EditorContainer>
                    </main>

                    {showBlocksNav && !showRightSidebar && (
                      <aside
                        className={cn(
                          'hidden shrink-0 sticky top-8 self-start translate-x-32 pt-12 pb-8 pl-4 pr-0 xl:block w-24',
                        )}
                        aria-label="Blocks navigation"
                      >
                        <EditorBlocksNav
                          editor={editor}
                          minItems={3}
                          scrollContainerRef={scrollContainerRef}
                        />
                      </aside>
                    )}
                  </div>
                </div>

                </Plate>
              </div>
            </div>

            {!showRightSidebar && (
              <button
                type="button"
                onClick={toggleChatSidebar}
                title="Open AI Agent (⌘J)"
                aria-label="Open AI Agent"
                className="absolute bottom-6 right-6 z-30 hidden size-12 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg transition-all duration-150 hover:bg-primary/90 hover:shadow-xl active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 md:flex"
              >
                <CursorIcon weight="fill" className="size-5" />
              </button>
            )}
          </main>

          <DocumentRightSidebar
            editor={editor}
            open={showRightSidebar}
            tab={rightSidebarTab}
            width={rightPanelWidth}
            onOpenChange={setRightSidebarOpen}
            onTabChange={setRightSidebarTab}
            onWidthChange={setRightPanelWidth}
            mobileOpen={mobileRightSidebarOpen}
            onMobileOpenChange={setMobileRightSidebarOpen}
            hoverPreview={hoveredSidebar === 'right'}
            onHoverPreviewChange={(hovering) => setHoveredSidebar(hovering ? 'right' : null)}
          />
        </div>

        {/* Export Dialog */}
        {exportOpen && (
          <Suspense fallback={null}>
            <ExportDialog
              open={exportOpen}
              onOpenChange={setExportOpen}
              editor={editor}
              onOpenDocumentSettings={() => setDocumentSettingsOpen(true)}
            />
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
              'xl:hidden',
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
        {saveStatus === 'conflict' && (
          <Suspense fallback={null}>
            <DocumentConflictDialog
              editor={editor}
              documentId={document.id}
              open
              onOpenChange={(open) => {
                if (!open && useDocumentStore.getState().saveStatus === 'conflict') {
                  useDocumentStore.getState().setSaveStatus('error');
                }
              }}
              onReloadRemote={handleReloadRemote}
            />
          </Suspense>
        )}
      </div>
    </TooltipProvider>
  );
}

function DocumentEditorCommands({
  editor,
  showBlocksNav,
  showRightSidebar,
  rightSidebarTab,
  showAppSidebar,
  onToggleBlocksNav,
  onToggleChatSidebar,
  onOpenPreview,
  onToggleAppSidebar,
}: {
  editor: ReturnType<typeof useUnderleafEditor>;
  showBlocksNav: boolean;
  showRightSidebar: boolean;
  rightSidebarTab: 'preview' | 'chat';
  showAppSidebar?: boolean;
  onToggleBlocksNav: () => void;
  onToggleChatSidebar: () => void;
  onOpenPreview: () => void;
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
      ...EDITOR_ACTIONS.showPdf,
      keywords: [...EDITOR_ACTIONS.showPdf.keywords],
      disabled: showRightSidebar && rightSidebarTab === 'preview',
      onSelect: onOpenPreview,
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
      description: `${showRightSidebar && rightSidebarTab === 'chat' ? 'Hide' : 'Show'} the AI agent sidebar`,
      onSelect: onToggleChatSidebar,
    },
    ...(onToggleAppSidebar ? [{
      ...EDITOR_ACTIONS.toggleAppSidebar,
      keywords: [...EDITOR_ACTIONS.toggleAppSidebar.keywords],
      description: `${showAppSidebar ? 'Hide' : 'Show'} the navigation sidebar`,
      onSelect: onToggleAppSidebar,
    }] : []),
  ], [editor, onOpenPreview, onToggleAppSidebar, onToggleBlocksNav, onToggleChatSidebar, rightSidebarTab, selectedBlockIds, showAppSidebar, showBlocksNav, showRightSidebar]);

  useRegisterCommands('Editor', commands);
  return null;
}
