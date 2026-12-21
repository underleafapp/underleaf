import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { CaretDownIcon, FilesIcon } from '@underleaf/document-export/product-icons';

import { RelatedDocuments } from './related-documents';
import { HEADER_PX } from '@/components/progressive-fade';
import { cn } from '@/lib/utils';
import { OutlineList, useActiveOutlineUrl, useOutlineItems } from './outline-rail';

/** The most marks drawn; a longer outline is still whole in the card. */
const MAX_MARKS = 28;
/** The card stays this long after the pointer leaves, so crossing the gap to it does not close it. */
const CLOSE_DELAY_MS = 220;

/**
 * Claude Docs-style edge outline: a delicate column of horizontal notch marks
 * at the desk edge (darker & wider on the active section). Hovering opens a
 * translucent rounded card with headings; the optional `[tabs] ⌄` toggle pins
 * the borderless Tabs column open.
 */
export function OutlineHover({
  side,
  scrollContainerRef,
  relatedPath,
  onExpandTabs,
}: {
  relatedPath?: string | undefined;
  side: 'left' | 'right';
  scrollContainerRef: RefObject<HTMLElement | null>;
  onExpandTabs?: () => void;
}) {
  const items = useOutlineItems();
  const headings = useMemo(() => items.filter((item) => item.kind === 'heading'), [items]);
  const marks = useMemo(() => (headings.length > 0 ? headings : items).slice(0, MAX_MARKS), [headings, items]);
  const urls = useMemo(() => marks.map((item) => item.url), [marks]);
  const [activeUrl] = useActiveOutlineUrl(scrollContainerRef, urls);
  const [open, setOpen] = useState(false);
  const closeTimer = useRef(0);
  const holder = useRef<HTMLDivElement>(null);
  useEffect(() => () => window.clearTimeout(closeTimer.current), []);
  useEffect(() => {
    if (!open) return;
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    const away = (event: PointerEvent) => {
      if (!holder.current?.contains(event.target as Node)) setOpen(false);
    };
    window.addEventListener('keydown', key);
    window.addEventListener('pointerdown', away, true);
    return () => {
      window.removeEventListener('keydown', key);
      window.removeEventListener('pointerdown', away, true);
    };
  }, [open]);
  if (!marks.length && !relatedPath && !onExpandTabs) return null;
  const show = () => {
    window.clearTimeout(closeTimer.current);
    setOpen(true);
  };
  const hideSoon = () => {
    window.clearTimeout(closeTimer.current);
    closeTimer.current = window.setTimeout(() => setOpen(false), CLOSE_DELAY_MS);
  };
  return (
    <>
      {onExpandTabs && (
        <button
          type="button"
          data-underleaf-ui
          aria-label="Show tabs"
          title="Show tabs"
          onClick={onExpandTabs}
          className={cn(
            'absolute z-30 flex h-7 items-center gap-0.5 rounded-lg px-1.5 text-muted-foreground transition-colors hover:bg-fill-hover hover:text-foreground print:hidden',
            side === 'left' ? 'left-3.5' : 'right-3.5',
          )}
          style={{ top: HEADER_PX + 8 }}
        >
          <FilesIcon className="size-4" />
          <CaretDownIcon className="size-3" />
        </button>
      )}
      {(marks.length > 0 || relatedPath) && (
        <div
          ref={holder}
          role="complementary"
          aria-label="Document outline"
          data-underleaf-ui
          className={cn('absolute z-30 print:hidden', side === 'left' ? 'left-3' : 'right-3')}
          style={{ top: `calc(50% - ${Math.min(marks.length, 16) * 4}px)` }}
          onPointerEnter={(event) => { if (event.pointerType === 'mouse') show(); }}
          onPointerLeave={(event) => { if (event.pointerType === 'mouse' && !holder.current?.contains(document.activeElement)) hideSoon(); }}
        >
          <button
            type="button"
            aria-label="Document outline"
            aria-expanded={open}
            onClick={() => setOpen((current) => !current)}
            className={cn('flex flex-col gap-[7px] rounded-md px-2 py-2.5 transition-colors hover:bg-fill-hover/60 focus-visible:bg-fill-hover focus-visible:outline-none', side === 'left' ? 'items-start' : 'items-end')}
          >
            {!marks.length && <FilesIcon className="size-4 text-muted-foreground" />}
            {marks.map((item) => {
              const active = item.url === activeUrl;
              return (
                <span
                  key={item.url}
                  aria-hidden
                  className={cn(
                    'block rounded-full transition-all',
                    active ? 'h-[2px] bg-foreground' : 'h-[1.5px] bg-ink-faint/55',
                  )}
                  style={{ width: active ? 16 : Math.max(6, 12 - Math.min(item.level, 3) * 2) }}
                />
              );
            })}
          </button>
          {open && (
            <aside
              aria-label="Document outline"
              className={cn(
                'surface-floating absolute top-1/2 flex max-h-[min(32rem,calc(100dvh-10rem))] w-60 -translate-y-1/2 flex-col overflow-hidden rounded-xl',
                side === 'left' ? 'left-0' : 'right-0',
              )}
            >
              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3 [scrollbar-width:thin]">
                <OutlineList scrollContainerRef={scrollContainerRef} onItemClick={() => setOpen(false)} />
                {relatedPath && <div className="mt-3 border-t border-line pt-2"><RelatedDocuments key={relatedPath} path={relatedPath} /></div>}
              </div>
            </aside>
          )}
        </div>
      )}
    </>
  );
}
