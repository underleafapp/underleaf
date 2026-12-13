import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject, type ClipboardEvent, type MouseEvent } from 'react';
import { useDrop } from 'react-dnd';
import { resolveTheme } from '@underleaf/document-core/theme';
import { HEADER_PX } from '@/components/progressive-fade';

import { Editor, EditorContainer } from '@/components/ui/editor';
import { UNDERLEAF_EDITOR_SCROLL_ATTRIBUTE } from '@/components/editor/plugins/block-selection-kit';
import { useUnderleafEditor } from '@/editor/create-editor';
import { useDocumentStore } from '@/editor/document/store';
import { cn } from '@/lib/utils';
import { DESK_DROP_TYPES, dropOutsideBlocks, hoverOutsideBlocks } from '@/components/editor/plugins/dnd-kit';
import { PageSheets } from '@/features/page-view/page-sheets';
import { buildSheetCss, buildSheetFront, coverBleedColor, sheetGeometry } from '@/features/page-view/sheet-css';
import { useRunningSections } from '@/features/page-view/running-sections';
import { useCoverPages } from '@/features/page-view/cover-pages';
import { CoverPageSheet } from '@/features/cover-page/cover-page-sheet';
import { TitleBlockSheet } from '@/features/front-matter/title-block-sheet';
import { usePageLayout } from '@/features/page-view/use-page-layout';
import { setPageLabel } from '@/features/page-view/block-pages-store';
import { pageNumberLabel } from '@underleaf/document-export/print/print-css';
import { ZoomControl, usePageZoomShortcuts } from '@/features/page-view/zoom-control';
import { SIDEBAR_EASE, type SidebarSide } from '@/features/page-settings/sidebar-side';
import { clampZoom, usePageZoom } from '@/features/page-view/zoom-store';
import { BROWSER_PRINT, PRINT_MODE, whenPrintReady } from '@/lib/print-mode';
import { printWhenReady } from '@/features/browser-editor/browser-print';

interface DocumentEditorCanvasProps {
  editor: ReturnType<typeof useUnderleafEditor>;
  scrollContainerRef: RefObject<HTMLDivElement | null>;
  setScrollContainerRef: (node: HTMLDivElement | null) => void;
  onEditorPaste: (event: ClipboardEvent<HTMLDivElement>) => void;
  isMutationLocked?: boolean;
  /** View-only access: not dimmed like a lock, just not editable. */
  readOnly?: boolean;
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
}

export interface PagePlacement {
  /** Horizontal center of the page's visible part, from the left edge of the desk beside the panel. */
  centerPx: number;
  /** The page is wider than the room beside the panel and runs on under it. */
  underPanel: boolean;
  deskWidthPx: number;
  /** Desk on the right kept clear for the zoom buttons, so the toolbar never runs under them. */
  rightReservePx: number;
}

/** Desk left on each side of the sheet when the window is narrower than the paper. */
const DESK_GUTTER_PX = 12;

/** Below this desk width the zoom buttons would crowd the toolbar; the shortcuts and pinch still work. */
const ZOOM_CONTROL_MIN_DESK_PX = 960;
/** The zoom buttons' footprint from the desk's right edge (16px inset, ~112px wide), plus a gap. */
const ZOOM_CONTROL_RESERVE_PX = 140;

/**
 * Scale and left edge of the page on a desk `deskWidth` wide.
 * When `rightDocked` is false, the page centers on the desk and only slides
 * right to keep `leftReserve` clear; when `rightDocked` is true, it centers
 * in the space between `leftReserve` and the right panel.
 * `chosenZoom` is the person's zoom; without one the page fits the desk, never above 100%.
 * A page zoomed wider than the desk starts at the left edge and the desk scrolls sideways.
 */
export function placePage(
  deskWidth: number,
  pageWidth: number,
  leftReserve: number,
  chosenZoom: number | null = null,
  rightDocked = false,
  rightReserve = 0,
): { zoom: number; pageLeft: number | undefined } {
  // Not measured yet: centered at full size.
  if (deskWidth <= 0) return { zoom: chosenZoom ?? 1, pageLeft: undefined };
  const left = Math.max(DESK_GUTTER_PX, leftReserve);
  const right = Math.max(DESK_GUTTER_PX, rightReserve);
  const zoom = chosenZoom ?? Math.min(1, Math.max(0.25, (deskWidth - left - right) / pageWidth));
  const width = pageWidth * zoom;
  // Whole pixels, so the paper's edges and text are not drawn at a half pixel.
  const pageLeft = rightDocked
    ? Math.round(left + Math.max(0, (deskWidth - left - right - width) / 2))
    : Math.max(left, Math.min(Math.round((deskWidth - width) / 2), Math.round(deskWidth - right - width)));
  return { zoom, pageLeft };
}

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
  outlinePx = 0,
  panelPx = 0,
  panelSide = 'right',
  instant = false,
  onPagePlaced,
}: DocumentEditorCanvasProps) {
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

  const title = useDocumentStore((state) => state.title) || 'Untitled document';
  const publishing = useDocumentStore((state) => state.publishing);
  const geometry = useMemo(() => sheetGeometry(publishing), [publishing]);
  const coverEditable = !readOnly && !isMutationLocked;
  const front = useMemo(() => buildSheetFront(publishing, { editableCover: coverEditable }), [publishing, coverEditable]);
  const hasCover = front.coverHtml !== '';
  const sheetCss = useMemo(
    () => buildSheetCss(publishing, { title, hasCover, hasFrontMatter: front.frontHtml !== '' }),
    [publishing, title, hasCover, front.frontHtml],
  );
  const darkPaper = useMemo(() => resolveTheme(publishing).dark, [publishing]);

  // The page sits centered on the desk (and only slides right to clear the
  // outline), or centered between the outline and the right panel when docked.
  // Only a page the person zoomed past the desk scrolls sideways.
  // The desk is the whole width under the canvas, side panel included: the canvas itself
  // narrows to clear the panel only while the page fits beside it.
  const [fullDeskWidth, setFullDeskWidth] = useState(0);
  useEffect(() => {
    const desk = scrollContainerRef.current?.parentElement;
    if (!desk || typeof ResizeObserver === 'undefined') return;
    const measure = () => setFullDeskWidth(desk.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(desk);
    return () => observer.disconnect();
  }, [scrollContainerRef]);
  const deskWidth = Math.max(0, fullDeskWidth - panelPx);
  const outlineLeft = panelSide === 'right' ? outlinePx : 0;
  const outlineRight = panelSide === 'left' ? outlinePx : 0;
  const chosenZoom = usePageZoom((state) => state.zoom);
  const setChosenZoom = usePageZoom((state) => state.setZoom);
  const { zoom, pageLeft } = useMemo(
    () => PRINT_MODE ? { zoom: 1, pageLeft: 0 } : placePage(fullDeskWidth > 0 ? deskWidth : 0, geometry.widthPx, outlineLeft, chosenZoom, panelPx > 0, outlineRight),
    [fullDeskWidth, deskWidth, geometry.widthPx, outlineLeft, outlineRight, chosenZoom, panelPx],
  );
  usePageZoomShortcuts(zoom);

  // Keep the line in the middle of the window in place while the zoom changes.
  const previousZoom = useRef(zoom);
  useLayoutEffect(() => {
    const canvas = scrollContainerRef.current;
    const before = previousZoom.current;
    previousZoom.current = zoom;
    if (!canvas || before === zoom) return;
    const ratio = zoom / before;
    const middle = canvas.clientHeight / 2;
    canvas.scrollTop = (canvas.scrollTop + middle) * ratio - middle;
    if (canvas.scrollWidth > canvas.clientWidth) {
      const center = canvas.clientWidth / 2;
      canvas.scrollLeft = (canvas.scrollLeft + center) * ratio - center;
    }
  }, [zoom, scrollContainerRef]);

  // A pinch on a trackpad (and Ctrl with the scroll wheel) zooms the page, not the browser tab.
  const zoomRef = useRef(zoom);
  useEffect(() => { zoomRef.current = zoom; }, [zoom]);
  useEffect(() => {
    const canvas = scrollContainerRef.current;
    if (!canvas) return;
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey) return;
      event.preventDefault();
      setChosenZoom(clampZoom(zoomRef.current * Math.exp(-event.deltaY * 0.01)));
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, [scrollContainerRef, setChosenZoom]);
  const showZoomControl = !PRINT_MODE && deskWidth >= ZOOM_CONTROL_MIN_DESK_PX;
  // The page glides to its new place while the panel's edge travels, and only then: a page
  // that eased on every window resize or zoom would trail behind the window.
  // Known in the same render as the change, so the move itself is the one that eases.
  const [settledPanelPx, setSettledPanelPx] = useState(panelPx);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettledPanelPx(panelPx), 320);
    return () => window.clearTimeout(timer);
  }, [panelPx]);
  const gliding = !instant && panelPx !== settledPanelPx;
  // The page is placed in the room beside the panel; the canvas under it spans the whole window. Room past the page's
  // right edge as wide as a right-hand panel lets a wide page scroll out from under it.
  const leftPanelPx = panelSide === 'left' ? panelPx : 0;
  const pageOverflows = pageLeft !== undefined && pageLeft + geometry.widthPx * zoom > deskWidth - DESK_GUTTER_PX;
  const rightPanelPx = panelSide === 'right' && pageOverflows ? panelPx + DESK_GUTTER_PX : 0;
  useEffect(() => {
    if (deskWidth <= 0) return;
    const width = geometry.widthPx * zoom;
    onPagePlaced?.({
      centerPx: pageLeft === undefined ? deskWidth / 2 : (Math.max(0, pageLeft) + Math.min(deskWidth, pageLeft + width)) / 2,
      underPanel: panelPx > 0 && pageOverflows,
      deskWidthPx: deskWidth,
      rightReservePx: deskWidth >= ZOOM_CONTROL_MIN_DESK_PX ? ZOOM_CONTROL_RESERVE_PX : 0,
    });
  }, [deskWidth, geometry.widthPx, zoom, pageLeft, onPagePlaced, panelPx, pageOverflows]);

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
  });

  // The app's print window asks when the pages are laid out, then prints them (lib/print-mode.ts).
  const printState = useRef({ pageCount, geometry });
  printState.current = { pageCount, geometry };
  useEffect(() => {
    if (!PRINT_MODE) return;
    (window as unknown as { underleafPrintReady?: () => Promise<unknown> }).underleafPrintReady = () =>
      whenPrintReady(() => sheetRef.current, () => ({ pageCount: printState.current.pageCount, widthPx: printState.current.geometry.widthPx, heightPx: printState.current.geometry.heightPx }));
    if (BROWSER_PRINT) printWhenReady((window as unknown as { underleafPrintReady: () => Promise<{ widthPx: number; heightPx: number }> }).underleafPrintReady);
  }, []);

  const sections = useRunningSections(editor, pageCount);
  const coverPages = useCoverPages(editor);
  const coverBleed = coverBleedColor(publishing, hasCover);

  // The paper below the last line is not part of the editable; a click there goes to the end of the document.
  const focusEnd = (event: MouseEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget || isMutationLocked || readOnly) return;
    event.preventDefault();
    editor.tf.focus({ edge: 'endEditor' });
  };

  return (
    <>
    <div
      ref={setCanvasRef}
      {...{ [UNDERLEAF_EDITOR_SCROLL_ATTRIBUTE]: editor.meta.uid ?? 'underleaf-editor' }}
      className={PRINT_MODE ? 'ul-print-canvas' : cn('group/canvas absolute inset-y-0 select-text overflow-x-auto overflow-y-auto bg-transparent selection:bg-brand/25 motion-reduce:scroll-auto', gliding && SIDEBAR_EASE)}
      // The canvas spans the whole window, under the side panel too, as a document view does in Preview: a page
      // zoomed wider than the room beside the panel goes on behind it (blurred by the panel) and scrolls.
      style={PRINT_MODE ? undefined : { left: 0, right: 0 }}
    >
      <style>{sheetCss}</style>
      {/* Top room clears the header the canvas runs under, then the page (and its shadow) stays clear of the fade; bottom room clears the floating toolbar. */}
      <main className={PRINT_MODE ? undefined : cn('pb-28', gliding && SIDEBAR_EASE)} style={PRINT_MODE ? { width: geometry.widthPx } : { paddingTop: `calc(4rem + ${HEADER_PX}px)`, paddingRight: rightPanelPx, width: geometry.widthPx * zoom + rightPanelPx, height: sheetHeight > 0 ? `calc(${sheetHeight * zoom}px + 11rem)` : undefined, marginLeft: pageLeft === undefined ? 'auto' : pageLeft + leftPanelPx, marginRight: pageLeft === undefined ? 'auto' : undefined }}>
        <div
          ref={sheetRef}
          className="ul-sheet relative"
          data-dark-paper={darkPaper || undefined}
          // Scaled, never zoomed: CSS zoom lays the text out again at the zoomed size,
          // and WebKit (the Mac app) rounds each line there, so lines crept against
          // the pages as the zoom changed. A transform keeps print layout at every zoom.
          style={{ width: geometry.widthPx, minHeight: pageCount * geometry.periodPx - (geometry.periodPx - geometry.heightPx), transform: zoom === 1 ? undefined : `scale(${zoom})`, transformOrigin: '0 0' }}
          onMouseDown={focusEnd}
        >
          <PageSheets count={pageCount} geometry={geometry} publishing={publishing} title={title} hasCover={hasCover} coverPages={coverPages} sections={sections} />
          {hasCover && (
            // A full-bleed cover pads itself (print's `.ul-cover`) on a sheet with no margin.
            <CoverPageSheet html={front.coverHtml} editable={coverEditable} style={{ height: geometry.periodPx, padding: coverBleed ? 0 : geometry.marginPx }} />
          )}
          <div className="ul-body relative">
            {front.frontHtml && (
              <TitleBlockSheet editable={coverEditable} staticHtml={front.frontHtml} style={{ padding: `${geometry.marginPx}px ${geometry.marginPx}px 0` }} />
            )}
            <EditorContainer
              variant="page"
              className={cn('editor-surface', isMutationLocked && 'opacity-60 pointer-events-none')}
              onPasteCapture={(event) => {
                if (isMutationLocked || readOnly) { event.preventDefault(); event.stopPropagation(); return; }
                onEditorPaste(event);
              }}
            >
              <Editor
                aria-label="Document editor"
                variant="page"
                disabled={isMutationLocked}
                readOnly={isMutationLocked || readOnly}
                placeholder="Start writing, or type '/' for commands…"
                spellCheck
                // The margins are part of the editable, so a click in one lands on the nearest line.
                style={{ padding: `${front.frontHtml ? 0 : geometry.marginPx}px ${geometry.marginPx}px ${geometry.marginPx}px` }}
              />
            </EditorContainer>
          </div>
          <span className="sr-only" role="status" aria-live="polite" aria-atomic="true">
            {isMutationLocked ? "Document editing is temporarily locked." : "Document editor is ready."}
          </span>
        </div>
      </main>
    </div>
    {showZoomControl && <ZoomControl shownZoom={zoom} className={cn('absolute bottom-4 z-40', SIDEBAR_EASE)} style={{ right: (panelSide === 'right' ? panelPx : 0) + 16 }} />}
    </>
  );
}
