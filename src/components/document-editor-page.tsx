'use client';

import { useBlockAnchor } from '@/editor/use-block-anchor';
import { CompactDocumentWorkspace, useCompactWorkspace } from '@/components/compact-document-workspace';
import { reloadRemoteDocument } from '@/editor/document/reload-remote-document';

import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';

import { Plate } from 'platejs/react';
import { DndPlugin } from '@platejs/dnd';
import { SpinnerGapIcon } from '@phosphor-icons/react';

import { TooltipProvider } from '@/components/ui/plate/tooltip';
import { Button } from '@/components/ui/button';
import { DocumentEditorHeader } from '@/components/document-editor-header';
import { EditorBlocksNav } from '@/components/editor-blocks-nav';
import { BlocksPanel } from '@/features/document-workspace/blocks-panel';
import { useUnderleafEditor } from '@/editor/create-editor';
import { PlateDndProvider } from '@/components/editor/plugins/dnd-kit';
import { DocumentEditorCanvas } from '@/components/document-editor-canvas';
import { captureMarkdownPaste } from '@/editor/markdown-paste-capture';
import {
  useDocument,
  useDocumentAutosave,
  type UseDocumentResult,
} from '@/editor/document/use-document';
import { cn } from '@/lib/utils';
import { isDocumentEditingLocked, useDocumentStore } from '@/editor/document/store';
import { enableMetadataUndo } from '@/editor/document/apply-agent-snapshot';
import { markPerformance } from '@/lib/performance';
import { useOptionalCommandMenu } from '@/components/command-menu-context';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { DocumentWorkspace, LeftDocumentWorkspace, WorkspacePanelView } from '@/components/document-workspace';
import type { WorkspaceView } from '@/lib/editor-ui-store';
import { DocumentWorkspaceProvider, useDocumentWorkspace } from '@/features/document-workspace/workspace-provider';
import { CodeRunContext, type CodeRunRequest } from '@/components/code-run-context';
import { parseRunResult, type RunState } from '@/features/terminal/run-result';
import { LazyTerminalPanel as TerminalPanel } from '@/features/terminal/lazy-terminal-panel';
import { desktop } from '@/lib/desktop-bridge';
import { isDesktop } from '@/lib/desktop-env';
import { DocumentEditorCommands } from '@/features/document-workspace/document-editor-commands';
import { useEditorPlatformCommands } from '@/features/document-workspace/use-editor-platform-commands';
import { canUseLocalAgentConnection, getTopLevelModelContext } from '@/features/site-tools/model-context';
const LiveDocumentTools = lazy(() => import('@/features/site-tools/live-document-tools').then((module) => ({ default: module.LiveDocumentTools })));
const ExportDialog = lazy(() => import('@/features/exports/export-dialog').then((module) => ({ default: module.ExportDialog })));
const VersionHistoryDialog = lazy(() => import('@/components/version-history-dialog').then((module) => ({ default: module.VersionHistoryDialog })));
const DocumentConflictDialog = lazy(() => import('@/components/document-conflict-dialog').then((module) => ({ default: module.DocumentConflictDialog })));
const DocumentAvailabilityNotice = lazy(() => import('@/components/document-availability-notice').then((module) => ({ default: module.DocumentAvailabilityNotice })));
const PdfLivePreview = lazy(() => import('@/components/pdf-live-preview').then((module) => ({ default: module.PdfLivePreview })));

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

  return (
    <PlateDndProvider>
      <DocumentEditor key={document.id} document={document} onDraftIdChange={props.onDraftIdChange} />
    </PlateDndProvider>
  );
}

function DocumentEditor({ document, onDraftIdChange }: { document: UseDocumentResult; onDraftIdChange?: (draftId: string) => void }) {
  return (
    <DocumentWorkspaceProvider>
      <DocumentEditorSurface document={document} onDraftIdChange={onDraftIdChange} />
    </DocumentWorkspaceProvider>
  );
}

function DocumentEditorSurface({ document, onDraftIdChange }: { document: UseDocumentResult; onDraftIdChange?: (draftId: string) => void }) {
  const navigate = useNavigate();
  const editor = useUnderleafEditor({
    value: document.initialContent ?? [{ type: 'p', children: [{ text: '' }] }],
  });
  const { onValueChange, saveNow, saveBarrier, discardPendingChanges } = useDocumentAutosave(editor);
  const [exportOpen, setExportOpen] = useState(false);
  const [versionHistoryOpen, setVersionHistoryOpen] = useState(false);
  const [documentSettingsOpen, setDocumentSettingsOpen] = useState(false);
  const {
    leftPanelOpen,
    setLeftPanelOpen,
    toggleLeftPanel,
    leftWorkspaceWidth,
    setLeftWorkspaceWidth,
    workspaceWidth,
    setWorkspaceWidth,
    workspacePanels,
    rightPanelOpen,
    setRightPanelOpen,
    toggleRightPanel,
    addWorkspaceTab,
    removeWorkspaceTab,
    setActiveWorkspaceTab,
    middlePanel,
    panelForView,
    showWorkspaceView: showPanelView,
  } = useDocumentWorkspace();
  const compact = useCompactWorkspace();
  const [compactView, setCompactView] = useState<WorkspaceView>('editor');
  const showWorkspaceView = useCallback((view: WorkspaceView) => {
    setCompactView(view);
    showPanelView(view);
  }, [showPanelView]);
  useBlockAnchor(document.id);
  const [showBlocksNav, setShowBlocksNav] = useState(true);
  const [mobileBlocksNavOpen, setMobileBlocksNavOpen] = useState(false);
  const saveStatus = useDocumentStore((state) => state.saveStatus);
  const isMutationLocked = useDocumentStore(isDocumentEditingLocked);
  const remoteAvailability = useDocumentStore((state) => state.remoteAvailability);
  const commandMenu = useOptionalCommandMenu();
  const [terminalVisible, setTerminalVisible] = useState(false);
  const [runState, setRunState] = useState<RunState | null>(null);
  const runStartingRef = useRef(false);
  const earlyResultsRef = useRef(new Map<string, ReturnType<typeof parseRunResult>>());

  const runCodeBlock = useCallback((request: CodeRunRequest) => {
    if (!isDesktop() || runStartingRef.current || runState?.status === 'running') return;
    runStartingRef.current = true;
    setTerminalVisible(true);
    void desktop.code.run({ ...request, args: '' })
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
    return desktop.events.onRunResult((payload) => {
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
    if (current) void desktop.code.cleanup(current.draftId, current.blockId).catch(() => undefined);
  }, [runState]);

  const insertOutput = useCallback((result: import('@/features/terminal/run-result').RunResultPayload) => {
    const text = [result.stdout, result.stderr].filter(Boolean).join('\n');
    if (text) editor.tf.insertNodes({ id: crypto.randomUUID(), type: 'code_block', lang: 'plaintext', children: [{ text }] });
  }, [editor]);
  const insertFigures = useCallback((result: import('@/features/terminal/run-result').RunResultPayload) => {
    const nodes = result.artifacts.map((artifact) => ({ id: crypto.randomUUID(), type: 'img', url: artifact.dataUrl, children: [{ text: '' }] }));
    if (nodes.length) editor.tf.insertNodes(nodes);
  }, [editor]);

  useEffect(() => {
    enableMetadataUndo(editor);
  }, [editor]);

  const scrollContainerRef = useRef<HTMLDivElement>(null);

  const setScrollContainerRef = useCallback((node: HTMLDivElement | null) => {
    scrollContainerRef.current = node;
    if (node) editor.setOption(DndPlugin, 'scrollerProps', { containerRef: scrollContainerRef });
  }, [editor]);

  useEffect(() => {
    markPerformance('underleaf.editor-ready', { nodeCount: editor.children.length });
  }, [editor]);
  const commandBus = useEditorPlatformCommands({ editor, saveNow, showWorkspaceView, setExportOpen, setVersionHistoryOpen, setShowBlocksNav, toggleLeftPanel });

  const handleReloadRemote = useCallback((remote: import('@/editor/document/schema').UnderleafDocument, version: number) => {
    discardPendingChanges();
    reloadRemoteDocument(editor, remote, version);
  }, [discardPendingChanges, editor]);

  const handleUnavailableCopySaved = useCallback((draftId: string) => {
    if (onDraftIdChange) {
      onDraftIdChange(draftId);
      return;
    }
    void navigate({
      to: '/new',
      search: (previous) => ({ ...previous, draft: draftId, isNew: undefined, template: undefined }),
      replace: true,
    });
  }, [navigate, onDraftIdChange]);

  const handleLeaveUnavailableDocument = useCallback(async () => {
    const { discardUnavailableDocumentAndNavigate } = await import('@/editor/document/recover-unavailable-document');
    await discardUnavailableDocumentAndNavigate({
      documentId: document.id,
      discardPendingChanges,
      navigateHome: () => navigate({ to: '/home' }),
    });
  }, [discardPendingChanges, document.id, navigate]);


  const handleEditorPaste = useCallback((event: React.ClipboardEvent<HTMLDivElement>) => {
    void captureMarkdownPaste(event, editor, document.id)
  }, [document.id, editor]);

  const renderWorkspaceView = useCallback((view: WorkspaceView, { active, panelId }: { panelId: string; active: boolean }) => {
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
          <PdfLivePreview editor={editor} active={active} onShowEditor={() => showWorkspaceView('editor')} className="bg-transparent" sidebarSurface={panelId === 'right-sidebar'} />
        </Suspense>
      );
    }

    if (view === 'blocks') {
      return (
        <BlocksPanel
          editor={editor}
          active={active}
          isMutationLocked={isMutationLocked}
        />
      );
    }

    return null;
  }, [document.filePath, document.id, editor, handleEditorPaste, isMutationLocked, showBlocksNav]);

  return (
    <CodeRunContext.Provider value={runCodeBlock}>
    <TooltipProvider>
      <div className="flex h-dvh overflow-hidden select-text bg-muted dark:bg-card mac:bg-transparent mac:dark:bg-transparent">
        {/* Flat document workspace canvas */}
        <main
          className={cn(
            "flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden relative bg-background dark:bg-background"
          )}
        >
          <Plate editor={editor} readOnly={isMutationLocked} onValueChange={onValueChange}>
              <DocumentEditorCommands
                editor={editor}
                commandBus={commandBus}
                showBlocksNav={showBlocksNav}
                hasPreview={Boolean(panelForView('preview'))}
                showLeftPanel={leftPanelOpen}
                onToggleBlocksNav={() => setShowBlocksNav((current) => !current)}
                onOpenPreview={() => showWorkspaceView('preview')}
                onOpenBlocks={() => showWorkspaceView('blocks')}
                onToggleLeftPanel={toggleLeftPanel}
              />
              <DocumentEditorHeader
                showRightPanel={rightPanelOpen}
                onToggleRightPanel={toggleRightPanel}
                onOpenMobileBlocksNav={() => setMobileBlocksNavOpen(true)}
                showLeftPanel={leftPanelOpen}
                onToggleLeftPanel={toggleLeftPanel}
                onOpenCommandMenu={() => !isMutationLocked && commandMenu?.setOpen(true)}
                onOpenExportDialog={() => setExportOpen(true)}
                onOpenVersionHistory={() => !isMutationLocked && setVersionHistoryOpen(true)}
                documentSettingsOpen={documentSettingsOpen && !isMutationLocked}
                onDocumentSettingsOpenChange={(open) => !isMutationLocked && setDocumentSettingsOpen(open)}
              />
              {remoteAvailability !== 'available' && <Suspense fallback={<div role="status" className="border-b px-4 py-2 text-sm">Loading recovery options…</div>}><DocumentAvailabilityNotice
                onExport={() => setExportOpen(true)}
                onSaveCopy={handleUnavailableCopySaved}
                onLeave={handleLeaveUnavailableDocument}
              /></Suspense>}
              <div className="flex flex-1 min-h-0 relative overflow-hidden bg-muted dark:bg-background">
                {compact ? <CompactDocumentWorkspace
                  panels={workspacePanels} active={compactView} onSelect={showWorkspaceView}
                  onAddTab={(_, view) => showWorkspaceView(view)}
                  onRemoveTab={(_, view) => {
                    const panel = panelForView(view);
                    if (panel) removeWorkspaceTab(panel.id, view);
                  }}
                  renderView={renderWorkspaceView}
                /> : <>
                <LeftDocumentWorkspace
                  open={leftPanelOpen}
                  onClose={() => setLeftPanelOpen(false)}
                  panels={workspacePanels}
                  onAddTab={addWorkspaceTab}
                  onRemoveTab={removeWorkspaceTab}
                  onActiveTabChange={setActiveWorkspaceTab}
                  width={leftWorkspaceWidth}
                  onWidthChange={setLeftWorkspaceWidth}
                  renderView={renderWorkspaceView}
                />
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
                </>}
              </div>
          </Plate>
        </main>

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
        {versionHistoryOpen && (
          <Suspense fallback={null}>
            <VersionHistoryDialog
              editor={editor}
              documentId={document.id}
              open={versionHistoryOpen}
              onOpenChange={setVersionHistoryOpen}
            />
          </Suspense>
        )}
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
        {saveStatus === 'conflict' && remoteAvailability === 'available' && (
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
              onForkDraftIdChange={onDraftIdChange}
            />
          </Suspense>
        )}
        <TerminalPanel
          visible={terminalVisible}
          onClose={() => { if (runState?.status === 'running') void desktop.code.kill().catch(() => undefined); else dismissRun(); setTerminalVisible(false); }}
          runState={runState}
          onKillRun={() => { void desktop.code.kill().catch(() => undefined) }}
          onInsertOutput={insertOutput}
          onInsertFigures={insertFigures}
          onDismissResult={dismissRun}
        />
        {(getTopLevelModelContext() || canUseLocalAgentConnection()) && (
          <Suspense fallback={null}>
            <LiveDocumentTools editor={editor} documentId={document.id} saveBarrier={saveBarrier} />
          </Suspense>
        )}
      </div>
    </TooltipProvider>
    </CodeRunContext.Provider>
  );
}

function WorkspaceLoading({ label }: { label: string }) {
  return (
    <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
      <SpinnerGapIcon className="mr-2 size-4 animate-spin text-primary" />
      {label}
    </div>
  );
}
