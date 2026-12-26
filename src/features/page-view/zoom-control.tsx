import { useEffect, useRef } from 'react';

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { ChevronDown, MinusIcon, PlusIcon } from '@/components/ui/icons';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { modDisplay } from '@/lib/platform';
import { cn } from '@/lib/utils';
import { ViewModeToggle } from './view-mode-toggle';
import { usePageViewMode, type PageViewMode } from './view-mode-store';
import { stepZoom, useViewZoom } from './zoom-store';

type ZoomWindow = { underleafZoom?: { step(direction: 1 | -1): void; fit(): void } };

/** The page's zoom, while the page view has one. */
export const currentZoomHook = () => (window as ZoomWindow).underleafZoom;

/**
 * How much room the buttons take at the desk's bottom right: all of them, one percentage with the rest in its menu, or
 * only the percentage with the view switch in its menu too. Below `min` (a phone) there are none.
 */
const LAYOUTS = [
  { layout: 'full', min: 960, reserve: 218 },
  { layout: 'compact', min: 600, reserve: 168 },
  { layout: 'button', min: 420, reserve: 100 },
] as const;
type ZoomLayout = (typeof LAYOUTS)[number]['layout'];

/** The buttons' layout on a desk `deskWidth` wide, and the desk kept clear for them (from its right edge). */
export function zoomLayout(deskWidth: number): { layout: ZoomLayout | undefined; reserve: number } {
  return LAYOUTS.find(({ min }) => deskWidth >= min) ?? { layout: undefined, reserve: 0 };
}

/** Cmd or Ctrl with one key, as this platform writes it. */
const withMod = (key: string) => modDisplay('Cmd+0').replace('0', key);

/** What the menu offers besides the steps. */
const PRESETS = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;

/**
 * Cmd/Ctrl with +, - and 0 zoom the page instead of the whole browser tab,
 * as in other document editors. `shownZoom` is the scale on screen now.
 */
export function usePageZoomShortcuts(shownZoom: number, continuous: boolean, enabled = true) {
  const [, setZoom] = useViewZoom(continuous);
  const shown = useRef(shownZoom);
  shown.current = shownZoom;
  // The desktop app's View menu (Zoom In, Zoom Out, Fit to Window) calls these; see apps/desktop/src/menu.ts.
  useEffect(() => {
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
 * The view switch and the zoom at the desk's bottom right. The percentage is always there and opens a menu with every
 * choice; a wide desk has − and + beside it. In the continuous view zooming makes the text larger and wraps its lines
 * again, without changing the document.
 */
export function ZoomControl({ shownZoom, layout, continuous, className, style }: { shownZoom: number; layout: ZoomLayout; continuous: boolean; className?: string; style?: React.CSSProperties }) {
  const [zoom, setZoom] = useViewZoom(continuous);
  const percent = `${Math.round(shownZoom * 100)}%`;
  const button = 'flex h-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-fill-hover hover:text-foreground disabled:pointer-events-none disabled:opacity-40';
  const smaller = stepZoom(shownZoom, -1);
  const larger = stepZoom(shownZoom, 1);
  const step = (label: string, keys: string, to: number, disabled: boolean, icon: React.ReactNode) => (
    <Tooltip>
      <TooltipTrigger asChild>
        <button type="button" aria-label={label} className={cn(button, 'w-7')} disabled={disabled} onClick={() => setZoom(to)}>{icon}</button>
      </TooltipTrigger>
      <TooltipContent>{label} ({withMod(keys)})</TooltipContent>
    </Tooltip>
  );

  return (
    <div
      role="group"
      aria-label="Zoom"
      style={style}
      className={cn('native-toolbar pointer-events-auto flex items-center gap-0.5 print:hidden', className)}
      // A click here leaves the caret in the page, so what is typed after zooming or switching views goes in.
      onMouseDown={(event) => { if (!(event.target as Element).closest('[aria-haspopup]')) event.preventDefault(); }}
    >
      {layout !== 'button' && (
        <>
          <ViewModeToggle />
          <span aria-hidden="true" className="mx-0.5 h-4 w-px bg-line" />
        </>
      )}
      {layout === 'full' && step('Zoom out', '-', smaller, shownZoom <= smaller, <MinusIcon className="size-3.5" />)}
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <button type="button" aria-label={`Zoom ${percent}`} className={cn(button, 'gap-0.5 px-1.5 text-xs tabular-nums aria-expanded:bg-fill-selected aria-expanded:text-foreground')}>
            {percent}
            <ChevronDown className="size-3" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" side="top" className="min-w-48">
          <DropdownMenuItem disabled={shownZoom >= larger} onSelect={() => setZoom(larger)}>Zoom In<DropdownMenuShortcut>{withMod('+')}</DropdownMenuShortcut></DropdownMenuItem>
          <DropdownMenuItem disabled={shownZoom <= smaller} onSelect={() => setZoom(smaller)}>Zoom Out<DropdownMenuShortcut>{withMod('-')}</DropdownMenuShortcut></DropdownMenuItem>
          <DropdownMenuItem disabled={zoom === null} onSelect={() => setZoom(null)}>{continuous ? 'Actual Size' : 'Fit to Window'}<DropdownMenuShortcut>{withMod('0')}</DropdownMenuShortcut></DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuRadioGroup value={String(Math.round(shownZoom * 100) / 100)} onValueChange={(value) => setZoom(Number(value))}>
            {PRESETS.map((preset) => <DropdownMenuRadioItem key={preset} value={String(preset)} closeOnClick>{Math.round(preset * 100)}%</DropdownMenuRadioItem>)}
          </DropdownMenuRadioGroup>
          {layout === 'button' && <ViewModeItems />}
        </DropdownMenuContent>
      </DropdownMenu>
      {layout === 'full' && step('Zoom in', '+', larger, shownZoom >= larger, <PlusIcon className="size-3.5" />)}
    </div>
  );
}

function ViewModeItems() {
  const mode = usePageViewMode((state) => state.mode);
  const setMode = usePageViewMode((state) => state.setMode);
  return (
    <>
      <DropdownMenuSeparator />
      <DropdownMenuRadioGroup value={mode} onValueChange={(value) => setMode(value as PageViewMode)}>
        <DropdownMenuRadioItem value="pages" closeOnClick>Pages</DropdownMenuRadioItem>
        <DropdownMenuRadioItem value="continuous" closeOnClick>Continuous</DropdownMenuRadioItem>
      </DropdownMenuRadioGroup>
    </>
  );
}
