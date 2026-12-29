import { useBlockAnchor } from '@/editor/use-block-anchor';

import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';

import { toast } from 'sonner';
import { AgentSessionContext, AskAgentContext, type AskAgentOptions } from '@/features/local-agent/ask-agent-context';
import { ReviewMarks } from '@/features/review/review-marks';
import { usableAgents, useEnabledAgents } from '@/features/local-agent/enabled-agents';
import { listLocalAgents } from '@/features/local-agent/local-agent-client';
import { CommandApprovals } from '@/features/local-agent/command-approvals';
import { Plate } from 'platejs/react';
import { DndPlugin } from '@platejs/dnd';
import { SpinnerGapIcon } from '@underleaf/document-export/product-icons';

import { TooltipProvider } from '@/components/ui/tooltip';
import { DocumentEditorHeader, HEADER_ICON_BUTTON, HeaderActions } from '@/components/document-editor-header';
import { desktopSessionPath, isDesktopSession } from '@/features/desktop-editor/desktop-session';
import { ServedSelection } from '@/features/desktop-editor/served-selection';
import { useUnderleafEditor } from '@/editor/create-editor';
import { PlateDndProvider } from '@/components/editor/plugins/dnd-kit';
import { EditorDock } from '@/components/editor-dock';
import { FindBar } from '@/features/find/find-bar';
import { HEADER_PX } from '@/components/header-height';
import { DocumentEditorCanvas } from '@/components/document-editor-canvas';
import type { PagePlacement } from '@/features/page-view/use-page-placement';
import { SIDEBAR_EASE as PANEL_EASE, useSidebarSide, useSidebarWidth } from '@/features/page-settings/sidebar-side';
import { SidebarResizer } from '@/features/page-settings/sidebar-resizer';
import { captureMarkdownPaste } from '@/editor/markdown-paste-capture';
import {
  useDocument,
  type DocumentSource,
  type UseDocumentResult,
} from '@/editor/document/use-document';
import { useDocumentPersistence } from '@/editor/document/use-document-persistence';
import { useBrowserAutosave } from '@/features/browser-editor/use-browser-document';
import { AppDownloadBanner } from '@/features/browser-editor/app-download-banner';
import { DownloadDialog, openDownloadDialog } from '@/features/browser-editor/download-dialog';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { PRINT_MODE } from '@/lib/print-mode';
import { setBrowserEditorActive } from '@/lib/product-mode';
import { desktopApp } from '@/lib/desktop-app';
import { servedMarker } from '@/lib/served-app';
import { ServedConnectionNotice } from '@/features/served/served-connection-notice';
import { isDocumentEditingLocked, useDocumentStore } from '@/editor/document/store';
import { enableMetadataUndo } from '@/editor/document/apply-agent-snapshot';
import { trackSettingsUndo } from '@/editor/document/settings-undo';
import { markPerformance } from '@/lib/performance';
import { useCommandMenu } from '@/components/command-menu-context';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { DocumentEditorCommands } from '@/features/document-workspace/document-editor-commands';
import { useEditorPlatformCommands } from '@/features/document-workspace/use-editor-platform-commands';
import { flushDesktopSave, retryDesktopSave, useDesktopRoom } from '@/features/desktop-editor/use-desktop-room';
import { OUTLINE_RAIL_RESERVE_PX, OutlineList, OutlineRail, useMediaQuery, useOutlineRailFits } from '@/features/document-outline/outline-rail';
import { OutlineHover } from '@/features/document-outline/outline-hover';
import { useLocalAgentStore } from '@/features/local-agent/local-agent-store';
import { TourCoach } from '@/features/onboarding/tour-coach';
import type { OpenedVersion } from '@/features/history/history-tab';
import { WordCount, wordCountReserve } from '@/features/page-settings/word-count';
import { PAGE_SETTINGS_DOCK_QUERY, PageSettingsPanel, usePageSettingsOpen, usePanelTab } from '@/features/page-settings/page-settings-panel';
// Comments, sharing, export and history load on their own, once used.
const DocumentComments = lazy(() => import('@/features/comments/document-comments').then((module) => ({ default: module.DocumentComments })));
const ShareButton = lazy(() => import('@/features/share/share-button').then((module) => ({ default: module.ShareButton })));
const ExportDialog = lazy(() => import('@/features/exports/export-dialog').then((module) => ({ default: module.ExportDialog })));
const VersionView = lazy(() => import('@/features/history/version-view').then((module) => ({ default: module.VersionView })));

/**
 * The Underleaf editing surface: a V2 UnderleafDocument hydrated into a Plate
 * editor. In the app it is a local file opened with `underleaf open`, bound to
 * the file's room; on the website it is a draft kept in this browser, with the
 * agent and inline AI pointing to the app.
 *
 * The editor is the page view: header, canvas and a docked toolbar. PDFs come
 * from Export / print.
 */
export interface DocumentEditorPageProps {
  source: DocumentSource;
}


export function DocumentEditorPage({ source }: DocumentEditorPageProps) {
  const document = useDocument(source);
  const errorDetail = useDocumentStore((state) => state.errorDetail);
  const inBrowser = source.kind === 'browser';
  useEffect(() => {
    setBrowserEditorActive(inBrowser);
    return () => setBrowserEditorActive(false);
  }, [inBrowser]);
  // A document's window or browser tab is named after it (the desktop app drops the suffix); the website's /write keeps the site's title.
  const title = useDocumentStore((state) => state.title);
  useEffect(() => {
    if (inBrowser || !document.isLoaded) return;
    window.document.title = `${title.trim() || 'Untitled document'} · Underleaf`;
  }, [inBrowser, document.isLoaded, title]);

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

  if (document.errorReason) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-background px-6 text-center">
        <p className="text-base font-semibold text-foreground">Unable to open document</p>
        {source.kind === 'browser' ? (
          <p className="max-w-md text-sm text-muted-foreground leading-relaxed">
            This browser can't keep documents here (private windows often can't). Download Underleaf to keep your documents as files on your computer.
          </p>
        ) : servedMarker() ? (
          <p className="max-w-md text-sm text-muted-foreground leading-relaxed">
            {errorDetail ? `${errorDetail} ` : ''}This editor session has ended or the file could not be read. Run
            <code className="mx-1 font-mono">underleaf open</code>
            again to keep editing.
          </p>
        ) : (
          <>
            <p className="max-w-md text-sm text-muted-foreground leading-relaxed">
              {errorDetail ? `${errorDetail} ` : 'The file could not be read. '}The file was not changed.
            </p>
            <Button variant="secondary" onClick={() => { window.location.assign('/'); }}>Back to Documents</Button>
          </>
        )}
      </div>
    );
  }

  return (
    <PlateDndProvider>
      <DocumentEditor key={document.id} document={document} liveSessionId={source.kind === 'live' ? source.sessionId : undefined} />
    </PlateDndProvider>
  );
}

interface DocumentEditorProps {
  document: UseDocumentResult;
  /** Absent for a draft kept in this browser. */
  liveSessionId?: string;
}

function DocumentEditor({ document, liveSessionId }: DocumentEditorProps) {
  const editor = useUnderleafEditor({
    value: document.initialContent ?? [{ type: 'p', children: [{ text: '' }] }],
  });
  const inBrowser = liveSessionId === undefined;
  const { onValueChange } = useDocumentPersistence();
  const saveBrowserNow = useBrowserAutosave(editor, inBrowser);
  const saveNow = inBrowser ? saveBrowserNow : flushDesktopSave;
  useDesktopRoom(editor);
  const [exportOpen, setExportOpenState] = useState(false);
  // Exporting is the app's: in the browser, Export offers the app instead.
  const setExportOpen = useCallback((next: React.SetStateAction<boolean>) => {
    if (inBrowser) {
      if (next === true) openDownloadDialog('export');
      return;
    }
    setExportOpenState(next);
  }, [inBrowser]);
  const [pagePlacement, setPagePlacement] = useState<PagePlacement | undefined>(undefined);
  // History lives beside the file, so a browser draft has none.
  const [openedVersion, setOpenedVersion] = useState<OpenedVersion | null>(null);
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
  const setVersionHistoryOpen = useCallback((next: React.SetStateAction<boolean>) => {
    if (inBrowser) return;
    const open = typeof next === 'function' ? next(panelTab === 'history' && pagePanelOpen) : next;
    if (open) {
      setPanelTab('history');
      setPagePanelOpen(true);
    } else {
      setOpenedVersion(null);
    }
  }, [inBrowser, pagePanelOpen, panelTab, setPagePanelOpen, setPanelTab]);
  const openVersion = useCallback((version: OpenedVersion | null) => {
    setOpenedVersion(version);
    // In a narrow window the list lies over the page the version is shown on.
    if (version) setPagePanelSheetOpen(false);
  }, []);
  const isMutationLocked = useDocumentStore(isDocumentEditingLocked);
  const isReadOnly = isMutationLocked;
  const pagePanelDocked = pagePanelOpen && pagePanelFits && !isReadOnly;
  const panelWidth = useSidebarWidth();
  const panelPx = pagePanelDocked ? panelWidth : 0;
  // While the panel's edge is dragged, what moves with it follows the pointer at once.
  const [resizingPanel, setResizingPanel] = useState(false);
  const SIDEBAR_EASE = resizingPanel ? '' : PANEL_EASE;
  const sidebarSide = useSidebarSide();
  const outlineSide = sidebarSide === 'right' ? 'left' : 'right';
  // The panel is built once, while the editor is idle, and only shown and hidden after: opening it
  // is then a paint, not a mount of every tab in the frame that should be sliding.
  const [pagePanelBuilt, setPagePanelBuilt] = useState(false);
  useEffect(() => {
    if (pagePanelDocked || !pagePanelFits || isReadOnly) return;
    const build = () => setPagePanelBuilt(true);
    if ('requestIdleCallback' in window) {
      const id = window.requestIdleCallback(build, { timeout: 2500 });
      return () => window.cancelIdleCallback(id);
    }
    const id = globalThis.setTimeout(build, 1200);
    return () => globalThis.clearTimeout(id);
  }, [pagePanelDocked, pagePanelFits, isReadOnly]);
  // The outline is always on: beside the page when the window has room for it, and not at all when it does not.
  // It and the page panel can both stay docked: the page moves over to clear them, while the room left holds a readable page.
  const outlineOpen = useOutlineRailFits(panelPx);
  // The file can hand requests to Claude or Codex on this computer; in a
  // browser the Chipi tab asks the person to download the app instead. A page
  // served by `underleaf open` was opened by an agent, which is where to ask.
  const agentSessionId = desktopApp()?.served ? undefined : liveSessionId;
  // Share links are the app's (an account and the engine); a page served by `underleaf open` shares through MCP.
  const sharePath = liveSessionId && isDesktopSession(liveSessionId) && desktopApp()?.share && !desktopApp()?.served ? desktopSessionPath(liveSessionId) : undefined;
  const askAgent = useCallback((prompt?: string, options?: AskAgentOptions) => {
    if (options?.silent && prompt && agentSessionId) {
      void (async () => {
        const store = useLocalAgentStore.getState();
        await store.openSession(agentSessionId);
        const result = await listLocalAgents().catch(() => null);
        const agents = usableAgents(result?.agents, useEnabledAgents.getState().off).filter((a) => a.signedIn !== false);
        const current = useLocalAgentStore.getState();
        if (current.liveSessionId !== agentSessionId) return;
        const offered = agents.some((a) => a.id === current.agent);
        if (!result?.enabled || !agents.length || (!offered && (current.running || current.turns.length))) {
          setPanelTab('agent');
          setPagePanelOpen(true);
          current.requestFocus(prompt);
          toast.info('Choose an available signed-in agent to send your request.');
          return;
        }
        if (!offered) current.setAgent(agents[0]!.id);
        await current.send({
          sessionId: agentSessionId,
          prompt,
          ...(options.selection ? { selection: options.selection } : {}),
        });
      })();
      return;
    }
    setPanelTab('agent');
    setPagePanelOpen(true);
    useLocalAgentStore.getState().requestFocus(prompt);
  }, [agentSessionId, setPanelTab, setPagePanelOpen]);
  const commandMenu = useCommandMenu();
  useEffect(() => {
    enableMetadataUndo(editor);
    return trackSettingsUndo(editor);
  }, [editor]);

  const scrollContainerRef = useRef<HTMLDivElement>(null);

  const setScrollContainerRef = useCallback((node: HTMLDivElement | null) => {
    scrollContainerRef.current = node;
    if (node) editor.setOption(DndPlugin, 'scrollerProps', { containerRef: scrollContainerRef });
  }, [editor]);

  useEffect(() => {
    markPerformance('underleaf.editor-ready', { nodeCount: editor.children.length });
  }, [editor]);
  const commandBus = useEditorPlatformCommands({ editor, saveNow, setExportOpen, setVersionHistoryOpen, setPageSettingsOpen: setPagePanelOpen });

  const handleEditorPaste = useCallback((event: React.ClipboardEvent<HTMLDivElement>) => {
    void captureMarkdownPaste(event, editor, document.id)
  }, [document.id, editor]);

  if (PRINT_MODE) {
    // The app's hidden print window: the pages alone, read-only (lib/print-mode.ts).
    return (
      <Plate editor={editor} readOnly>
        <DocumentEditorCanvas editor={editor} scrollContainerRef={scrollContainerRef} setScrollContainerRef={setScrollContainerRef} onEditorPaste={() => undefined} readOnly />
      </Plate>
    );
  }

  return (
    <TooltipProvider>
      {/* overflow-clip, not hidden: these shells never scroll, and a clipped box cannot be scrolled by
          the browser revealing the caret or a focused control, which nudged the whole editor. */}
      <div className="flex h-dvh flex-col overflow-clip bg-desk material:bg-transparent">
      {inBrowser && <AppDownloadBanner />}
      {inBrowser && <DownloadDialog />}
      <div className="flex min-h-0 flex-1 overflow-clip bg-desk material:bg-transparent">
        {/* Flat document workspace canvas */}
        <main
          className={cn(
            "flex-1 flex flex-col min-w-0 min-h-0 overflow-clip relative bg-desk material:bg-transparent"
          )}
        >
          <Plate editor={editor} readOnly={isReadOnly} onValueChange={onValueChange}>
            <AgentSessionContext value={agentSessionId}>
            <AskAgentContext value={agentSessionId && !isReadOnly ? askAgent : undefined}>
              {!isReadOnly && !inBrowser && <ReviewMarks />}
              <ServedSelection sessionId={liveSessionId} />
              <DocumentEditorCommands
                editor={editor}
                commandBus={commandBus}
                pageSettingsOpen={isReadOnly ? undefined : pagePanelOpen}
                onExport={() => setExportOpen(true)}
                onAskAgent={!isReadOnly && (agentSessionId || inBrowser) ? () => askAgent() : undefined}
              />
              {/* The sidebar runs the full height of the window. The page centers beside it,
                  and a page zoomed wider than that runs on under it. */}
              <div className="relative flex flex-1 min-h-0 overflow-clip">
              <div aria-hidden className={cn('absolute inset-y-0 bg-desk', SIDEBAR_EASE)} style={{ left: sidebarSide === 'left' ? panelPx : 0, right: sidebarSide === 'right' ? panelPx : 0 }} />
              <div className="relative flex min-w-0 flex-1 flex-col">
                <DocumentEditorHeader
                  editable={!isReadOnly}
                  inBrowser={inBrowser}
                  side={sidebarSide}
                  panelDocked={pagePanelDocked}
                  titleCenterPx={pagePlacement?.centerPx}
                  onRetrySave={inBrowser ? () => { void saveBrowserNow(); } : retryDesktopSave}
                  className={SIDEBAR_EASE}
                  style={sidebarSide === 'right' ? { marginRight: panelPx } : { marginLeft: panelPx }}
                />
                {/* The canvas scrolls under the title bar. */}
                <div className="relative flex-1 min-h-0 min-w-0 overflow-clip" style={{ marginTop: -HEADER_PX }}>
                  {openedVersion && (
                    <Suspense fallback={null}>
                      <VersionView key={openedVersion.id} version={openedVersion} editor={editor} onClose={() => setOpenedVersion(null)}
                        outlinePx={outlineOpen ? OUTLINE_RAIL_RESERVE_PX : 0} panelPx={panelPx} panelSide={sidebarSide} instant={resizingPanel} />
                    </Suspense>
                  )}
                  {/* Kept as it is, scroll and caret too, while a saved version is shown over it. */}
                  <div data-editor-view="live" inert={openedVersion !== null} className={cn('absolute inset-0', openedVersion && 'invisible')}>
                  <DocumentEditorCanvas
                    editor={editor}
                    scrollContainerRef={scrollContainerRef}
                    setScrollContainerRef={setScrollContainerRef}
                    onEditorPaste={handleEditorPaste}
                    isMutationLocked={isMutationLocked}
                    withTitleBar
                    outlinePx={outlineOpen ? OUTLINE_RAIL_RESERVE_PX : 0}
                    panelPx={panelPx}
                    panelSide={sidebarSide}
                    instant={resizingPanel}
                    onPagePlaced={setPagePlacement}
                  />
                  {outlineOpen ? (
                    <OutlineRail side={outlineSide}>
                      <OutlineList scrollContainerRef={scrollContainerRef} />
                    </OutlineRail>
                  ) : (
                    // Too narrow for the rail: a column of marks at the edge that opens the outline on hover.
                    <OutlineHover side={outlineSide} scrollContainerRef={scrollContainerRef} />
                  )}
                  <div className={cn('pointer-events-none absolute inset-0 z-30 print:hidden', SIDEBAR_EASE)}
                    style={sidebarSide === 'right' ? { right: panelPx } : { left: panelPx }}>
                    <FindBar />
                  </div>
                  {desktopApp()?.served && <ServedConnectionNotice />}
                  {!isReadOnly && wordCountReserve(pagePlacement?.deskWidthPx ?? 0) > 0 && (
                    <WordCount className={cn('absolute bottom-[1.375rem] z-30', !outlineOpen && 'bg-background/85 backdrop-blur-sm', SIDEBAR_EASE)} style={{ left: (sidebarSide === 'left' ? panelPx : 0) + 10 }} />
                  )}
                  <EditorDock placement={pagePlacement} leftReservePx={wordCountReserve(pagePlacement?.deskWidthPx ?? 0)} className={SIDEBAR_EASE} style={sidebarSide === 'right' ? { right: panelPx } : { left: panelPx }} />
                  {agentSessionId && !(panelTab === 'agent' && (pagePanelDocked || (pagePanelSheetOpen && !pagePanelFits))) && (
                    <div
                      data-underleaf-ui
                      className={cn('pointer-events-auto fixed bottom-16 z-40 w-[min(26rem,calc(100vw-2rem))] print:hidden', sidebarSide === 'right' ? 'right-4' : 'left-4')}
                      style={sidebarSide === 'right' ? { right: panelPx + 16 } : { left: panelPx + 16 }}
                    >
                      <CommandApprovals session={agentSessionId} />
                    </div>
                  )}
                  </div>
                </div>
              </div>
                {/* Built once while the editor is idle and kept: opening and closing slide its edge in and out. */}
                {(pagePanelDocked || (pagePanelBuilt && pagePanelFits && !isReadOnly)) && (
                  <PageSettingsPanel
                    tab={panelTab}
                    onTabChange={setPanelTab}
                    agentSessionId={agentSessionId}
                    agentDownloadPrompt={inBrowser}
                    historyDocumentId={inBrowser ? undefined : document.id}
                    openedVersionId={openedVersion?.id}
                    onOpenVersion={openVersion}
                    side={sidebarSide}
                    inert={!pagePanelDocked}
                    aria-hidden={!pagePanelDocked}
                    className={cn(
                      'absolute inset-y-0 z-30 print:hidden',
                      sidebarSide === 'right' ? 'right-0' : 'left-0',
                      SIDEBAR_EASE,
                       pagePanelDocked ? 'translate-x-0' : sidebarSide === 'right' ? 'translate-x-full' : '-translate-x-full',
                    )}
                    style={{ width: panelWidth }}
                  />
                )}
                {pagePanelDocked && <SidebarResizer side={sidebarSide} width={panelWidth} onResizing={setResizingPanel} />}
                <HeaderActions
                  side={sidebarSide}
                  onOpenCommandMenu={() => !isMutationLocked && commandMenu?.setOpen(true)}
                  onOpenExportDialog={() => setExportOpen(true)}
                  pageSettingsOpen={pagePanelOpen && !isReadOnly}
                  onTogglePageSettings={isReadOnly ? undefined : () => setPagePanelOpen((current) => !current)}
                  share={<>
                    {!isReadOnly && liveSessionId && isDesktopSession(liveSessionId) && <Suspense fallback={null}>
                      <DocumentComments
                        key={liveSessionId}
                        path={desktopSessionPath(liveSessionId)}
                        className={HEADER_ICON_BUTTON}
                        rightInset={sidebarSide === 'right' ? panelPx : outlineOpen ? OUTLINE_RAIL_RESERVE_PX : 0}
                      />
                    </Suspense>}
                    {sharePath && <Suspense fallback={null}><ShareButton documentPath={sharePath} saveNow={flushDesktopSave} className={HEADER_ICON_BUTTON} /></Suspense>}
                  </>}
                />
              </div>
              {!isReadOnly && (
                <TourCoach surface={inBrowser ? 'browser' : 'app'} panelOpen={pagePanelOpen} panelTab={panelTab} exportOpen={exportOpen} />
              )}
              {/* A narrow window has no room beside the page: the panel opens as a sheet, still inside Plate for the editor tabs. */}
              <Sheet open={pagePanelSheetOpen && !pagePanelFits && !isReadOnly} onOpenChange={setPagePanelSheetOpen}>
                <SheetContent side="right" className="w-[min(24rem,calc(100vw-2rem))] gap-0 p-0">
                  <SheetHeader className="sr-only">
                    <SheetTitle>Document panel</SheetTitle>
                    <SheetDescription>Adjust block settings, document style and page layout.</SheetDescription>
                  </SheetHeader>
                  <PageSettingsPanel
                    tab={panelTab}
                    onTabChange={setPanelTab}
                    agentSessionId={agentSessionId}
                    agentDownloadPrompt={inBrowser}
                    historyDocumentId={inBrowser ? undefined : document.id}
                    openedVersionId={openedVersion?.id}
                    onOpenVersion={openVersion}
                    inSheet
                    className="h-full"
                  />
                </SheetContent>
              </Sheet>
            </AskAgentContext>
            </AgentSessionContext>
          </Plate>
        </main>

        {/* Export Dialog */}
        {exportOpen && (
          <Suspense fallback={null}>
            <ExportDialog
              open={exportOpen}
              onOpenChange={setExportOpen}
              editor={editor}
            />
          </Suspense>
        )}
      </div>
      </div>
    </TooltipProvider>
  );
}

// The shared-link page (/s/<id>) is the same editor, read-only and continuous. It is exported from here so it loads
// with this chunk instead of splitting the editor's code into more pieces (scripts/check-bundle-budget.mjs).
export { SharedDocumentPage } from '@/features/shared-view/shared-document-page';
