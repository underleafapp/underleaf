import { useEffect, useRef } from 'react';

import { Minus, Plus } from '@/components/ui/icons';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { stepZoom, usePageZoom } from './zoom-store';

const MOD = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl+';

type ZoomWindow = { underleafZoom?: { step(direction: 1 | -1): void; fit(): void } };

/** The page's zoom, while the page view has one. */
export const currentZoomHook = () => (window as ZoomWindow).underleafZoom;

/**
 * Cmd/Ctrl with +, - and 0 zoom the page instead of the whole browser tab,
 * as in other document editors. `shownZoom` is the scale on screen now.
 */
export function usePageZoomShortcuts(shownZoom: number, enabled = true) {
  const setZoom = usePageZoom((state) => state.setZoom);
  const shown = useRef(shownZoom);
  shown.current = shownZoom;
  // The desktop app's View menu (Zoom In, Zoom Out, Actual Size) calls these; see apps/tauri/src-tauri/src/menu.rs.
  useEffect(() => {
    // The continuous view is always at full size: the menu's zoom items and the shortcuts are left to the browser.
    if (!enabled) return;
    const target = window as ZoomWindow;
    target.underleafZoom = { step: (direction) => setZoom(stepZoom(shown.current, direction)), fit: () => setZoom(null) };
    return () => { delete target.underleafZoom; };
  }, [setZoom, enabled]);
  useEffect(() => {
    if (!enabled) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey) return;
      if (event.key === '=' || event.key === '+') setZoom(stepZoom(shownZoom, 1));
      else if (event.key === '-' || event.key === '_') setZoom(stepZoom(shownZoom, -1));
      else if (event.key === '0') setZoom(null);
      else return;
      event.preventDefault();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [setZoom, shownZoom, enabled]);
}

/**
 * Zoom out, the scale (click to fit the window again), zoom in. Sits at the desk's bottom right, after `leading` (the
 * view switch); without `zoomable` (the continuous view, always at full size) only `leading` shows.
 */
export function ZoomControl({ shownZoom, className, style, leading, zoomable = true }: { shownZoom: number; className?: string; style?: React.CSSProperties; leading?: React.ReactNode; zoomable?: boolean }) {
  const zoom = usePageZoom((state) => state.zoom);
  const setZoom = usePageZoom((state) => state.setZoom);
  const percent = `${Math.round(shownZoom * 100)}%`;
  const button = 'flex h-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-fill-hover hover:text-foreground disabled:pointer-events-none disabled:opacity-40';

  return (
    <div
      role="group"
      aria-label={zoomable ? 'Zoom' : 'View'}
      style={style}
      className={cn('native-toolbar pointer-events-auto flex items-center gap-0.5 print:hidden', className)}
    >
      {leading}
      {leading && zoomable && <span aria-hidden="true" className="mx-0.5 h-4 w-px bg-line" />}
      {zoomable && (<>
      <Tooltip>
        <TooltipTrigger asChild>
          <button type="button" aria-label="Zoom out" className={cn(button, 'w-7')} disabled={shownZoom <= stepZoom(shownZoom, -1)} onClick={() => setZoom(stepZoom(shownZoom, -1))}>
            <Minus className="size-3.5" />
          </button>
        </TooltipTrigger>
        <TooltipContent>Zoom out ({MOD}-)</TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger asChild>
          <button type="button" aria-label={zoom === null ? `Zoom ${percent}, fitted to the window` : `Zoom ${percent}, fit to window`} className={cn(button, 'min-w-12 px-1 text-xs tabular-nums')} onClick={() => setZoom(null)}>
            {percent}
          </button>
        </TooltipTrigger>
        <TooltipContent>{zoom === null ? 'Fitted to the window' : `Fit to window (${MOD}0)`}</TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger asChild>
          <button type="button" aria-label="Zoom in" className={cn(button, 'w-7')} disabled={shownZoom >= stepZoom(shownZoom, 1)} onClick={() => setZoom(stepZoom(shownZoom, 1))}>
            <Plus className="size-3.5" />
          </button>
        </TooltipTrigger>
        <TooltipContent>Zoom in ({MOD}+)</TooltipContent>
      </Tooltip>
      </>)}
    </div>
  );
}
