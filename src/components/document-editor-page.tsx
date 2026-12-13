'use client';

import { useBlockAnchor } from '@/editor/use-block-anchor';

import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';

import { Plate } from 'platejs/react';
import { DndPlugin } from '@platejs/dnd';
import { IconContext, SpinnerGapIcon } from '@phosphor-icons/react';

import { TooltipProvider } from '@/components/ui/plate/tooltip';
import { DocumentEditorHeader } from '@/components/document-editor-header';
import { useUnderleafEditor } from '@/editor/create-editor';
import { PlateDndProvider } from '@/components/editor/plugins/dnd-kit';
import { EditorDock } from '@/components/editor-dock';
import { FindBar } from '@/features/find/find-bar';
import { HEADER_PX, ProgressiveFade } from '@/components/progressive-fade';
import { DocumentEditorCanvas, type PagePlacement } from '@/components/document-editor-canvas';
import { captureMarkdownPaste } from '@/editor/markdown-paste-capture';
import {
  useDocument,
  useDocumentAutosave,
  type DocumentSource,
  type UseDocumentResult,
} from '@/editor/document/use-document';
import { cn } from '@/lib/utils';
import { PRINT_MODE } from '@/lib/print-mode';
import { isDocumentEditingLocked, useDocumentStore } from '@/editor/document/store';
import { enableMetadataUndo } from '@/editor/document/apply-agent-snapshot';
import { markPerformance } from '@/lib/performance';
import { useOptionalCommandMenu } from '@/components/command-menu-context';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { DocumentEditorCommands } from '@/features/document-workspace/document-editor-commands';
import { useEditorPlatformCommands } from '@/features/document-workspace/use-editor-platform-commands';
import { useDesktopRoom } from '@/features/desktop-editor/use-desktop-room';
import { OUTLINE_RAIL_RESERVE_PX, OutlineList, OutlineRail, useMediaQuery, useOutlineRailFits } from '@/features/document-outline/outline-rail';
import { useLocalAgentStore } from '@/features/local-agent/local-agent-store';
import { TourCoach } from '@/features/onboarding/tour-coach';
import { PAGE_SETTINGS_DOCK_QUERY, PAGE_SETTINGS_PANEL_PX, PageSettingsPanel, usePageSettingsOpen, usePanelTab } from '@/features/page-settings/page-settings-panel';
const ExportDialog = lazy(() => import('@/features/exports/export-dialog').then((module) => ({ default: module.ExportDialog })));
const VersionHistoryDialog = lazy(() => import('@/components/version-history-dialog').then((module) => ({ default: module.VersionHistoryDialog })));

/**
 * The Underleaf editing surface: a V2 UnderleafDocument hydrated into a Plate
 * editor: a local file, bound to the file's room.
 *
 * The editor is the page view: header, canvas and a docked toolbar. PDFs come
 * from Export / print.
 */
export interface DocumentEditorPageProps {
  source: DocumentSource;
}

const EDITOR_ICONS = { weight: 'regular' } as const;

export function DocumentEditorPage({ source }: DocumentEditorPageProps) {
  const document = useDocument(source);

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
        <p className="max-w-md text-sm text-muted-foreground leading-relaxed">
          The file could not be read. Open it again from the Underleaf window.
        </p>
      </div>
    );
  }

  return (
    <PlateDndProvider>
      <DocumentEditor key={document.id} document={document} liveSessionId={source.sessionId} />
    </PlateDndProvider>
  );
}

interface DocumentEditorSurfaceProps {
  document: UseDocumentResult;
  liveSessionId: string;
}

function DocumentEditor(props: DocumentEditorSurfaceProps) {
  return <DocumentEditorSurface {...props} />;
}

function DocumentEditorSurface({ document, liveSessionId }: DocumentEditorSurfaceProps) {
  const editor = useUnderleafEditor({
    value: document.initialContent ?? [{ type: 'p', children: [{ text: '' }] }],
  });
  const { onValueChange, saveNow } = useDocumentAutosave();
  useDesktopRoom(editor);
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
  const isMutationLocked = useDocumentStore(isDocumentEditingLocked);
  const isReadOnly = isMutationLocked;
  const pagePanelDocked = pagePanelOpen && pagePanelFits && !isReadOnly;
  // The panel is built once, while the editor is idle, and only shown and hidden after: opening it
  // is then a paint, not a mount of five tabs in the frame that should be sliding.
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
  // It and the page panel can both stay docked: the page moves over to clear them.
  const outlineOpen = useOutlineRailFits();
  // The file can hand requests to Claude or Codex on this computer.
  const agentSessionId = liveSessionId;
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
    // The editor's icons are plain line icons; the rest of the app keeps its duotone set (main.tsx).
    <IconContext.Provider value={EDITOR_ICONS}>
    <TooltipProvider>
      {/* overflow-clip, not hidden: these shells never scroll, and a clipped box cannot be scrolled by
          the browser revealing the caret or a focused control, which nudged the whole editor. */}
      <div className="flex h-dvh flex-col overflow-clip select-text bg-desk material:bg-transparent">
      <div className="flex min-h-0 flex-1 overflow-clip bg-desk material:bg-transparent">
        {/* Flat document workspace canvas */}
        <main
          className={cn(
            "flex-1 flex flex-col min-w-0 min-h-0 overflow-clip relative bg-desk material:bg-transparent"
          )}
        >
          <Plate editor={editor} readOnly={isReadOnly} onValueChange={onValueChange}>
              <DocumentEditorCommands
                editor={editor}
                commandBus={commandBus}
                pageSettingsOpen={isReadOnly ? undefined : pagePanelOpen}
                onExport={() => setExportOpen(true)}
                onAskAgent={!isReadOnly ? askAgent : undefined}
              />
              {/* The page's column (header, desk and page) is solid; beside it the panel runs the full
                  height of the window as a sidebar, over the window's material where it has one. */}
              <div className="flex flex-1 min-h-0 overflow-clip">
              <div className="relative flex min-w-0 flex-1 flex-col bg-desk">
                <DocumentEditorHeader
                  onOpenCommandMenu={() => !isMutationLocked && commandMenu?.setOpen(true)}
                  onOpenExportDialog={() => setExportOpen(true)}
                  onOpenVersionHistory={() => !isMutationLocked && setVersionHistoryOpen(true)}
                  versionHistoryOpen={versionHistoryOpen}
                  pageSettingsOpen={pagePanelOpen && !isReadOnly}
                  onTogglePageSettings={isReadOnly ? undefined : () => setPagePanelOpen((current) => !current)}
                />
                <div className="flex flex-1 min-h-0 overflow-clip">
                {/* The canvas runs up under the header (which has no fill), so the page fades out beneath the bar instead of ending at a line. */}
                <div className="relative flex-1 min-w-0" style={{ marginTop: -HEADER_PX }}>
                  <ProgressiveFade />
                  {outlineOpen && <ProgressiveFade edge="left" size={OUTLINE_RAIL_RESERVE_PX} />}
                  {pagePanelDocked && <ProgressiveFade edge="right" />}
                  <DocumentEditorCanvas
                    editor={editor}
                    scrollContainerRef={scrollContainerRef}
                    setScrollContainerRef={setScrollContainerRef}
                    onEditorPaste={handleEditorPaste}
                    isMutationLocked={isMutationLocked}
                    leftReservePx={outlineOpen ? OUTLINE_RAIL_RESERVE_PX : 0}
                    rightPanelDocked={pagePanelDocked}
                    onPagePlaced={setPagePlacement}
                  />
                  {outlineOpen && (
                    <OutlineRail>
                      <OutlineList scrollContainerRef={scrollContainerRef} />
                    </OutlineRail>
                  )}
                  <FindBar />
                  <EditorDock placement={pagePlacement} />
                </div>
                </div>
              </div>
                {/* The panel takes its own column, flush to the edge, so the page moves over rather than under it. */}
                {(pagePanelDocked || (pagePanelBuilt && pagePanelFits && !isReadOnly)) && (
                  <PageSettingsPanel
                    tab={panelTab}
                    onTabChange={setPanelTab}
                    agentSessionId={agentSessionId}
                    className={cn('shrink-0 bg-desk print:hidden material:bg-transparent', pagePanelDocked ? 'animate-panel-in will-change-transform' : 'hidden')}
                    style={{ width: PAGE_SETTINGS_PANEL_PX }}
                  />
                )}
              </div>
              {!isReadOnly && (
                <TourCoach surface="app" panelOpen={pagePanelOpen} panelTab={panelTab} exportOpen={exportOpen} />
              )}
              {/* A narrow window has no room beside the page: the panel opens as a sheet, still inside Plate for the editor tabs. */}
              <Sheet open={pagePanelSheetOpen && !pagePanelFits && !isReadOnly} onOpenChange={setPagePanelSheetOpen}>
                <SheetContent side="right" className="w-[min(24rem,calc(100vw-2rem))] gap-0 p-0">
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
      </div>
      </div>
    </TooltipProvider>
    </IconContext.Provider>
  );
}
