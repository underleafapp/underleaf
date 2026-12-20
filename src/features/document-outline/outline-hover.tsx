import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';

import { FilesIcon } from '@underleaf/document-export/product-icons';
import { RelatedDocuments } from './related-documents';
import { HEADER_PX } from '@/components/progressive-fade';
import { cn } from '@/lib/utils';
import { OutlineList, useActiveOutlineUrl, useOutlineItems } from './outline-rail';

/** The most marks drawn; a longer outline is still whole in the card. */
const MAX_MARKS = 28;
/** The card stays this long after the pointer leaves, so crossing the gap to it does not close it. */
const CLOSE_DELAY_MS = 220;

/**
 * The outline for windows too narrow for the rail beside the page (an agent app's browser pane, a small
 * window): a column of short marks at the desk's edge, one per heading, the one at the top of the window
 * darker. Pointing at it (or focusing it, or a click) opens the full outline in a floating card; a click on an
 * entry jumps to it and closes the card.
 */
export function OutlineHover({ side, scrollContainerRef, relatedPath, flushTop = false }: { relatedPath?: string | undefined; side: 'left' | 'right'; flushTop?: boolean; scrollContainerRef: RefObject<HTMLElement | null> }) {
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
  if (!marks.length && !relatedPath) return null;
  const show = () => {
    window.clearTimeout(closeTimer.current);
    setOpen(true);
  };
  const hideSoon = () => {
    window.clearTimeout(closeTimer.current);
    closeTimer.current = window.setTimeout(() => setOpen(false), CLOSE_DELAY_MS);
  };
  return (
    <div
      ref={holder}
      data-underleaf-ui
      className={cn('absolute z-30 print:hidden', side === 'left' ? 'left-1.5' : 'right-1.5')}
      style={{ top: flushTop ? '1rem' : `calc(4rem + ${HEADER_PX}px)` }}
      onPointerEnter={(event) => { if (event.pointerType === 'mouse') show(); }}
      onPointerLeave={(event) => { if (event.pointerType === 'mouse' && !holder.current?.contains(document.activeElement)) hideSoon(); }}
    >
      <button
        type="button"
        aria-label="Document outline"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
        className={cn('flex flex-col gap-[6px] rounded-md px-1.5 py-2 transition-colors hover:bg-fill-hover focus-visible:bg-fill-hover focus-visible:outline-none', side === 'left' ? 'items-start' : 'items-end')}
      >
        {!marks.length && <FilesIcon className="size-4 text-muted-foreground" />}
        {marks.map((item) => (
          <span
            key={item.url}
            aria-hidden
            className={cn('block h-[2px] rounded-full transition-colors', item.url === activeUrl ? 'bg-foreground' : 'bg-ink-faint/60')}
            style={{ width: 12 - Math.min(item.level, 2) * 3 }}
          />
        ))}
      </button>
      {open && (
        <aside
          aria-label="Document outline"
          className={cn('surface-floating absolute top-0 flex max-h-[min(32rem,calc(100dvh-10rem))] w-64 flex-col overflow-hidden rounded-lg', side === 'left' ? 'left-0' : 'right-0')}
        >
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3 [scrollbar-width:thin]">
            {relatedPath ? (
              <RelatedDocuments key={relatedPath} path={relatedPath}>
                <OutlineList scrollContainerRef={scrollContainerRef} onItemClick={() => setOpen(false)} />
              </RelatedDocuments>
            ) : (
              <OutlineList scrollContainerRef={scrollContainerRef} onItemClick={() => setOpen(false)} />
            )}
          </div>
        </aside>
      )}
    </div>
  );
}
