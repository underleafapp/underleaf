import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { useEditorSelector } from 'platejs/react';

import { cn } from '@/lib/utils';
import { extractStructuredOutline, findOutlineTarget, scrollToOutlineTarget, type StructuredOutlineItem } from './outline';

const OUTLINE_OPEN_KEY = 'underleaf:outline-open';
/**
 * Below this the outline opens as a sheet instead. Above it the outline stays
 * on the desk and the page moves right to clear it (an A4 page still fits at
 * full size at this width); the canvas keeps `OUTLINE_RAIL_RESERVE_PX` free.
 */
export const OUTLINE_RAIL_QUERY = '(min-width: 1100px)';
/** Desk the docked outline covers: its left inset, its width and a gap before the page. */
export const OUTLINE_RAIL_RESERVE_PX = 20 + 224 + 20;

/** Whether the outline is shown, remembered between documents and visits. Open by default. */
export function useOutlineOpen(): [boolean, (next: boolean | ((current: boolean) => boolean)) => void] {
  const [open, setOpen] = useState(() => {
    try {
      return window.localStorage.getItem(OUTLINE_OPEN_KEY) !== 'false';
    } catch {
      return true;
    }
  });
  useEffect(() => {
    try {
      window.localStorage.setItem(OUTLINE_OPEN_KEY, String(open));
    } catch {
      // Private windows: the choice lasts for this visit only.
    }
  }, [open]);
  return [open, setOpen];
}

/** True while the window matches a media query. */
export function useMediaQuery(media: string): boolean {
  const [matches, setMatches] = useState(() => typeof window.matchMedia === 'function' && window.matchMedia(media).matches);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia(media);
    const update = () => setMatches(query.matches);
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, [media]);
  return matches;
}

/** True while the window is wide enough to keep the outline beside the page. */
export function useOutlineRailFits(): boolean {
  return useMediaQuery(OUTLINE_RAIL_QUERY);
}

/**
 * The document outline on the desk beside the page: plain labels on the desk
 * itself, level with the top of the page. It stays while you write, and a
 * click jumps to the block without closing anything. The header's outline
 * button shows and hides it.
 */
export function OutlineRail({ children }: { children: ReactNode }) {
  return (
    <aside
      aria-label="Document outline"
      className="absolute top-6 left-5 z-30 flex max-h-[calc(100%-7.5rem)] w-56 flex-col print:hidden"
    >
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain [scrollbar-width:none]">{children}</div>
    </aside>
  );
}

function sameOutline(a: readonly StructuredOutlineItem[], b: readonly StructuredOutlineItem[]): boolean {
  return a.length === b.length && a.every((item, index) => {
    const other = b[index]!;
    return item.url === other.url && item.title === other.title && item.level === other.level;
  });
}

/** Headings and objects as a list of labels; the one at the top of the window is marked. */
export function OutlineList({ scrollContainerRef, onItemClick }: {
  scrollContainerRef: RefObject<HTMLElement | null>;
  onItemClick?: () => void;
}) {
  const previous = useRef<StructuredOutlineItem[]>([]);
  // Typing inside a paragraph leaves the outline as it was, so the list does not re-render per key.
  const items = useEditorSelector((editor) => {
    const next = extractStructuredOutline(editor.children);
    if (sameOutline(previous.current, next)) return previous.current;
    previous.current = next;
    return next;
  }, []);
  const [activeUrl, setActiveUrl] = useState<string | undefined>(undefined);
  const urls = useMemo(() => items.map((item) => item.url), [items]);
  // A clicked entry stays marked while its scroll runs: the block it lands on can sit
  // above the reading line together with the next one, which would otherwise win.
  const pinned = useRef<string | undefined>(undefined);

  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      if (pinned.current) {
        setActiveUrl(pinned.current);
        return;
      }
      const line = container.getBoundingClientRect().top + 140;
      let current: string | undefined = urls[0];
      for (const url of urls) {
        const target = findOutlineTarget(url);
        if (!target) continue;
        if (target.getBoundingClientRect().top > line) break;
        current = url;
      }
      setActiveUrl(current);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    const unpin = () => {
      pinned.current = undefined;
    };
    schedule();
    container.addEventListener('scroll', schedule, { passive: true });
    for (const type of ['wheel', 'touchstart', 'keydown', 'pointerdown'] as const) container.addEventListener(type, unpin, { passive: true });
    return () => {
      container.removeEventListener('scroll', schedule);
      for (const type of ['wheel', 'touchstart', 'keydown', 'pointerdown'] as const) container.removeEventListener(type, unpin);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [scrollContainerRef, urls]);

  if (items.length === 0) {
    return <p className="border-border border-l py-0.5 pl-3 text-muted-foreground/80 text-xs leading-relaxed">Headings, tables and figures appear here as you add them.</p>;
  }

  return (
    <nav aria-label="Document outline">
      {/* One rule down the side; the entry at the top of the window darkens its stretch of it. */}
      <ul className="flex flex-col border-border border-l">
        {items.map((item) => {
          const active = item.url === activeUrl;
          return (
            <li key={item.url}>
              <button
                type="button"
                aria-current={active ? 'location' : undefined}
                onClick={() => {
                  scrollToOutlineTarget(item.url);
                  pinned.current = item.url;
                  setActiveUrl(item.url);
                  onItemClick?.();
                }}
                style={{ paddingLeft: `${0.75 + Math.min(item.level, 4) * 0.75}rem` }}
                className={cn(
                  '-ml-px block w-full cursor-pointer truncate border-transparent border-l py-[3px] pr-2 text-left text-ui leading-5 transition-colors hover:text-foreground focus-visible:text-foreground focus-visible:outline-none',
                  item.kind === 'heading' ? 'text-muted-foreground' : 'text-muted-foreground/70 text-xs',
                  active && 'border-foreground text-foreground'
                )}
              >
                {item.title}
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
