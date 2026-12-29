import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import type { SidebarSide } from '@/features/page-settings/sidebar-side';
import { PRINT_MODE } from '@/lib/print-mode';
import { clampZoom, useViewZoom } from './zoom-store';
import { zoomLayout } from './zoom-control';

export interface PagePlacement {
  /** Horizontal center of the page's visible part, from the left edge of the desk beside the panel. */
  centerPx: number;
  deskWidthPx: number;
  /** Desk on the right kept clear for the zoom buttons, so the toolbar never runs under them. */
  rightReservePx: number;
}

/** Desk left on each side of the sheet when the window is narrower than the paper. */
const DESK_GUTTER_PX = 12;
/** The narrowest text margin in the continuous view, where a narrow window (a phone) gets the whole width. */
const CONTINUOUS_MIN_MARGIN_PX = 18;
/**
 * Width and margin of the continuous view's column in `room` px of desk: the paper's width and margins when they fit.
 * With less room the margins give way first, so the lines keep their breaks; then the column runs edge to edge and
 * the text reflows rather than scaling down.
 */
export function continuousColumn(room: number, paperWidth: number, paperMargin: number): { widthPx: number; marginPx: number; fluid: boolean } {
  if (room <= 0 || room >= paperWidth + 2 * DESK_GUTTER_PX) return { widthPx: paperWidth, marginPx: paperMargin, fluid: false };
  const widthPx = Math.max(240, Math.round(room));
  const spare = (widthPx - (paperWidth - 2 * paperMargin)) / 2;
  const narrowest = Math.max(CONTINUOUS_MIN_MARGIN_PX, widthPx * 0.06);
  return { widthPx, marginPx: Math.min(paperMargin, spare >= narrowest ? spare : Math.round(narrowest)), fluid: true };
}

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

type CanvasRef = RefObject<HTMLDivElement | null>;

function useCanvasZoom(scrollContainerRef: CanvasRef, zoom: number, continuous: boolean, hideViewControls: boolean, setChosenZoom: (zoom: number) => void) {
  // Keep the line in the middle of the window in place while the pages' zoom changes. In the continuous view, where
  // zooming wraps the lines again, KeepPlace holds the line the person is on.
  const previousZoom = useRef(zoom);
  useLayoutEffect(() => {
    const canvas = scrollContainerRef.current;
    const before = previousZoom.current;
    previousZoom.current = zoom;
    if (!canvas || before === zoom || continuous) return;
    const ratio = zoom / before;
    const middle = canvas.clientHeight / 2;
    canvas.scrollTop = (canvas.scrollTop + middle) * ratio - middle;
    if (canvas.scrollWidth > canvas.clientWidth) {
      const center = canvas.clientWidth / 2;
      canvas.scrollLeft = (canvas.scrollLeft + center) * ratio - center;
    }
  }, [zoom, continuous, scrollContainerRef]);

  // A pinch on a trackpad (and Ctrl with the scroll wheel) zooms the page, not the browser tab.
  const zoomRef = useRef(zoom);
  useEffect(() => { zoomRef.current = zoom; }, [zoom]);
  useEffect(() => {
    const canvas = scrollContainerRef.current;
    if (!canvas) return;
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey || (continuous && hideViewControls)) return;
      event.preventDefault();
      setChosenZoom(clampZoom(zoomRef.current * Math.exp(-event.deltaY * 0.01)));
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, [scrollContainerRef, setChosenZoom, continuous, hideViewControls]);
}

interface PlacementInput {
  scrollContainerRef: CanvasRef;
  panelPx: number;
  panelSide: SidebarSide;
  outlinePx: number;
  continuous: boolean;
  hideViewControls: boolean;
  geometry: { widthPx: number; marginPx: number };
  version: boolean;
  instant?: boolean;
  onPagePlaced?: (placement: PagePlacement) => void;
}

export function usePagePlacement({ scrollContainerRef, panelPx, panelSide, outlinePx, continuous, hideViewControls, geometry, version, instant, onPagePlaced }: PlacementInput) {
  // The page sits centered on the desk (and only slides right to clear the
  // outline), or centered between the outline and the right panel when docked.
  // Only a page the person zoomed past the desk scrolls sideways.
  // The desk is the whole width under the canvas, side panel included: the canvas itself
  // narrows to clear the panel only while the page fits beside it.
  const [fullDeskWidth, setFullDeskWidth] = useState(0);
  useEffect(() => {
    const canvas = scrollContainerRef.current;
    const desk = canvas?.parentElement;
    if (!canvas || !desk || typeof ResizeObserver === 'undefined') return;
    // Less the canvas's scrollbar, where scrollbars take room, or a page as wide as the desk also scrolls sideways.
    const measure = () => setFullDeskWidth(desk.clientWidth - (canvas.offsetWidth - canvas.clientWidth));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(desk);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [scrollContainerRef]);
  const deskWidth = Math.max(0, fullDeskWidth - panelPx);
  const outlineLeft = panelSide === 'right' ? outlinePx : 0;
  const outlineRight = panelSide === 'left' ? outlinePx : 0;
  // The shared view has no zoom of its own: a browser zooms it like any page.
  const [viewZoom, setChosenZoom] = useViewZoom(continuous);
  const chosenZoom = continuous && hideViewControls ? null : viewZoom;
  const textZoom = chosenZoom ?? 1;
  // The continuous view is a column that narrows with the window instead of scaling; zoomed, its text is drawn larger
  // in the same room and wraps again (features/page-view).
  const column = useMemo(
    () => continuous ? continuousColumn(fullDeskWidth > 0 ? (deskWidth - outlineLeft - outlineRight) / textZoom : 0, geometry.widthPx, geometry.marginPx) : { widthPx: geometry.widthPx, marginPx: geometry.marginPx, fluid: false },
    [continuous, fullDeskWidth, deskWidth, outlineLeft, outlineRight, textZoom, geometry.widthPx, geometry.marginPx],
  );
  const sheetWidthPx = column.widthPx;
  const marginPx = column.marginPx;
  const { zoom, pageLeft } = useMemo(
    () => PRINT_MODE
      ? { zoom: 1, pageLeft: 0 }
      : continuous
        ? (column.fluid ? { zoom: textZoom, pageLeft: outlineLeft } : placePage(fullDeskWidth > 0 ? deskWidth : 0, sheetWidthPx, outlineLeft, textZoom, panelPx > 0, outlineRight))
        : placePage(fullDeskWidth > 0 ? deskWidth : 0, geometry.widthPx, outlineLeft, chosenZoom, panelPx > 0, outlineRight),
    [continuous, column.fluid, sheetWidthPx, fullDeskWidth, deskWidth, geometry.widthPx, outlineLeft, outlineRight, chosenZoom, textZoom, panelPx],
  );
  useCanvasZoom(scrollContainerRef, zoom, continuous, hideViewControls, setChosenZoom);
  const zoomButtons = PRINT_MODE || hideViewControls || version ? { layout: undefined, reserve: 0 } : zoomLayout(deskWidth);
  // The page glides to its new place while the panel's edge travels, and only then: a page
  // that eased on every window resize or zoom would trail behind the window.
  // Known in the same render as the change, so the move itself is the one that eases.
  const [settledPanelPx, setSettledPanelPx] = useState(panelPx);
  const gliding = !instant && panelPx !== settledPanelPx;
  useEffect(() => {
    if (settledPanelPx === panelPx) return;
    const canvas = scrollContainerRef.current;
    const main = canvas?.querySelector(':scope > main');
    const backdrop = canvas?.parentElement?.querySelector(':scope > [data-continuous-backdrop]');
    const transitions = gliding ? [canvas, main, backdrop].flatMap(node => node?.getAnimations?.() ?? []) : [];
    if (!transitions.length) {
      setSettledPanelPx(panelPx);
      return;
    }
    let active = true;
    void Promise.allSettled(transitions.map(animation => animation.finished)).then(() => {
      if (active) setSettledPanelPx(panelPx);
    });
    return () => { active = false; };
  }, [panelPx, settledPanelPx, gliding, scrollContainerRef]);
  // The page is placed in the room beside the panel; the canvas under it spans the whole window. Room past the page's
  // right edge as wide as a right-hand panel lets a wide page scroll out from under it.
  const leftPanelPx = panelSide === 'left' ? panelPx : 0;
  const pageOverflows = !column.fluid && pageLeft !== undefined && pageLeft + sheetWidthPx * zoom > deskWidth - DESK_GUTTER_PX;
  const rightPanelPx = panelSide === 'right' && pageOverflows ? panelPx + DESK_GUTTER_PX : 0;
  useEffect(() => {
    if (deskWidth <= 0) return;
    const width = sheetWidthPx * zoom;
    onPagePlaced?.({
      centerPx: pageLeft === undefined ? deskWidth / 2 : (Math.max(0, pageLeft) + Math.min(deskWidth, pageLeft + width)) / 2,
      deskWidthPx: deskWidth,
      rightReservePx: zoomButtons.reserve,
    });
  }, [deskWidth, sheetWidthPx, zoom, pageLeft, onPagePlaced, zoomButtons.reserve]);

  return { sheetWidthPx, marginPx, zoom, pageLeft, column, zoomButtons, gliding, leftPanelPx, rightPanelPx };
}
