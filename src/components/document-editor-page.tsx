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
import { useLocalAgentStore } from '@/features/local-agent/local-agent-store';
import { PAGE_SETTINGS_DOCK_QUERY, PAGE_SETTINGS_PANEL_PX, PageSettingsPanel, usePageSettingsOpen, usePanelTab } from '@/features/page-settings/page-settings-panel';
const ExportDialog = lazy(() => import('@/features/exports/export-dialog').then((module) => ({ default: module.ExportDialog })));
const VersionHistoryDialog = lazy(() => import('@/components/version-history-dialog').then((module) => ({ default: module.VersionHistoryDialog })));

/**
 * The Underleaf editing surface: a local file's V2 UnderleafDocument, opened
 * with `underleaf open`, hydrated into a Plate editor bound to the file's room.
 *
 * The editor is the page view: header, canvas and a docked toolbar. PDFs come
 * from Export / print.
 */
export interface DocumentEditorPageProps {
  /** The local editor session showing the file. */
  liveSessionId: string;
}

const EDITOR_ICONS = { weight: 'regular' } as const;

export function DocumentEditorPage({ liveSessionId }: DocumentEditorPageProps) {
  const document = useDocument(liveSessionId);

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
          This editor session has ended or the file could not be read. Run
          <code className="mx-1 font-mono">underleaf open</code>
          again to keep editing.
        </p>
      </div>
    );
  }

  return (
    <PlateDndProvider>
      <DocumentEditor key={document.id} document={document} liveSessionId={liveSessionId} />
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
  const isMutationLocked = useDocumentStore(isDocumentEditingLocked);
  const isReadOnly = isMutationLocked;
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
  // The file can hand requests to Claude Code or Codex on this computer.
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
  const commandBus = useEditorPlatformCommands({ editor, saveNow, setExportOpen, setVersionHistoryOpen, setOutlineOpen, setPageSettingsOpen: setPagePanelOpen });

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
                onAskAgent={!isReadOnly ? askAgent : undefined}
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
              <div className="flex flex-1 min-h-0 overflow-hidden bg-desk">
                <div className="relative flex-1 min-w-0">
                  <ProgressiveFade />
                  <DocumentEditorCanvas
                    editor={editor}
                    scrollContainerRef={scrollContainerRef}
                    setScrollContainerRef={setScrollContainerRef}
                    onEditorPaste={handleEditorPaste}
                    isMutationLocked={isMutationLocked}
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
                <SheetContent side="right" className="w-[min(22rem,calc(100vw-2rem))] gap-0 p-0">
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
            side="left"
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
      </div>
    </TooltipProvider>
    </IconContext.Provider>
  );
}
