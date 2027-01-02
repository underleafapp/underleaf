import { useCallback, useEffect, useMemo, useRef, useState, type RefObject, type ClipboardEvent, type MouseEvent, type CSSProperties } from 'react';
import { useDrop } from 'react-dnd';
import { resolveTheme } from '@underleaf/document-core/theme';
import { HEADER_PX } from '@/components/header-height';

import { Editor, EditorContainer } from '@/components/ui/editor';
import { UNDERLEAF_EDITOR_SCROLL_ATTRIBUTE } from '@/components/editor/plugins/block-selection-kit';
import { useUnderleafEditor } from '@/editor/create-editor';
import type { PublishingSettings } from '@underleaf/document-core/schema';
import { useDocumentStore } from '@/editor/document/store';
import { cn } from '@/lib/utils';
import { scrollEditorSelectionIntoView, useCaretInView } from '@/components/editor/caret-in-view';
import { DESK_DROP_TYPES, dropOutsideBlocks, hoverOutsideBlocks } from '@/components/editor/plugins/dnd-kit';
import { PageSheets } from '@/features/page-view/page-sheets';
import { ViewPublishingContext, darkViewPublishing, useAppDark } from '@/features/page-view/view-publishing';
import { buildSheetCss, buildSheetFront, sheetGeometry } from '@/features/page-view/sheet-css';
import { coverFullBleedColor } from '@underleaf/document-export/print/print-css';
import { useRunningSections } from '@/features/page-view/running-sections';
import { useCoverPages } from '@/features/page-view/cover-pages';
import { useStructureSelector } from '@/editor/document/structure';
import { isCoverBlock } from '@underleaf/document-core/opener';
import { moveTitleBlockIntoCover } from '@/components/editor/opener-transforms';
import { CoverPageSheet } from '@/features/cover-page/cover-page-sheet';
import { TitleBlockSheet } from '@/features/front-matter/title-block-sheet';
import { usePageLayout } from '@/features/page-view/use-page-layout';
import { setPageLabel } from '@/features/page-view/block-pages-store';
import { pageNumberLabel } from '@underleaf/document-export/print/print-css';
import { ZoomControl, usePageZoomShortcuts } from '@/features/page-view/zoom-control';
import { KeepPlace } from '@/features/page-view/keep-place';
import { SIDEBAR_EASE, type SidebarSide } from '@/features/page-settings/sidebar-side';
import { usePagePlacement, type PagePlacement } from '@/features/page-view/use-page-placement';
import { usePrintBridge } from '@/features/page-view/use-print-bridge';
import { PRINT_MODE } from '@/lib/print-mode';
import { usePageViewMode } from '@/features/page-view/view-mode-store';
import { useViewModeMenuHook } from '@/features/page-view/view-mode-toggle';

interface DocumentEditorCanvasProps {
  editor: ReturnType<typeof useUnderleafEditor>;
  scrollContainerRef: RefObject<HTMLDivElement | null>;
  setScrollContainerRef: (node: HTMLDivElement | null) => void;
  onEditorPaste: (event: ClipboardEvent<HTMLDivElement>) => void;
  isMutationLocked?: boolean;
  /** View-only access: not dimmed like a lock, just not editable. */
  readOnly?: boolean;
  /** Blend the title bar into the scrollable canvas beneath it. */
  withTitleBar?: boolean;
  /** Desk on the outline's side covered by the outline; the page keeps clear of it. */
  outlinePx?: number;
  /**
   * Width of the side panel docked over one edge of the desk (0 when hidden). The page centers
   * between the outline and the panel; a page zoomed wider than that goes on behind the panel.
   */
  panelPx?: number;
  /** The panel's side; the outline sits on the other one. */
  panelSide?: SidebarSide;
  /** Told where the page's center sits on the desk, so the floating toolbar can sit under it. */
  onPagePlaced?: (placement: PagePlacement) => void;
  /** The panel's edge is being dragged: the page follows at once instead of gliding. */
  instant?: boolean;
  /**
   * Show the document as one continuous column instead of pages (the shared view always does). Left out, the person's
   * view setting decides. The app's print window always lays out pages.
   */
  continuous?: boolean;
  /** A saved version drawn over the document: its own title and settings, at the zoom the document is at. */
  version?: { title: string; publishing: PublishingSettings };
  /** Hide the zoom and view buttons (the shared view has its own). */
  hideViewControls?: boolean;
}

/** Room above the first line in the continuous view: the same at every width, so the text stays put when it narrows. */
const CONTINUOUS_TOP_PX = 48;

/**
 * The document as pages on a desk. The editable is laid out with the print
 * stylesheet on sheets of the document's paper size, so what is typed here is
 * what the PDF shows (features/page-view).
 */
export function DocumentEditorCanvas({
  editor,
  scrollContainerRef,
  setScrollContainerRef,
  onEditorPaste,
  isMutationLocked,
  readOnly,
  withTitleBar = false,
  outlinePx = 0,
  panelPx = 0,
  panelSide = 'right',
  instant = false,
  onPagePlaced,
  continuous: continuousProp,
  hideViewControls = false,
  version,
}: DocumentEditorCanvasProps) {
  const viewMode = usePageViewMode((state) => state.mode);
  const continuous = !PRINT_MODE && (continuousProp ?? viewMode === 'continuous');
  // Each block is a drop target for its own box only. The canvas catches
  // everything released outside them (the handle column, the space between
  // blocks and pages, the desk) and places it beside the nearest block.
  const [, dropRef] = useDrop<Parameters<typeof dropOutsideBlocks>[1]>(() => ({
    accept: DESK_DROP_TYPES,
    canDrop: () => !isMutationLocked && !readOnly,
    hover: (item, monitor) => hoverOutsideBlocks(editor, item, monitor),
    drop: (item, monitor) => dropOutsideBlocks(editor, item, monitor),
  }), [editor, isMutationLocked, readOnly]);
  const setCanvasRef = useCallback((node: HTMLDivElement | null) => {
    setScrollContainerRef(node);
    dropRef(node);
  }, [setScrollContainerRef, dropRef]);

  const documentTitle = useDocumentStore((state) => version?.title ?? state.title);
  const title = documentTitle || 'Untitled document';
  const ownPublishing = useDocumentStore((state) => version?.publishing ?? state.publishing);
  const geometry = useMemo(() => sheetGeometry(ownPublishing), [ownPublishing]);
  // The continuous view follows the app's theme: a light page goes dark in a dark app (on screen only; the pages
  // view and print keep the document's colors). Every block under the canvas draws with this view of the settings.
  const appDark = useAppDark();
  const publishing = useMemo(() => continuous && appDark ? darkViewPublishing(ownPublishing) : ownPublishing, [continuous, appDark, ownPublishing]);
  const coverEditable = !readOnly && !isMutationLocked;
  const front = useMemo(() => buildSheetFront(publishing, { editableCover: coverEditable, documentTitle }), [publishing, coverEditable, documentTitle]);
  const hasCover = front.coverHtml !== '';
  const sheetCss = useMemo(
    () => buildSheetCss(publishing, { hasCover, hasFrontMatter: front.frontHtml !== '', version: Boolean(version) }),
    [publishing, hasCover, front.frontHtml, version],
  );
  const paperTheme = useMemo(() => resolveTheme(publishing), [publishing]);
  const darkPaper = paperTheme.dark;
  // The continuous writing area follows the workspace theme. Keep dark paper legible in a light app.
  const pageColor = continuous && darkPaper === appDark ? 'var(--workspace-canvas)' : paperTheme.bg;

  const { sheetWidthPx, marginPx, zoom, pageLeft, column, zoomButtons, gliding, leftPanelPx, rightPanelPx } =
    usePagePlacement({ scrollContainerRef, panelPx, panelSide, outlinePx, continuous, hideViewControls, geometry, version: Boolean(version), instant, onPagePlaced });
  usePageZoomShortcuts(zoom, continuous, !version);
  useViewModeMenuHook(!version);
  useCaretInView(scrollContainerRef);

  const sheetRef = useRef<HTMLDivElement>(null);
  // The sheet is scaled with a transform, which leaves its layout box at full
  // size, so the column holding it takes the scaled height from it.
  const [sheetHeight, setSheetHeight] = useState(0);
  useEffect(() => {
    const sheet = sheetRef.current;
    if (!sheet || typeof ResizeObserver === 'undefined') return;
    const measure = () => setSheetHeight(sheet.offsetHeight);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(sheet);
    return () => observer.disconnect();
  }, []);
  // Page numbers shown in the document (its table of contents) follow print's numbering.
  useEffect(() => {
    setPageLabel(editor, (physical) => pageNumberLabel(physical, publishing ?? {}, hasCover));
  }, [editor, publishing, hasCover]);
  const pageCount = usePageLayout({
    editor,
    sheetRef,
    geometry,
    zoom,
    chapterBreaks: publishing?.chapterBreaks === true,
    revision: sheetCss + front.coverHtml + front.frontHtml,
    enabled: !continuous,
  });

  usePrintBridge(sheetRef, { pageCount, geometry, hasCover, chapterBreaks: publishing?.chapterBreaks === true, editor });

  const sections = useRunningSections(editor, continuous ? 0 : pageCount);
  const coverPages = useCoverPages(editor);
  const coverBlock = useStructureSelector((children) => children.some(isCoverBlock), []);
  const coverBleed = coverFullBleedColor(publishing ?? {}, hasCover);

  // The paper below the last line is not part of the editable; a click there goes to the end of the document.
  const focusEnd = (event: MouseEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget || isMutationLocked || readOnly) return;
    event.preventDefault();
    editor.tf.focus({ edge: 'endEditor' });
  };

  return (
    <ViewPublishingContext.Provider value={publishing}>
    {/* In continuous view the writing surface extends behind the outline. Keep a veil for zoomed
        pages and for dark paper with a light outline so the labels remain readable. */}
    {outlinePx > 0 && !PRINT_MODE && (!continuous || darkPaper !== appDark) && (
      <div aria-hidden data-outline-veil=""
        className="pointer-events-none absolute inset-y-0 z-20 bg-desk/85 backdrop-blur-xl print:hidden"
        style={{ width: outlinePx, ...(panelSide === 'right' ? { left: 0 } : { right: 0 }) }}
      />
    )}
    {continuous && !PRINT_MODE && (
      // In the continuous view there is no desk: the window beside the side panel is the page's color, as in a
      // document app, with the text column in it. Pages keep the desk between the sheets; the panel keeps its material.
      <div
        aria-hidden="true"
        data-continuous-backdrop=""
        className={cn('pointer-events-none absolute inset-y-0', gliding && SIDEBAR_EASE)}
        style={{ left: panelSide === 'left' ? panelPx : 0, right: panelSide === 'right' ? panelPx : 0, background: pageColor }}
      />
    )}
    <div
      ref={setCanvasRef}
      {...{ [UNDERLEAF_EDITOR_SCROLL_ATTRIBUTE]: editor.meta.uid ?? 'underleaf-editor' }}
      className={PRINT_MODE ? 'ul-print-canvas' : cn('group/canvas absolute inset-y-0 select-text overflow-x-auto overflow-y-auto bg-transparent selection:bg-foreground/18 motion-reduce:scroll-auto', gliding && SIDEBAR_EASE)}
      // The canvas spans the whole window, under the side panel too, as a document view does in Preview: a page
      // zoomed wider than the room beside the panel goes on behind it (blurred by the panel) and scrolls.
      style={PRINT_MODE ? undefined : { left: 0, right: 0 }}
    >
      <style>{sheetCss}</style>
      {/* Top room clears the header the canvas runs under, then the page (and its shadow) stays clear of the fade; bottom room clears the floating toolbar. */}
      <main className={PRINT_MODE ? undefined : cn('pb-28', gliding && SIDEBAR_EASE)} style={PRINT_MODE ? { width: geometry.widthPx } : { paddingTop: continuous ? HEADER_PX : `calc(4rem + ${HEADER_PX}px)`, paddingRight: rightPanelPx, width: sheetWidthPx * zoom + rightPanelPx, height: sheetHeight > 0 ? `calc(${sheetHeight * zoom}px + 11rem)` : undefined, marginLeft: pageLeft === undefined ? 'auto' : pageLeft + leftPanelPx, marginRight: pageLeft === undefined ? 'auto' : undefined }}>
        <div
          ref={sheetRef}
          className={cn('ul-sheet relative', continuous && 'ul-continuous')}
          data-version={version ? '' : undefined}
          data-dark-paper={darkPaper || undefined}
          data-view={continuous ? 'continuous' : 'pages'}
          // Scaled, never zoomed: CSS zoom lays the text out again at the zoomed size,
          // and WebKit (the Mac app) rounds each line there, so lines crept against
          // the pages as the zoom changed. A transform keeps print layout at every zoom.
          style={{ width: sheetWidthPx, minHeight: continuous ? (column.fluid || zoom !== 1 ? undefined : geometry.heightPx) : pageCount * geometry.periodPx - (geometry.periodPx - geometry.heightPx), transform: zoom === 1 ? undefined : `scale(${zoom})`, transformOrigin: '0 0', ...(continuous ? { '--ul-bg': pageColor } as CSSProperties : {}) }}
          onMouseDown={focusEnd}
        >
          {continuous ? (
            // The column on the page-colored canvas: no edge or shadow, so it reads as one surface with the window.
            <div aria-hidden="true" className="pointer-events-none absolute inset-0 select-none" style={{ background: 'var(--ul-bg)' }} />
          ) : (
            <PageSheets count={pageCount} geometry={geometry} publishing={publishing} title={title} hasCover={hasCover} coverPages={coverPages} sections={sections} />
          )}
          {hasCover && (
            // A full-bleed cover pads itself (print's `.ul-cover`) on a sheet with no margin. In the continuous view it
            // is as tall as what it holds (sheet-css.ts).
            <CoverPageSheet html={front.coverHtml} editable={coverEditable} style={{ height: continuous ? undefined : geometry.periodPx, padding: coverBleed ? 0 : marginPx }} />
          )}
          <div className="ul-body relative">
            {front.frontHtml && (
              <TitleBlockSheet editable={coverEditable} afterCover={hasCover} onMoveIntoCover={coverBlock ? () => moveTitleBlockIntoCover(editor) : undefined} staticHtml={front.frontHtml} style={{ padding: `${continuous ? CONTINUOUS_TOP_PX : marginPx}px ${marginPx}px 0` }} />
            )}
            <EditorContainer
              className={cn('editor-surface', isMutationLocked && 'opacity-60 pointer-events-none')}
              onPasteCapture={(event) => {
                if (isMutationLocked || readOnly) { event.preventDefault(); event.stopPropagation(); return; }
                onEditorPaste(event);
              }}
            >
              <Editor
                aria-label={readOnly ? "Document content" : "Document editor"}
                aria-description={readOnly || isMutationLocked ? undefined : "Tab indents. Press Escape and then Tab to leave the text, or F6 to move to the toolbar and panels, and F6 again to come back."}
                disabled={isMutationLocked}
                readOnly={isMutationLocked || readOnly}
                scrollSelectionIntoView={(_, range) => scrollEditorSelectionIntoView(scrollContainerRef.current, editor, range)}
                placeholder={readOnly ? undefined : "Start writing, or type '/' for commands…"}
                spellCheck
                // The margins are part of the editable, so a click in one lands on the nearest line.
                style={{ padding: `${front.frontHtml ? 0 : continuous ? CONTINUOUS_TOP_PX : marginPx}px ${marginPx}px ${marginPx}px` }}
              />
            </EditorContainer>
          </div>
          <span className="sr-only" role="status" aria-live="polite" aria-atomic="true">
            {readOnly ? "Document ready to read." : isMutationLocked ? "Document editing is temporarily locked." : "Document editor is ready."}
          </span>
        </div>
      </main>
    </div>
    {withTitleBar && !PRINT_MODE && (
      <div
        aria-hidden="true"
        className={cn('editor-title-fade pointer-events-none absolute top-0 z-20', !instant && SIDEBAR_EASE)}
        style={{
          left: panelSide === 'left' ? panelPx : 0,
          right: panelSide === 'right' ? panelPx : 0,
          height: HEADER_PX + 28,
          '--title-bar-height': `${HEADER_PX}px`,
          '--title-fade-surface': continuous && darkPaper === appDark ? pageColor : 'var(--desk)',
        } as CSSProperties}
      />
    )}
    <KeepPlace canvasRef={scrollContainerRef} layout={continuous ? `${sheetWidthPx} ${marginPx} ${zoom}` : 'pages'} />
    {zoomButtons.layout && <ZoomControl shownZoom={zoom} layout={zoomButtons.layout} continuous={continuous} className={cn('absolute bottom-4 z-40', SIDEBAR_EASE)} style={{ right: (panelSide === 'right' ? panelPx : 0) + 16 }} />}
    </ViewPublishingContext.Provider>
  );
}
