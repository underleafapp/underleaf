'use client';

import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';

import { Plate, useEditorSelector } from 'platejs/react';
import { DndPlugin } from '@platejs/dnd';
import { SpinnerGapIcon } from '@phosphor-icons/react';

import { Editor, EditorContainer } from '@/components/ui/editor';
import { TooltipProvider } from '@/components/ui/plate/tooltip';
import { Button } from '@/components/ui/button';
import { DocumentEditorHeader } from '@/components/document-editor-header';
import { AppSidebar } from '@/components/app-sidebar';
import { EditorBlocksNav } from '@/components/editor-blocks-nav';
import { useUnderleafEditor } from '@/editor/create-editor';
import { PlateDndProvider } from '@/components/editor/plugins/dnd-kit';
import { handleMarkdownPaste } from '@/editor/markdown-paste';
import { BlockSelectionPlugin } from '@platejs/selection/react';
import {
  useDocument,
  useDocumentAutosave,
  type UseDocumentResult,
} from '@/editor/document/use-document';
import { useSidebarWidth, useWorkspaceWidth } from '@/lib/sidebar-storage';
import { cn } from '@/lib/utils';
import { CurrentBlockSourceSheet } from '@/components/current-block-source-sheet';
import { useDocumentStore } from '@/editor/document/store';
import { enableMetadataUndo } from '@/editor/document/apply-agent-snapshot';
import { markPerformance } from '@/lib/performance';
import { useOptionalCommandMenu, useRegisterCommands, type Command } from '@/components/command-menu-context';
import { EDITOR_ACTIONS } from '@/editor/action-registry';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { moveSelectedBlocks } from '@/components/editor/transforms';
import { DocumentWorkspace, WorkspacePanelView } from '@/components/document-workspace';
import { useEditorUIStore, type WorkspaceView } from '@/lib/editor-ui-store';
import { CodeRunContext, type CodeRunRequest } from '@/components/code-run-context';
import { TerminalPanel, parseRunResult, type RunState } from '@/components/terminal-panel';
import { invoke, on } from '@/lib/desktop-bridge';
import { isDesktop } from '@/lib/desktop-env';
const ExportDialog = lazy(() => import('@/components/export-dialog').then((module) => ({ default: module.ExportDialog })));
const DocumentConflictDialog = lazy(() => import('@/components/document-conflict-dialog').then((module) => ({ default: module.DocumentConflictDialog })));
const PdfLivePreview = lazy(() => import('@/components/pdf-live-preview').then((module) => ({ default: module.PdfLivePreview })));
const DocumentDiff = lazy(() => import('@/components/document-diff').then((module) => ({ default: module.DocumentDiff })));
const ChatSidebar = lazy(() => import('@/components/chat-sidebar').then((module) => ({ default: module.ChatSidebar })));

/**
 * The primary Underleaf editing surface: a V2 UnderleafDocument hydrated into
 * a Plate editor. The /new document route renders this page.
 *
 * Provides a modular workspace for writing, PDF preview, and AI assistance,
 * while the application sidebar remains separate and fixed in the shell.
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
  /** Conversation to restore beneath this document. */
  sessionId?: string | null;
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

  return (
    <PlateDndProvider>
      <DocumentEditor key={document.id} document={document} sessionId={props.sessionId} />
    </PlateDndProvider>
  );
}

function DocumentEditor({ document, sessionId }: { document: UseDocumentResult; sessionId?: string | null }) {
  const navigate = useNavigate();
  const editor = useUnderleafEditor({
    value: document.initialContent ?? [{ type: 'p', children: [{ text: '' }] }],
  });
  const { onValueChange, saveNow, saveBarrier, discardPendingChanges } = useDocumentAutosave(editor);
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
  const [workspaceWidth, setWorkspaceWidth] = useWorkspaceWidth();
  const [mobileAppSidebarOpen, setMobileAppSidebarOpen] = useState(false);
  const [showBlocksNav, setShowBlocksNav] = useState(true);
  const [mobileBlocksNavOpen, setMobileBlocksNavOpen] = useState(false);
  const [hoveredSidebar, setHoveredSidebar] = useState<'left' | null>(null);
  const [sourceBlockId, setSourceBlockId] = useState<string | null>(null);
  const workspacePanels = useEditorUIStore((state) => state.workspacePanels);
  const rightPanelOpen = useEditorUIStore((state) => state.rightPanelOpen);
  const setRightPanelOpen = useEditorUIStore((state) => state.setRightPanelOpen);
  const toggleRightPanel = useEditorUIStore((state) => state.toggleRightPanel);
  const addWorkspacePanel = useEditorUIStore((state) => state.addWorkspacePanel);
  const addWorkspaceTab = useEditorUIStore((state) => state.addWorkspaceTab);
  const removeWorkspaceTab = useEditorUIStore((state) => state.removeWorkspaceTab);
  const setActiveWorkspaceTab = useEditorUIStore((state) => state.setActiveWorkspaceTab);
  const saveStatus = useDocumentStore((state) => state.saveStatus);
  const isMutationLocked = useDocumentStore((state) => state.isMutationLocked);
  const commandMenu = useOptionalCommandMenu();
  const [terminalVisible, setTerminalVisible] = useState(false);
  const [runState, setRunState] = useState<RunState | null>(null);
  const runStartingRef = useRef(false);
  const earlyResultsRef = useRef(new Map<string, ReturnType<typeof parseRunResult>>());

  const runCodeBlock = useCallback((request: CodeRunRequest) => {
    if (!isDesktop() || runStartingRef.current || runState?.status === 'running') return;
    runStartingRef.current = true;
    setTerminalVisible(true);
    void invoke<{ run_id: string; command: string }>('run_code_block', { ...request, args: '' })
      .then((result) => {
        runStartingRef.current = false;
        const early = earlyResultsRef.current.get(result.run_id);
        earlyResultsRef.current.delete(result.run_id);
        setRunState({ draftId: request.draftId, blockId: request.blockId, runId: result.run_id, command: result.command, status: early ? 'done' : 'running', result: early ?? undefined });
      })
      .catch(() => { runStartingRef.current = false; setRunState(null); });
  }, [runState?.status]);

  useEffect(() => {
    if (!isDesktop()) return;
    return on('run-result', (payload) => {
      const result = parseRunResult(payload);
      if (!result) return;
      setRunState((current) => {
        if (!current) {
          earlyResultsRef.current.set(result.run_id, result);
          return current;
        }
        return current.runId === result.run_id ? { ...current, status: 'done', result } : current;
      });
    });
  }, []);

  const dismissRun = useCallback(() => {
    const current = runState;
    setRunState(null);
    if (current) void invoke('cleanup_code_block', { draftId: current.draftId, blockId: current.blockId }).catch(() => undefined);
  }, [runState]);

  const insertOutput = useCallback((result: import('@/components/terminal-panel').RunResultPayload) => {
    const text = [result.stdout, result.stderr].filter(Boolean).join('\n');
    if (text) editor.tf.insertNodes({ id: crypto.randomUUID(), type: 'code_block', lang: 'plaintext', children: [{ text }] } as never);
  }, [editor]);
  const insertFigures = useCallback((result: import('@/components/terminal-panel').RunResultPayload) => {
    const nodes = result.artifacts.map((artifact) => ({ id: crypto.randomUUID(), type: 'img', url: artifact.dataUrl, children: [{ text: '' }] }));
    if (nodes.length) editor.tf.insertNodes(nodes as never);
  }, [editor]);

  useEffect(() => {
    enableMetadataUndo(editor);
  }, [editor]);

  const scrollContainerRef = useRef<HTMLDivElement>(null);

  const setScrollContainerRef = useCallback((node: HTMLDivElement | null) => {
    scrollContainerRef.current = node;
    if (node) editor.setOption(DndPlugin, 'scrollerProps', { containerRef: scrollContainerRef });
  }, [editor]);

  const middlePanel = useMemo(() => (
    workspacePanels.find((panel) => panel.id === 'middle') ?? { id: 'middle', tabs: ['agent'] as WorkspaceView[], activeTab: 'agent' as WorkspaceView }
  ), [workspacePanels]);

  const panelForView = useCallback((view: WorkspaceView) => (
    workspacePanels.find((panel) => panel.tabs.includes(view))
  ), [workspacePanels]);

  const showWorkspaceView = useCallback((view: WorkspaceView) => {
    const panel = panelForView(view);
    if (panel) {
      setActiveWorkspaceTab(panel.id, view);
      if (panel.id === 'right-sidebar') setRightPanelOpen(true);
      return;
    }
    const rightPanel = workspacePanels.find((p) => p.id === 'right-sidebar');
    if (rightPanel) {
      addWorkspaceTab(rightPanel.id, view);
      setRightPanelOpen(true);
      return;
    }
    addWorkspacePanel(view);
  }, [addWorkspacePanel, addWorkspaceTab, panelForView, setActiveWorkspaceTab, setRightPanelOpen, workspacePanels]);

  const toggleChatSidebar = useCallback(() => {
    toggleRightPanel();
  }, [toggleRightPanel]);

  const openMobileChatSidebar = useCallback(() => {
    setRightPanelOpen(true);
  }, [setRightPanelOpen]);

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
          if (!useDocumentStore.getState().isMutationLocked) void saveNow({ manualSnapshot: true });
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
          showWorkspaceView('preview');
          break;
        case 'show-agent-tab':
          showWorkspaceView('agent');
          break;
      }
    };
    window.addEventListener('underleaf:menu-action', handleMenuAction);
    return () => window.removeEventListener('underleaf:menu-action', handleMenuAction);
  }, [editor, saveNow, showWorkspaceView]);

  useEffect(() => {
    const handleGlobalShortcuts = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest('input, textarea, [contenteditable="false"]')) return;

      const isMod = event.metaKey || event.ctrlKey;
      const isAlt = event.altKey;
      const isShift = event.shiftKey;
      const key = event.key.toLowerCase();

      if (useDocumentStore.getState().isMutationLocked) {
        if ((isMod && key === 'd') || (((isAlt && isShift) || (isMod && isShift)) && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) || (event.key === 'Enter')) {
          event.preventDefault();
          return;
        }
      }

      // Save / Snapshot: Mod+S
      if (isMod && key === 's' && !isShift && !isAlt) {
        event.preventDefault();
        if (!useDocumentStore.getState().isMutationLocked) {
          void saveNow({ manualSnapshot: true });
        }
        return;
      }

      // Toggle Left Navigation Sidebar: Mod+\ or Mod+B
      if ((isMod && key === '\\' && !isShift && !isAlt) || (isMod && key === 'b' && !isShift && !isAlt)) {
        event.preventDefault();
        setShowAppSidebar((current) => !current);
        return;
      }

      if (isMod && isShift && !isAlt && key === 'e') {
        event.preventDefault();
        showWorkspaceView('editor');
        return;
      }

      if (isMod && isShift && !isAlt && key === 'p') {
        event.preventDefault();
        showWorkspaceView('preview');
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
  }, [editor, showWorkspaceView, toggleChatSidebar]);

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


  const handleEditorPaste = useCallback((event: React.ClipboardEvent<HTMLDivElement>) => {
    void handleMarkdownPaste(event, editor, document.id)
  }, [document.id, editor]);

  const renderWorkspaceView = useCallback((view: WorkspaceView, { active, panelId }: { panelId: string; active: boolean }) => {
    if (view === 'agent') {
      return (
        <Suspense fallback={<WorkspaceLoading label="Loading AI Agent…" />}>
          <ChatSidebar
            editor={editor}
            saveNow={saveNow}
            saveBarrier={saveBarrier}
            open={active}
            contentOnly
            className="min-w-0 flex-1"
            onOpenChange={() => undefined}
            sessionId={sessionId}
            onSessionIdChange={(nextSessionId) => {
              void navigate({
                to: '/new',
                search: (previous) => ({ ...previous, session: nextSessionId ?? undefined }),
                replace: true,
              });
            }}
          />
        </Suspense>
      );
    }

    if (view === 'editor') {
      return (
        <DocumentEditorCanvas
          editor={editor}
          scrollContainerRef={scrollContainerRef}
          setScrollContainerRef={setScrollContainerRef}
          showBlocksNav={panelId === 'middle' && showBlocksNav}
          onEditorPaste={handleEditorPaste}
          isMutationLocked={isMutationLocked}
        />
      );
    }

    if (view === 'preview') {
      return (
        <Suspense fallback={<WorkspaceLoading label="Loading PDF preview…" />}>
          <PdfLivePreview editor={editor} active={active} className="bg-transparent" sidebarSurface={panelId === 'right-sidebar'} />
        </Suspense>
      );
    }

    if (view === 'diff') {
      return (
        <Suspense fallback={<WorkspaceLoading label="Loading document diff…" />}>
          <DocumentDiff editor={editor} documentId={document.id} filePath={document.filePath} active={active} />
        </Suspense>
      );
    }

    return null;
  }, [document.filePath, document.id, editor, handleEditorPaste, isMutationLocked, navigate, saveBarrier, saveNow, sessionId, showBlocksNav]);

  return (
    <CodeRunContext.Provider value={runCodeBlock}>
    <TooltipProvider>
      <div className="flex flex-col h-dvh overflow-hidden select-text bg-[#F5F5F5] dark:bg-card mac:bg-transparent mac:dark:bg-transparent">
        <div className="flex flex-1 min-h-0 relative">
          {!showAppSidebar && (
            <div
              aria-hidden="true"
              onMouseEnter={() => setHoveredSidebar('left')}
              className="fixed inset-y-0 left-0 z-40 hidden w-3 md:block"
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
              "hidden md:mt-1 md:flex flex-col shrink-0 bg-[#F5F5F5] dark:bg-background mac:bg-transparent mac:dark:bg-transparent mac:border-r mac:border-border/60 transition-opacity duration-200 ease-in-out overflow-hidden z-10 relative",
              hoveredSidebar === 'left' && !showAppSidebar && "fixed inset-y-0 left-0 z-50 md:mt-0 shadow-xl",
              showAppSidebar || hoveredSidebar === 'left' ? "opacity-100 pointer-events-auto" : "w-0 opacity-0 pointer-events-none"
            )}
          >
            {(showAppSidebar || hoveredSidebar === 'left') && (
              <AppSidebar
                activeDraftId={document.id}
                activeChatId={sessionId}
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
                  activeChatId={sessionId}
                  onClose={() => setMobileAppSidebarOpen(false)}
                />
              )}
            </SheetContent>
          </Sheet>

          {/* Flat document workspace canvas */}
          <main
            className={cn(
              "flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden relative bg-background dark:bg-background",
              "transition-[margin-left] duration-200 ease-in-out"
            )}
          >
            <Plate editor={editor} readOnly={isMutationLocked} onValueChange={onValueChange}>
                <DocumentEditorCommands
                  editor={editor}
                  showBlocksNav={showBlocksNav}
                  hasPreview={Boolean(panelForView('preview'))}
                  hasAgent={Boolean(panelForView('agent'))}
                  showAppSidebar={showAppSidebar}
                  onToggleBlocksNav={() => setShowBlocksNav((current) => !current)}
                  onToggleChatSidebar={toggleChatSidebar}
                  onOpenPreview={() => showWorkspaceView('preview')}
                  onToggleAppSidebar={() => setShowAppSidebar((current) => !current)}
                />
                <DocumentEditorHeader
                  showChatSidebar={rightPanelOpen}
                  onToggleChatSidebar={toggleChatSidebar}
                  onOpenMobileChatSidebar={openMobileChatSidebar}
                  onOpenMobileBlocksNav={() => setMobileBlocksNavOpen(true)}
                  showAppSidebar={showAppSidebar}
                  onToggleAppSidebar={() => setShowAppSidebar((s) => !s)}
                  onOpenMobileAppSidebar={() => setMobileAppSidebarOpen(true)}
                  onOpenCommandMenu={() => !isMutationLocked && commandMenu?.setOpen(true)}
                  onOpenExportDialog={() => setExportOpen(true)}
                  documentSettingsOpen={documentSettingsOpen && !isMutationLocked}
                  onDocumentSettingsOpenChange={(open) => !isMutationLocked && setDocumentSettingsOpen(open)}
                />
                <div className="flex flex-1 min-h-0 relative overflow-hidden">
                  <WorkspacePanelView
                    panel={middlePanel}
                    allPanels={workspacePanels}
                    onAddTab={addWorkspaceTab}
                    onRemoveTab={removeWorkspaceTab}
                    onActiveTabChange={setActiveWorkspaceTab}
                    renderView={renderWorkspaceView}
                    className="flex-1 min-w-0"
                  />
                  <DocumentWorkspace
                    open={rightPanelOpen}
                    onClose={() => setRightPanelOpen(false)}
                    panels={workspacePanels}
                    onAddTab={addWorkspaceTab}
                    onRemoveTab={removeWorkspaceTab}
                    onActiveTabChange={setActiveWorkspaceTab}
                    width={workspaceWidth}
                    onWidthChange={setWorkspaceWidth}
                    renderView={renderWorkspaceView}
                  />
                </div>
            </Plate>
          </main>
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
                  useDocumentStore.getState().setSaveStatus('idle');
                }
              }}
              onReloadRemote={handleReloadRemote}
            />
          </Suspense>
        )}
        <TerminalPanel
          visible={terminalVisible}
          onClose={() => { if (runState?.status === 'running') void invoke('kill_code_run').catch(() => undefined); else dismissRun(); setTerminalVisible(false); }}
          runState={runState}
          onKillRun={() => { void invoke('kill_code_run').catch(() => undefined) }}
          onInsertOutput={insertOutput}
          onInsertFigures={insertFigures}
          onDismissResult={dismissRun}
        />
      </div>
    </TooltipProvider>
    </CodeRunContext.Provider>
  );
}

function DocumentEditorCommands({
  editor,
  showBlocksNav,
  hasPreview,
  hasAgent,
  showAppSidebar,
  onToggleBlocksNav,
  onToggleChatSidebar,
  onOpenPreview,
  onToggleAppSidebar,
}: {
  editor: ReturnType<typeof useUnderleafEditor>;
  showBlocksNav: boolean;
  hasPreview: boolean;
  hasAgent: boolean;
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
      description: hasPreview ? 'Focus the PDF preview panel' : 'Add a PDF preview panel',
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
      description: `${hasAgent ? 'Hide' : 'Show'} the AI agent workspace panel`,
      onSelect: onToggleChatSidebar,
    },
    ...(onToggleAppSidebar ? [{
      ...EDITOR_ACTIONS.toggleAppSidebar,
      keywords: [...EDITOR_ACTIONS.toggleAppSidebar.keywords],
      description: `${showAppSidebar ? 'Hide' : 'Show'} the navigation sidebar`,
      onSelect: onToggleAppSidebar,
    }] : []),
  ], [editor, hasAgent, hasPreview, onOpenPreview, onToggleAppSidebar, onToggleBlocksNav, onToggleChatSidebar, selectedBlockIds, showAppSidebar, showBlocksNav]);

  useRegisterCommands('Editor', commands);
  return null;
}

function WorkspaceLoading({ label }: { label: string }) {
  return (
    <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
      <SpinnerGapIcon className="mr-2 size-4 animate-spin text-primary" />
      {label}
    </div>
  );
}

function DocumentEditorCanvas({
  editor,
  scrollContainerRef,
  setScrollContainerRef,
  showBlocksNav,
  onEditorPaste,
  isMutationLocked,
}: {
  editor: ReturnType<typeof useUnderleafEditor>;
  scrollContainerRef: React.RefObject<HTMLDivElement | null>;
  setScrollContainerRef: (node: HTMLDivElement | null) => void;
  showBlocksNav: boolean;
  onEditorPaste: (event: React.ClipboardEvent<HTMLDivElement>) => void;
  isMutationLocked?: boolean;
}) {
  return (
    <div
      ref={setScrollContainerRef}
      className="absolute inset-0 overflow-x-hidden overflow-y-auto bg-[#F5F5F5] dark:bg-background selection:bg-brand/25 motion-reduce:scroll-auto"
    >
      <div className="relative mx-auto flex w-full justify-center px-3">
        {showBlocksNav && <div className="hidden w-24 shrink-0 pointer-events-none xl:block" />}

        <main className="w-full min-w-0 px-2 py-5 sm:px-3 sm:py-6">
          <EditorContainer
            className={cn("editor-surface min-h-[500px]", isMutationLocked && "opacity-60 pointer-events-none")}
            onPasteCapture={(e) => {
              if (isMutationLocked) { e.preventDefault(); e.stopPropagation(); return; }
              onEditorPaste(e);
            }}
          >
            <Editor variant="default" disabled={isMutationLocked} readOnly={isMutationLocked} placeholder="Start writing, or type '/' for commands…" spellCheck />
          </EditorContainer>
        </main>

        {showBlocksNav && (
          <aside
            className="sticky top-8 hidden w-24 shrink-0 self-start translate-x-32 pt-12 pb-8 pl-4 pr-0 xl:block"
            aria-label="Blocks navigation"
          >
            <EditorBlocksNav editor={editor} minItems={3} scrollContainerRef={scrollContainerRef} />
          </aside>
        )}
      </div>
    </div>
  );
}
