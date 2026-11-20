'use client';

import { useBlockAnchor } from '@/editor/use-block-anchor';
import { reloadRemoteDocument } from '@/editor/document/reload-remote-document';

import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from '@tanstack/react-router';

import { Plate } from 'platejs/react';
import { DndPlugin } from '@platejs/dnd';
import { IconContext, SpinnerGapIcon } from '@phosphor-icons/react';

import { TooltipProvider } from '@/components/ui/plate/tooltip';
import { Button } from '@/components/ui/button';
import { DocumentEditorHeader } from '@/components/document-editor-header';
import { useUnderleafEditor } from '@/editor/create-editor';
import { PlateDndProvider } from '@/components/editor/plugins/dnd-kit';
import { EditorDock } from '@/components/editor-dock';
import { ProgressiveFade } from '@/components/progressive-fade';
import { DocumentEditorCanvas, type PagePlacement } from '@/components/document-editor-canvas';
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
import { DocumentEditorCommands } from '@/features/document-workspace/document-editor-commands';
import { useEditorPlatformCommands } from '@/features/document-workspace/use-editor-platform-commands';
import { useLiveRoom } from '@/features/live/use-live-room';
import { OUTLINE_RAIL_RESERVE_PX, OutlineList, OutlineRail, useMediaQuery, useOutlineOpen, useOutlineRailFits } from '@/features/document-outline/outline-rail';
import { isLocalMode } from '@/lib/product-mode';
import { useLocalAgentStore } from '@/features/local-agent/local-agent-store';
import { PAGE_SETTINGS_DOCK_QUERY, PAGE_SETTINGS_PANEL_PX, PageSettingsPanel, usePageSettingsOpen, usePanelTab } from '@/features/page-settings/page-settings-panel';
const ExportDialog = lazy(() => import('@/features/exports/export-dialog').then((module) => ({ default: module.ExportDialog })));
const VersionHistoryDialog = lazy(() => import('@/components/version-history-dialog').then((module) => ({ default: module.VersionHistoryDialog })));
const DocumentConflictDialog = lazy(() => import('@/components/document-conflict-dialog').then((module) => ({ default: module.DocumentConflictDialog })));
const DocumentAvailabilityNotice = lazy(() => import('@/components/document-availability-notice').then((module) => ({ default: module.DocumentAvailabilityNotice })));

/**
 * The primary Underleaf editing surface: a V2 UnderleafDocument hydrated into
 * a Plate editor. The /new document route renders this page.
 *
 * The editor is the page view: header, canvas and a docked toolbar. PDFs come
 * from Export / print.
 */
export interface DocumentEditorPageProps {
  /** Draft id supplied by the route's typed search params. */
  selectedDraftId?: string;
  /** One-shot template id supplied when creating a draft. */
  templateId?: string;
  /** One-shot creation hint: a not-yet-saved draft id should not be reported as missing. */
  isNew?: boolean;
  /** Open a local file through its live session room. */
  liveSessionId?: string;
  /** Called when persistence resolves a temporary/native draft id. */
  onDraftIdChange?: (draftId: string) => void;
}

const EDITOR_ICONS = { weight: 'regular' } as const;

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
      <DocumentEditor key={document.id} document={document} onDraftIdChange={props.onDraftIdChange} liveSessionId={props.liveSessionId} />
    </PlateDndProvider>
  );
}

interface DocumentEditorSurfaceProps {
  document: UseDocumentResult;
  onDraftIdChange?: (draftId: string) => void;
  liveSessionId?: string;
}

function DocumentEditor(props: DocumentEditorSurfaceProps) {
  return <DocumentEditorSurface {...props} />;
}

function DocumentEditorSurface({ document, onDraftIdChange, liveSessionId }: DocumentEditorSurfaceProps) {
  const navigate = useNavigate();
  const editor = useUnderleafEditor({
    value: document.initialContent ?? [{ type: 'p', children: [{ text: '' }] }],
  });
  const { onValueChange, saveNow, discardPendingChanges } = useDocumentAutosave(editor);
  useLiveRoom(editor);
  const [exportOpen, setExportOpen] = useState(false);
  const [pagePlacement, setPagePlacement] = useState<PagePlacement | undefined>(undefined);
  const [versionHistoryOpen, setVersionHistoryOpen] = useState(false);
  useBlockAnchor(document.id);
  // The page panel works like the outline: docked beside the page it is a
  // standing preference; in a narrow window it is a sheet, opened on request.
  const [pagePanelDockOpen, setPagePanelDockOpen] = usePageSettingsOpen();
  const [pagePanelSheetOpen, setPagePanelSheetOpen] = useState(false);
  const [panelTab, setPanelTab] = usePanelTab();
  const pagePanelFits = useMediaQuery(PAGE_SETTINGS_DOCK_QUERY);
  const pagePanelOpen = pagePanelFits ? pagePanelDockOpen : pagePanelSheetOpen;
  const setPagePanelOpen = useCallback((next: React.SetStateAction<boolean>) => {
    (pagePanelFits ? setPagePanelDockOpen : setPagePanelSheetOpen)(next);
  }, [pagePanelFits, setPagePanelDockOpen]);
  const saveStatus = useDocumentStore((state) => state.saveStatus);
  const isMutationLocked = useDocumentStore(isDocumentEditingLocked);
  // Viewers of a shared document read it, and see collaborators, without editing.
  const isViewer = useDocumentStore((state) => state.role === 'viewer');
  const isReadOnly = isMutationLocked || isViewer;
  const pagePanelDocked = pagePanelOpen && pagePanelFits && !isReadOnly;
  // Beside the page the outline is a standing preference; in a narrow window
  // it is a sheet over the page, opened on request and never on load. It and
  // the page panel can both stay docked: the page moves over to clear them.
  const [outlineRailOpen, setOutlineRailOpen] = useOutlineOpen();
  const [outlineSheetOpen, setOutlineSheetOpen] = useState(false);
  const outlineRailFits = useOutlineRailFits();
  const outlineOpen = outlineRailFits ? outlineRailOpen : outlineSheetOpen;
  const setOutlineOpen = useCallback((next: React.SetStateAction<boolean>) => {
    (outlineRailFits ? setOutlineRailOpen : setOutlineSheetOpen)(next);
  }, [outlineRailFits, setOutlineRailOpen]);
  const remoteAvailability = useDocumentStore((state) => state.remoteAvailability);
  // A file opened with `underleaf open` can hand requests to Claude Code or Codex on this computer.
  const agentSessionId = isLocalMode() ? liveSessionId : undefined;
  const askAgent = useCallback(() => {
    setPanelTab('agent');
    setPagePanelOpen(true);
    useLocalAgentStore.getState().requestFocus();
  }, [setPanelTab, setPagePanelOpen]);
  const commandMenu = useOptionalCommandMenu();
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
  const commandBus = useEditorPlatformCommands({ editor, saveNow, setExportOpen, setVersionHistoryOpen, setOutlineOpen, setPageSettingsOpen: setPagePanelOpen });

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

  return (
    // The editor's icons are plain line icons; the rest of the app keeps its duotone set (main.tsx).
    <IconContext.Provider value={EDITOR_ICONS}>
    <TooltipProvider>
      <div className="flex h-dvh overflow-hidden select-text bg-desk">
        {/* Flat document workspace canvas */}
        <main
          className={cn(
            "flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden relative bg-desk"
          )}
        >
          <Plate editor={editor} readOnly={isReadOnly} onValueChange={onValueChange}>
              <DocumentEditorCommands
                editor={editor}
                commandBus={commandBus}
                outlineOpen={outlineOpen}
                pageSettingsOpen={isReadOnly ? undefined : pagePanelOpen}
                onExport={() => setExportOpen(true)}
                onAskAgent={agentSessionId && !isReadOnly ? askAgent : undefined}
              />
              <DocumentEditorHeader
                onOpenOutline={() => setOutlineOpen((current) => !current)}
                outlineOpen={outlineOpen}
                onOpenCommandMenu={() => !isMutationLocked && commandMenu?.setOpen(true)}
                onOpenExportDialog={() => setExportOpen(true)}
                onOpenVersionHistory={() => !isMutationLocked && setVersionHistoryOpen(true)}
                pageSettingsOpen={pagePanelOpen && !isReadOnly}
                onTogglePageSettings={isReadOnly ? undefined : () => setPagePanelOpen((current) => !current)}
              />
              {remoteAvailability !== 'available' && <Suspense fallback={<div role="status" className="border-b px-4 py-2 text-sm">Loading recovery options…</div>}><DocumentAvailabilityNotice
                onExport={() => setExportOpen(true)}
                onSaveCopy={handleUnavailableCopySaved}
                onLeave={handleLeaveUnavailableDocument}
              /></Suspense>}
              <div className="flex flex-1 min-h-0 overflow-hidden bg-desk">
                <div className="relative flex-1 min-w-0">
                  <ProgressiveFade />
                  <DocumentEditorCanvas
                    editor={editor}
                    scrollContainerRef={scrollContainerRef}
                    setScrollContainerRef={setScrollContainerRef}
                    onEditorPaste={handleEditorPaste}
                    isMutationLocked={isMutationLocked}
                    readOnly={isViewer}
                    leftReservePx={outlineOpen && outlineRailFits ? OUTLINE_RAIL_RESERVE_PX : 0}
                    onPagePlaced={setPagePlacement}
                  />
                  {outlineOpen && outlineRailFits && (
                    <OutlineRail>
                      <OutlineList scrollContainerRef={scrollContainerRef} />
                    </OutlineRail>
                  )}
                  <EditorDock placement={pagePlacement} />
                </div>
                {/* The panel takes its own column, flush to the edge, so the page moves over rather than under it. */}
                {pagePanelDocked && (
                  <PageSettingsPanel
                    tab={panelTab}
                    onTabChange={setPanelTab}
                    agentSessionId={agentSessionId}
                    className="shrink-0 bg-desk print:hidden"
                    style={{ width: PAGE_SETTINGS_PANEL_PX }}
                  />
                )}
              </div>
              {/* A narrow window has no room beside the page: the panel opens as a sheet, still inside Plate for the editor tabs. */}
              <Sheet open={pagePanelSheetOpen && !pagePanelFits && !isReadOnly} onOpenChange={setPagePanelSheetOpen}>
                <SheetContent side="right" className="w-[min(20rem,calc(100vw-2rem))] gap-0 p-0">
                  <SheetHeader className="sr-only">
                    <SheetTitle>Document panel</SheetTitle>
                    <SheetDescription>Insert blocks, format text, and set the document's style and page.</SheetDescription>
                  </SheetHeader>
                  <PageSettingsPanel tab={panelTab} onTabChange={setPanelTab} agentSessionId={agentSessionId} inSheet className="h-full" />
                </SheetContent>
              </Sheet>
          </Plate>
        </main>

        {/* Export Dialog */}
        {exportOpen && (
          <Suspense fallback={null}>
            <ExportDialog
              open={exportOpen}
              onOpenChange={setExportOpen}
              editor={editor}
              onOpenDocumentSettings={isReadOnly ? undefined : () => { setPanelTab('page'); setPagePanelOpen(true); }}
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
        {/* A narrow window has no room beside the page: the outline opens over it instead. */}
        <Sheet open={outlineSheetOpen && !outlineRailFits} onOpenChange={setOutlineSheetOpen}>
          <SheetContent
            side="right"
            className="w-[min(22rem,calc(100vw-2rem))] gap-0 p-0"
          >
            <SheetHeader className="border-b border-border/70 px-5 py-4">
              <SheetTitle>Outline</SheetTitle>
              <SheetDescription>Jump to a heading, table or figure.</SheetDescription>
            </SheetHeader>
            <div className="min-h-0 flex-1 overflow-y-auto p-4">
              <OutlineList scrollContainerRef={scrollContainerRef} onItemClick={() => setOutlineSheetOpen(false)} />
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
      </div>
    </TooltipProvider>
    </IconContext.Provider>
  );
}
