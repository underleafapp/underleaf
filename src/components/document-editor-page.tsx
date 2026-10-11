'use client';

import { useBlockAnchor } from '@/editor/use-block-anchor';
import { CompactDocumentWorkspace, useCompactWorkspace } from '@/components/compact-document-workspace';
import { reloadRemoteDocument } from '@/editor/document/reload-remote-document';

import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { createPortal } from 'react-dom';

import { Plate, useEditorSelector } from 'platejs/react';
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
import { BlockSelectionPlugin } from '@platejs/selection/react';
import {
  useDocument,
  useDocumentAutosave,
  type UseDocumentResult,
} from '@/editor/document/use-document';
import { cn } from '@/lib/utils';
import { useDocumentStore } from '@/editor/document/store';
import { enableMetadataUndo } from '@/editor/document/apply-agent-snapshot';
import { markPerformance } from '@/lib/performance';
import { useOptionalCommandMenu, useRegisterCommands, type Command } from '@/components/command-menu-context';
import { EDITOR_ACTIONS } from '@/editor/action-registry';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { moveSelectedBlocks } from '@/components/editor/transforms';
import { DocumentWorkspace, LeftDocumentWorkspace, WorkspacePanelView } from '@/components/document-workspace';
import type { WorkspaceView } from '@/lib/editor-ui-store';
import { DocumentWorkspaceProvider, useDocumentWorkspace } from '@/features/document-workspace/workspace-provider';
import { CodeRunContext, type CodeRunRequest } from '@/components/code-run-context';
import { parseRunResult, type RunState } from '@/features/terminal/run-result';
import { LazyTerminalPanel as TerminalPanel } from '@/features/terminal/lazy-terminal-panel';
import { desktop } from '@/lib/desktop-bridge';
import { isDesktop } from '@/lib/desktop-env';
import { createCommandBus, PLATFORM_COMMAND_IDS, type CommandBus } from '@/features/commands/command-bus';
import { installKeyboardCommandAdapter, type KeyboardCommandBinding } from '@/features/commands/keyboard-adapter';
import { installMenuCommandAdapter } from '@/features/commands/menu-adapter';
import { createEditorDocumentToolPort } from '@/features/site-tools/editor-port';
import { LiveDocumentToolsPanel } from '@/features/site-tools/live-document-tools-panel';
import { useLiveDocumentTools } from '@/features/site-tools/use-live-document-tools';
const ExportDialog = lazy(() => import('@/features/exports/export-dialog').then((module) => ({ default: module.ExportDialog })));
const DocumentConflictDialog = lazy(() => import('@/components/document-conflict-dialog').then((module) => ({ default: module.DocumentConflictDialog })));
const PdfLivePreview = lazy(() => import('@/components/pdf-live-preview').then((module) => ({ default: module.PdfLivePreview })));
const DocumentDiff = lazy(() => import('@/features/document-diff/document-diff').then((module) => ({ default: module.DocumentDiff })));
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
  /** One-shot creation hint used by desktop's temporary draft ids. */
  isNew?: boolean;
  /** Conversation to restore beneath this document. */
  sessionId?: string | null;
  /** Called when persistence resolves a temporary/native draft id. */
  onDraftIdChange?: (draftId: string) => void;
}

type AgentPopupAnchor = { left: number; top: number; right: number; bottom: number };
type AgentPopupRequest = { id: string; blockIds: string[]; anchor?: AgentPopupAnchor };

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
      <DocumentEditor key={document.id} document={document} sessionId={props.sessionId} onDraftIdChange={props.onDraftIdChange} />
    </PlateDndProvider>
  );
}

function DocumentEditor({ document, sessionId, onDraftIdChange }: { document: UseDocumentResult; sessionId?: string | null; onDraftIdChange?: (draftId: string) => void }) {
  return (
    <DocumentWorkspaceProvider>
      <DocumentEditorSurface document={document} sessionId={sessionId} onDraftIdChange={onDraftIdChange} />
    </DocumentWorkspaceProvider>
  );
}

function DocumentEditorSurface({ document, sessionId, onDraftIdChange }: { document: UseDocumentResult; sessionId?: string | null; onDraftIdChange?: (draftId: string) => void }) {
  const navigate = useNavigate();
  const editor = useUnderleafEditor({
    value: document.initialContent ?? [{ type: 'p', children: [{ text: '' }] }],
  });
  const { onValueChange, saveNow, saveBarrier, discardPendingChanges } = useDocumentAutosave(editor);
  const createLiveToolPort = useCallback((canEdit: () => boolean) => createEditorDocumentToolPort({
    editor,
    documentId: document.id,
    saveBarrier,
    canEdit,
  }), [document.id, editor, saveBarrier]);
  const liveDocumentTools = useLiveDocumentTools(document.id, createLiveToolPort);
  const [exportOpen, setExportOpen] = useState(false);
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
  const isMutationLocked = useDocumentStore((state) => state.isMutationLocked);
  const commandMenu = useOptionalCommandMenu();
  const [terminalVisible, setTerminalVisible] = useState(false);
  const [runState, setRunState] = useState<RunState | null>(null);
  const [agentPopupRequest, setAgentPopupRequest] = useState<AgentPopupRequest | null>(null);
  const [agentPopupPosition, setAgentPopupPosition] = useState<{ left: number; top: number } | null>(null);
  const agentPopupRef = useRef<HTMLDivElement>(null);
  const runStartingRef = useRef(false);
  const earlyResultsRef = useRef(new Map<string, ReturnType<typeof parseRunResult>>());
  const commandBus = useMemo(() => createCommandBus(), []);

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

  const toggleChatSidebar = useCallback(() => {
    toggleRightPanel();
  }, [toggleRightPanel]);

  const openMobileChatSidebar = useCallback(() => {
    setRightPanelOpen(true);
  }, [setRightPanelOpen]);

  useEffect(() => {
    const handleAskAgent = (event: Event) => {
      const detail = (event as CustomEvent<{ blockIds?: unknown; anchor?: unknown }>).detail;
      const blockIds = Array.isArray(detail?.blockIds)
        ? detail.blockIds.filter((id): id is string => typeof id === 'string' && id.length > 0)
        : [];
      if (blockIds.length === 0) return;

      const rawAnchor = detail?.anchor;
      const candidate = typeof rawAnchor === 'object' && rawAnchor !== null
        ? rawAnchor as Partial<AgentPopupAnchor>
        : undefined;
      const anchor = candidate && [candidate.left, candidate.top, candidate.right, candidate.bottom]
        .every((value) => typeof value === 'number' && Number.isFinite(value))
        ? {
            left: candidate.left as number,
            top: candidate.top as number,
            right: candidate.right as number,
            bottom: candidate.bottom as number,
          }
        : undefined;

      setAgentPopupPosition(null);
      setAgentPopupRequest({
        id: crypto.randomUUID(),
        blockIds: [...new Set(blockIds)],
        anchor,
      });
    };

    window.addEventListener('underleaf:ask-agent', handleAskAgent);
    return () => window.removeEventListener('underleaf:ask-agent', handleAskAgent);
  }, []);

  const updateAgentPopupPosition = useCallback(() => {
    const popup = agentPopupRef.current;
    if (!popup || !agentPopupRequest) return;

    const rect = popup.getBoundingClientRect();
    const margin = 12;
    const anchor = agentPopupRequest.anchor;
    const leftOfAnchor = anchor ? anchor.left - rect.width - margin : window.innerWidth - rect.width - margin;
    const rightOfAnchor = anchor ? anchor.right + margin : leftOfAnchor;
    const preferredLeft = rightOfAnchor + rect.width <= window.innerWidth - margin
      ? rightOfAnchor
      : leftOfAnchor;
    const left = Math.max(margin, Math.min(preferredLeft, window.innerWidth - rect.width - margin));
    const preferredTop = anchor?.top ?? window.innerHeight - rect.height - margin;
    const top = Math.max(margin, Math.min(preferredTop, window.innerHeight - rect.height - margin));

    setAgentPopupPosition((current) => current?.left === left && current.top === top ? current : { left, top });
  }, [agentPopupRequest]);

  useLayoutEffect(() => {
    if (!agentPopupRequest) {
      setAgentPopupPosition(null);
      return;
    }

    updateAgentPopupPosition();
    window.addEventListener('resize', updateAgentPopupPosition);
    return () => window.removeEventListener('resize', updateAgentPopupPosition);
  }, [agentPopupRequest, updateAgentPopupPosition]);

  useEffect(() => {
    if (!agentPopupRequest) return;

    const handlePointerDown = (event: PointerEvent) => {
      if (!agentPopupRef.current?.contains(event.target as Node)) setAgentPopupRequest(null);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      setAgentPopupRequest(null);
    };

    globalThis.document.addEventListener('pointerdown', handlePointerDown);
    globalThis.document.addEventListener('keydown', handleKeyDown);
    return () => {
      globalThis.document.removeEventListener('pointerdown', handlePointerDown);
      globalThis.document.removeEventListener('keydown', handleKeyDown);
    };
  }, [agentPopupRequest]);

  useEffect(() => {
    markPerformance('underleaf.editor-ready', { nodeCount: editor.children.length });
  }, [editor]);
  useEffect(() => {
    const isLocked = () => useDocumentStore.getState().isMutationLocked;
    const registrations = [
      commandBus.register({
        id: PLATFORM_COMMAND_IDS.save,
        execute: () => {
          if (!isLocked()) void saveNow({ manualSnapshot: true });
          return true;
        },
      }),
      commandBus.register({ id: PLATFORM_COMMAND_IDS.undo, execute: () => { editor.undo(); return true; } }),
      commandBus.register({ id: PLATFORM_COMMAND_IDS.redo, execute: () => { editor.redo(); return true; } }),
      commandBus.register({ id: PLATFORM_COMMAND_IDS.exportPdf, execute: () => { setExportOpen(true); return true; } }),
      commandBus.register({ id: PLATFORM_COMMAND_IDS.togglePreview, execute: () => { showWorkspaceView('preview'); return true; } }),
      commandBus.register({ id: PLATFORM_COMMAND_IDS.showAgent, execute: () => { showWorkspaceView('agent'); return true; } }),
      commandBus.register({ id: EDITOR_ACTIONS.focusEditor.id, execute: () => { editor.tf.focus(); return true; } }),
      commandBus.register({ id: EDITOR_ACTIONS.showEditor.id, execute: () => { showWorkspaceView('editor'); return true; } }),
      commandBus.register({ id: EDITOR_ACTIONS.showBlocksPanel.id, execute: () => { showWorkspaceView('blocks'); return true; } }),
      commandBus.register({ id: EDITOR_ACTIONS.toggleBlocksOutline.id, execute: () => { setShowBlocksNav((current) => !current); return true; } }),
      commandBus.register({ id: EDITOR_ACTIONS.toggleLeftPanel.id, execute: () => { toggleLeftPanel(); return true; } }),
      commandBus.register({ id: EDITOR_ACTIONS.toggleChatSidebar.id, execute: () => { toggleChatSidebar(); return true; } }),
      commandBus.register({
        id: EDITOR_ACTIONS.duplicateBlocks.id,
        execute: () => {
          if (isLocked()) return true;
          const selection = editor.getApi(BlockSelectionPlugin).blockSelection;
          if (selection.getNodes({ sort: true }).length === 0) return false;
          editor.getTransforms(BlockSelectionPlugin).blockSelection.duplicate();
          editor.tf.focus();
          return true;
        },
      }),
      commandBus.register({ id: EDITOR_ACTIONS.moveBlockUp.id, execute: () => { if (!isLocked()) moveSelectedBlocks(editor, 'up'); return true; } }),
      commandBus.register({ id: EDITOR_ACTIONS.moveBlockDown.id, execute: () => { if (!isLocked()) moveSelectedBlocks(editor, 'down'); return true; } }),
      commandBus.register({
        id: 'editor.select-current-block',
        execute: () => {
          if (isLocked()) return true;
          const blockSelection = editor.getApi(BlockSelectionPlugin).blockSelection;
          if (blockSelection.getNodes({ sort: true }).length > 0 || !editor.selection) return false;
          const topLevelIndex = editor.selection.anchor.path[0];
          const activeNode = editor.children[topLevelIndex] as { id?: string } | undefined;
          if (!activeNode?.id) return false;
          blockSelection.set(activeNode.id);
          return true;
        },
      }),
      commandBus.register({
        id: 'editor.edit-selected-block',
        execute: () => {
          if (isLocked()) return true;
          const blockSelection = editor.getApi(BlockSelectionPlugin).blockSelection;
          const selectedNodes = blockSelection.getNodes({ sort: true });
          if (selectedNodes.length === 0) return false;
          const firstPath = selectedNodes[0][1];
          blockSelection.unselect();
          const startPoint = editor.api.start(firstPath);
          if (startPoint) editor.tf.select(startPoint);
          editor.tf.focus();
          return true;
        },
      }),
    ];
    return () => registrations.forEach((dispose) => dispose());
  }, [commandBus, editor, saveNow, showWorkspaceView, toggleChatSidebar, toggleLeftPanel]);

  const keyboardBindings = useMemo<KeyboardCommandBinding[]>(() => [
    { id: PLATFORM_COMMAND_IDS.save, key: 's', mod: true, alt: false, shift: false },
    { id: EDITOR_ACTIONS.toggleLeftPanel.id, key: '\\', mod: true, alt: false, shift: false },
    { id: EDITOR_ACTIONS.showEditor.id, key: 'e', mod: true, alt: false, shift: true },
    { id: PLATFORM_COMMAND_IDS.togglePreview, key: 'p', mod: true, alt: false, shift: true },
    { id: EDITOR_ACTIONS.showBlocksPanel.id, key: 'b', mod: true, alt: false, shift: true },
    { id: EDITOR_ACTIONS.duplicateBlocks.id, key: 'd', mod: true, alt: false, shift: false },
    { id: EDITOR_ACTIONS.moveBlockUp.id, key: 'ArrowUp', mod: true, alt: false, shift: true },
    { id: EDITOR_ACTIONS.moveBlockDown.id, key: 'ArrowDown', mod: true, alt: false, shift: true },
    { id: EDITOR_ACTIONS.moveBlockUp.id, key: 'ArrowUp', mod: false, alt: true, shift: true },
    { id: EDITOR_ACTIONS.moveBlockDown.id, key: 'ArrowDown', mod: false, alt: true, shift: true },
    { id: EDITOR_ACTIONS.moveBlockUp.id, key: 'ArrowUp', mod: true, alt: true, shift: true },
    { id: EDITOR_ACTIONS.moveBlockDown.id, key: 'ArrowDown', mod: true, alt: true, shift: true },
    { id: EDITOR_ACTIONS.toggleChatSidebar.id, key: 'j', mod: true, alt: false, shift: false },
    { id: EDITOR_ACTIONS.toggleChatSidebar.id, key: 'a', mod: true, alt: false, shift: true },
  ], []);

  useEffect(() => installMenuCommandAdapter(commandBus), [commandBus]);
  useEffect(() => installKeyboardCommandAdapter({ bus: commandBus, bindings: keyboardBindings }), [commandBus, keyboardBindings]);

  const handleReloadRemote = useCallback((remote: import('@/editor/document/schema').UnderleafDocument, version: number) => {
    discardPendingChanges();
    reloadRemoteDocument(editor, remote, version);
  }, [discardPendingChanges, editor]);


  const handleEditorPaste = useCallback((event: React.ClipboardEvent<HTMLDivElement>) => {
    void captureMarkdownPaste(event, editor, document.id)
  }, [document.id, editor]);

  const renderWorkspaceView = useCallback((view: WorkspaceView, { active, panelId }: { panelId: string; active: boolean }) => {
    if (view === 'agent') {
      if (agentPopupRequest) {
        return <div className="flex h-full items-center justify-center text-sm text-muted-foreground">Ask agent is open in a floating popup.</div>;
      }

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
          <PdfLivePreview editor={editor} active={active} onShowEditor={() => showWorkspaceView('editor')} className="bg-transparent" sidebarSurface={panelId === 'right-sidebar'} />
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
  }, [agentPopupRequest, document.filePath, document.id, editor, handleEditorPaste, isMutationLocked, navigate, saveBarrier, saveNow, sessionId, showBlocksNav]);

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
                hasAgent={Boolean(panelForView('agent'))}
                showLeftPanel={leftPanelOpen}
                onToggleBlocksNav={() => setShowBlocksNav((current) => !current)}
                onToggleChatSidebar={toggleChatSidebar}
                onOpenPreview={() => showWorkspaceView('preview')}
                onOpenBlocks={() => showWorkspaceView('blocks')}
                onToggleLeftPanel={toggleLeftPanel}
              />
              <DocumentEditorHeader
                showChatSidebar={rightPanelOpen}
                onToggleChatSidebar={toggleChatSidebar}
                onOpenMobileChatSidebar={openMobileChatSidebar}
                onOpenMobileBlocksNav={() => setMobileBlocksNavOpen(true)}
                showLeftPanel={leftPanelOpen}
                onToggleLeftPanel={toggleLeftPanel}
                onOpenCommandMenu={() => !isMutationLocked && commandMenu?.setOpen(true)}
                onOpenExportDialog={() => setExportOpen(true)}
                documentSettingsOpen={documentSettingsOpen && !isMutationLocked}
                onDocumentSettingsOpenChange={(open) => !isMutationLocked && setDocumentSettingsOpen(open)}
              />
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

        {agentPopupRequest && typeof globalThis.document !== 'undefined' && createPortal(
          <div
            ref={agentPopupRef}
            role="dialog"
            aria-label={`Ask agent about ${agentPopupRequest.blockIds.length === 1 ? 'selected block' : 'selected blocks'}`}
            data-testid="ask-agent-popup"
            className="fixed z-[70] flex h-[min(36rem,calc(100dvh-1.5rem))] w-[min(26rem,calc(100vw-1.5rem))] overflow-hidden rounded-2xl border border-border/80 bg-background shadow-2xl shadow-black/15 animate-in fade-in-0 zoom-in-95 motion-reduce:animate-none"
            style={{ left: agentPopupPosition?.left ?? 12, top: agentPopupPosition?.top ?? 12 }}
          >
            <span className="pointer-events-none absolute left-1/2 top-3 z-20 -translate-x-1/2 text-xs font-medium text-muted-foreground">Ask agent</span>
            <Suspense fallback={<WorkspaceLoading label="Loading AI Agent…" />}>
              <ChatSidebar
                editor={editor}
                saveNow={saveNow}
                saveBarrier={saveBarrier}
                open
                contentOnly
                className="h-full min-h-0 min-w-0 flex-1"
                onOpenChange={() => undefined}
                sessionId={sessionId}
                onSessionIdChange={(nextSessionId) => {
                  void navigate({
                    to: '/new',
                    search: (previous) => ({ ...previous, session: nextSessionId ?? undefined }),
                    replace: true,
                  });
                }}
                initialPrompt={agentPopupRequest}
                onClose={() => setAgentPopupRequest(null)}
              />
            </Suspense>
          </div>,
          globalThis.document.body,
        )}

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
        <LiveDocumentToolsPanel tools={liveDocumentTools} />
      </div>
    </TooltipProvider>
    </CodeRunContext.Provider>
  );
}

function DocumentEditorCommands({
  editor,
  commandBus,
  showBlocksNav,
  hasPreview,
  hasAgent,
  showLeftPanel,
  onToggleBlocksNav,
  onToggleChatSidebar,
  onOpenPreview,
  onOpenBlocks,
  onToggleLeftPanel,
}: {
  editor: ReturnType<typeof useUnderleafEditor>;
  commandBus: CommandBus;
  showBlocksNav: boolean;
  hasPreview: boolean;
  hasAgent: boolean;
  showLeftPanel?: boolean;
  onToggleBlocksNav: () => void;
  onToggleChatSidebar: () => void;
  onOpenPreview: () => void;
  onOpenBlocks?: () => void;
  onToggleLeftPanel?: () => void;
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
        commandBus.execute(EDITOR_ACTIONS.duplicateBlocks.id);
      },
    },
    {
      ...EDITOR_ACTIONS.moveBlockUp,
      keywords: [...EDITOR_ACTIONS.moveBlockUp.keywords],
      disabled: selectedBlockIds.length === 0,
      onSelect: () => { commandBus.execute(EDITOR_ACTIONS.moveBlockUp.id); },
    },
    {
      ...EDITOR_ACTIONS.moveBlockDown,
      keywords: [...EDITOR_ACTIONS.moveBlockDown.keywords],
      disabled: selectedBlockIds.length === 0,
      onSelect: () => { commandBus.execute(EDITOR_ACTIONS.moveBlockDown.id); },
    },
    {
      ...EDITOR_ACTIONS.focusEditor,
      keywords: [...EDITOR_ACTIONS.focusEditor.keywords],
      onSelect: () => { commandBus.execute(EDITOR_ACTIONS.focusEditor.id); },
    },
    {
      ...EDITOR_ACTIONS.showPdf,
      keywords: [...EDITOR_ACTIONS.showPdf.keywords],
      description: hasPreview ? 'Focus the PDF preview panel' : 'Add a PDF preview panel',
      onSelect: () => { commandBus.execute(EDITOR_ACTIONS.showPdf.id); },
    },
    ...(onOpenBlocks ? [{
      ...EDITOR_ACTIONS.showBlocksPanel,
      keywords: [...EDITOR_ACTIONS.showBlocksPanel.keywords],
      onSelect: () => { commandBus.execute(EDITOR_ACTIONS.showBlocksPanel.id); },
    }] : []),
    {
      ...EDITOR_ACTIONS.toggleBlocksOutline,
      keywords: [...EDITOR_ACTIONS.toggleBlocksOutline.keywords],
      description: `${showBlocksNav ? 'Hide' : 'Show'} document block navigation`,
      onSelect: () => { commandBus.execute(EDITOR_ACTIONS.toggleBlocksOutline.id); },
    },
    {
      ...EDITOR_ACTIONS.toggleChatSidebar,
      keywords: [...EDITOR_ACTIONS.toggleChatSidebar.keywords],
      description: `${hasAgent ? 'Hide' : 'Show'} the AI agent workspace panel`,
      onSelect: () => { commandBus.execute(EDITOR_ACTIONS.toggleChatSidebar.id); },
    },
    ...(onToggleLeftPanel ? [{
      ...EDITOR_ACTIONS.toggleLeftPanel,
      keywords: [...EDITOR_ACTIONS.toggleLeftPanel.keywords],
      description: `${showLeftPanel ? 'Hide' : 'Show'} the left workspace panel`,
      onSelect: () => { commandBus.execute(EDITOR_ACTIONS.toggleLeftPanel.id); },
    }] : []),
  ], [commandBus, editor, hasAgent, hasPreview, onOpenBlocks, onOpenPreview, onToggleLeftPanel, onToggleBlocksNav, onToggleChatSidebar, selectedBlockIds, showLeftPanel, showBlocksNav]);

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
