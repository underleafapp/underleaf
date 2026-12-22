import { useEffect } from 'react';
import { FileTextIcon, RowsIcon } from '@underleaf/document-export/product-icons';

import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { usePageViewMode } from './view-mode-store';

/** The desktop app's View menu switches the view through this (apps/desktop/src/menu.ts). */
export function useViewModeMenuHook(enabled = true) {
  const setMode = usePageViewMode((state) => state.setMode);
  useEffect(() => {
    if (!enabled) return;
    const target = window as { underleafViewMode?: { toggle(): void } };
    target.underleafViewMode = { toggle: () => setMode(usePageViewMode.getState().mode === 'continuous' ? 'pages' : 'continuous') };
    return () => { delete target.underleafViewMode; };
  }, [setMode, enabled]);
}

/**
 * Pages or continuous: two buttons at the start of the zoom group at the desk's bottom right (ZoomControl). Pages show
 * what prints; the continuous view lets the document run on like a web page.
 */
export function ViewModeToggle() {
  const mode = usePageViewMode((state) => state.mode);
  const setMode = usePageViewMode((state) => state.setMode);
  const button = 'flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-fill-hover hover:text-foreground aria-pressed:bg-fill-selected aria-pressed:text-foreground';
  return (
    <div role="group" aria-label="View" className="flex items-center gap-0.5">
      <Tooltip>
        <TooltipTrigger asChild>
          <button type="button" aria-label="Pages" aria-pressed={mode === 'pages'} className={button} onClick={() => setMode('pages')}>
            <FileTextIcon className="size-3.5" />
          </button>
        </TooltipTrigger>
        <TooltipContent>Pages, as the PDF prints</TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger asChild>
          <button type="button" aria-label="Continuous" aria-pressed={mode === 'continuous'} className={button} onClick={() => setMode('continuous')}>
            <RowsIcon className="size-3.5" />
          </button>
        </TooltipTrigger>
        <TooltipContent>Continuous, with no page breaks</TooltipContent>
      </Tooltip>
    </div>
  );
}
