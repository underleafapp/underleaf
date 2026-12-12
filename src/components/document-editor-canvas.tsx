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
import { EngineLayoutSync, engineLayoutStore } from '@/features/typst/typst-layout';
import { useTypstPages } from '@/features/page-view/typst-pages';
import { usePaintedPlacement } from '@/features/page-view/painted-placement';
import { TYPST_PAINT_CSS, typstPaintDebug } from '@/features/page-view/typst-paint';
import { TypstCaretLayer } from '@/features/page-view/typst-caret';

const noScroll = () => {};
import { useStore } from 'zustand';
import { setPageLabel } from '@/features/page-view/block-pages-store';
import { pageNumberLabel } from '@underleaf/document-export/print/print-css';
import { ZoomControl, usePageZoomShortcuts } from '@/features/page-view/zoom-control';
import { clampZoom, usePageZoom } from '@/features/page-view/zoom-store';

interface DocumentEditorCanvasProps {
  editor: ReturnType<typeof useUnderleafEditor>;
  scrollContainerRef: RefObject<HTMLDivElement | null>;
  setScrollContainerRef: (node: HTMLDivElement | null) => void;
  onEditorPaste: (event: ClipboardEvent<HTMLDivElement>) => void;
  isMutationLocked?: boolean;
  /** View-only access: not dimmed like a lock, just not editable. */
  readOnly?: boolean;
  /** Desk on the left covered by something docked over it (the outline); the page keeps clear of it. */
  leftReservePx?: number;
  /** Whether a panel is docked on the right of the desk; centers between the outline and panel instead of on the full desk. */
  rightPanelDocked?: boolean;
  /** Told where the page's center sits on the desk, so the floating toolbar can sit under it. */
  onPagePlaced?: (placement: PagePlacement) => void;
}

export interface PagePlacement {
  /** Horizontal center of the page, from the desk's left edge. */
  centerPx: number;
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
): { zoom: number; pageLeft: number | undefined } {
  // Not measured yet: centered at full size.
  if (deskWidth <= 0) return { zoom: chosenZoom ?? 1, pageLeft: undefined };
  const left = Math.max(DESK_GUTTER_PX, leftReserve);
  const zoom = chosenZoom ?? Math.min(1, Math.max(0.25, (deskWidth - left - DESK_GUTTER_PX) / pageWidth));
  const width = pageWidth * zoom;
  // Whole pixels, so the paper's edges and text are not drawn at a half pixel.
  const pageLeft = rightDocked
    ? Math.round(left + Math.max(0, (deskWidth - left - DESK_GUTTER_PX - width) / 2))
    : Math.max(left, Math.round((deskWidth - width) / 2));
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
  leftReservePx = 0,
  rightPanelDocked = false,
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
  const [deskWidth, setDeskWidth] = useState(0);
  useEffect(() => {
    const canvas = scrollContainerRef.current;
    if (!canvas || typeof ResizeObserver === 'undefined') return;
    const measure = () => setDeskWidth(canvas.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [scrollContainerRef]);
  const chosenZoom = usePageZoom((state) => state.zoom);
  const setChosenZoom = usePageZoom((state) => state.setZoom);
  const { zoom, pageLeft } = useMemo(
    () => placePage(deskWidth, geometry.widthPx, leftReservePx, chosenZoom, rightPanelDocked),
    [deskWidth, geometry.widthPx, leftReservePx, chosenZoom, rightPanelDocked],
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
  useEffect(() => {
    if (deskWidth <= 0) return;
    const width = geometry.widthPx * zoom;
    onPagePlaced?.({
      centerPx: pageLeft === undefined ? deskWidth / 2 : pageLeft + width / 2,
      deskWidthPx: deskWidth,
      rightReservePx: deskWidth >= ZOOM_CONTROL_MIN_DESK_PX ? ZOOM_CONTROL_RESERVE_PX : 0,
    });
  }, [deskWidth, geometry.widthPx, zoom, pageLeft, onPagePlaced]);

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
  const variables = useDocumentStore((state) => state.variables);
  // Typst draws the pages: every sheet is the page the PDF prints, and the editable content above it draws nothing a page shows.
  const { drawings, carets } = useTypstPages(editor, true);
  const painted = drawings.some(Boolean);
  const pageCount = usePageLayout({
    editor,
    sheetRef,
    geometry,
    zoom,
    chapterBreaks: publishing?.chapterBreaks === true,
    revision: sheetCss + front.coverHtml + front.frontHtml,
    painted,
  });

  usePaintedPlacement({ editor, sheetRef, geometry, zoom, enabled: painted });
  const typstPageCount = useStore(engineLayoutStore(editor), (state) => state.map?.pageCount);
  const sheetCount = painted && typstPageCount ? typstPageCount : pageCount;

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
    {/* Typst lays the document out after each edit; the page view follows its pages and lines. */}
    <EngineLayoutSync editor={editor} title={title} publishing={publishing ?? {}} variables={variables} />
    <div
      ref={setCanvasRef}
      {...{ [UNDERLEAF_EDITOR_SCROLL_ATTRIBUTE]: editor.meta.uid ?? 'underleaf-editor' }}
      className="group/canvas absolute inset-0 overflow-x-auto overflow-y-auto bg-transparent selection:bg-brand/25 motion-reduce:scroll-auto"
    >
      <style>{sheetCss}</style>
      <style>{TYPST_PAINT_CSS}</style>
      {/* Top room clears the header the canvas runs under, then the page (and its shadow) stays clear of the fade; bottom room clears the floating toolbar. */}
      <main className="pb-28" style={{ paddingTop: `calc(4rem + ${HEADER_PX}px)`, width: geometry.widthPx * zoom, height: sheetHeight > 0 ? `calc(${sheetHeight * zoom}px + 11rem)` : undefined, marginLeft: pageLeft ?? 'auto', marginRight: pageLeft === undefined ? 'auto' : undefined }}>
        <div
          ref={sheetRef}
          className="ul-sheet relative"
          data-dark-paper={darkPaper || undefined}
          data-typst-painted={painted || undefined}
          data-typst-debug={painted && typstPaintDebug() ? '' : undefined}
          // Scaled, never zoomed: CSS zoom lays the text out again at the zoomed size,
          // and WebKit (the Mac app) rounds each line there, so lines crept against
          // the pages as the zoom changed. A transform keeps print layout at every zoom.
          style={{ width: geometry.widthPx, minHeight: sheetCount * geometry.periodPx - (geometry.periodPx - geometry.heightPx), transform: zoom === 1 ? undefined : `scale(${zoom})`, transformOrigin: '0 0' }}
          onMouseDown={focusEnd}
        >
          <TypstCaretLayer editor={editor} sheetRef={sheetRef} geometry={geometry} zoom={zoom} carets={carets} enabled={painted} />
          <PageSheets count={sheetCount} geometry={geometry} publishing={publishing} title={title} hasCover={hasCover} coverPages={coverPages} sections={sections} drawings={drawings} />
          {hasCover && (
            // A full-bleed cover pads itself (print's `.ul-cover`) on a sheet with no margin.
            <div data-typst-ghost="">
              <CoverPageSheet html={front.coverHtml} editable={coverEditable} style={{ height: geometry.periodPx, padding: coverBleed ? 0 : geometry.marginPx }} />
            </div>
          )}
          <div className="ul-body relative">
            {front.frontHtml && (
              <div data-typst-ghost="">
                <TitleBlockSheet editable={coverEditable} staticHtml={front.frontHtml} style={{ padding: `${geometry.marginPx}px ${geometry.marginPx}px 0` }} />
              </div>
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
                // Typst draws the text, so the browser's squiggles would sit under the wrong words.
                spellCheck={!painted}
                // The browser would scroll to the invisible layer's caret, which is not where Typst set it; TypstCaretLayer reveals its own.
                scrollSelectionIntoView={painted ? noScroll : undefined}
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
    {deskWidth >= ZOOM_CONTROL_MIN_DESK_PX && <ZoomControl shownZoom={zoom} className="absolute right-4 bottom-4 z-40" />}
    </>
  );
}
