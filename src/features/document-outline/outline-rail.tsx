import { HEADER_PX } from '@/components/progressive-fade';
import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { useEditorRef, useEditorSelector, type PlateEditor } from 'platejs/react';

import { cn } from '@/lib/utils';
import { extractStructuredOutline, findOutlineTarget, normalizedOutlineId, scrollToOutlineTarget, type StructuredOutlineItem } from './outline';
import { outlineEntryRange, planOutlineMove } from './outline-move';

const OUTLINE_DRAG_TYPE = 'application/x-underleaf-outline';

/** Moves an outline entry (a heading with its section, or one object) to before another, or to the end. */
export function moveOutlineEntry(editor: PlateEditor, fromId: string, beforeId: string | null): boolean {
  const move = planOutlineMove(editor.children, fromId, beforeId);
  if (!move) return false;
  const length = move.end - move.start + 1;
  editor.tf.withoutNormalizing(() => {
    for (let offset = 0; offset < length; offset++) {
      // Backward, each block keeps its index until moved; forward, the next one slides into `start`.
      const at = move.to < move.start ? move.start + offset : move.start;
      const to = move.to < move.start ? move.to + offset : move.to + length - 1;
      editor.tf.moveNodes({ at: [at], to: [to] });
    }
  });
  return true;
}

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
      className="absolute left-5 z-30 flex max-h-[calc(100%-10rem-52px)] w-56 flex-col print:hidden"
      style={{ top: `calc(4rem + ${HEADER_PX}px)` }}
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
  const editor = useEditorRef();
  const [activeUrl, setActiveUrl] = useState<string | undefined>(undefined);
  // The entry being dragged, the entries that go with it (a heading's section) and the gap it would drop into.
  const [dragUrl, setDragUrl] = useState<string | undefined>(undefined);
  const [dropGap, setDropGap] = useState<number | undefined>(undefined);
  const draggedUrls = useMemo(() => {
    if (!dragUrl) return new Set<string>();
    const range = outlineEntryRange(editor.children, normalizedOutlineId(dragUrl));
    if (!range) return new Set<string>();
    const ids = new Set(editor.children.slice(range.start, range.end + 1).map((node) => String(node.id ?? '')));
    return new Set(items.filter((item) => ids.has(normalizedOutlineId(item.url))).map((item) => item.url));
  }, [dragUrl, editor, items]);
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
      <ul
        className="relative flex flex-col border-border border-l"
        onDragEnter={(event) => {
          if (!dragUrl) return;
          event.preventDefault();
          event.stopPropagation();
        }}
        onDragOver={(event) => {
          if (!dragUrl || !event.dataTransfer.types.includes(OUTLINE_DRAG_TYPE)) return;
          // The editor's block drag-and-drop refuses drags it did not start, from the window; keep this one to the list.
          event.preventDefault();
          event.stopPropagation();
          event.dataTransfer.dropEffect = 'move';
          const rows = Array.from(event.currentTarget.children) as HTMLElement[];
          let gap = rows.length;
          for (const [index, row] of rows.entries()) {
            const box = row.getBoundingClientRect();
            if (event.clientY < box.top + box.height / 2) {
              gap = index;
              break;
            }
          }
          const before = items[gap];
          const moves = planOutlineMove(editor.children, normalizedOutlineId(dragUrl), before ? normalizedOutlineId(before.url) : null);
          setDropGap(moves ? gap : undefined);
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropGap(undefined);
        }}
        onDrop={(event) => {
          if (!dragUrl || dropGap === undefined) return;
          event.preventDefault();
          event.stopPropagation();
          const before = items[dropGap];
          moveOutlineEntry(editor, normalizedOutlineId(dragUrl), before ? normalizedOutlineId(before.url) : null);
          setDragUrl(undefined);
          setDropGap(undefined);
        }}
      >
        {items.map((item, index) => {
          const active = item.url === activeUrl;
          const dragged = draggedUrls.has(item.url);
          return (
            <li key={item.url} className="relative">
              {dropGap === index && <DropLine level={item.level} edge="top" />}
              {dropGap === items.length && index === items.length - 1 && <DropLine level={0} edge="bottom" />}
              <button
                type="button"
                draggable
                onDragStart={(event) => {
                  event.dataTransfer.effectAllowed = 'move';
                  event.dataTransfer.setData(OUTLINE_DRAG_TYPE, item.url);
                  setDragUrl(item.url);
                }}
                onDragEnd={() => {
                  setDragUrl(undefined);
                  setDropGap(undefined);
                }}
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
                  active && 'border-foreground text-foreground',
                  dragged && 'opacity-40'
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

/** Where a dragged entry would land, indented to the entry it would sit before. */
function DropLine({ level, edge }: { level: number; edge: 'top' | 'bottom' }) {
  return (
    <span
      aria-hidden
      style={{ left: `${0.75 + Math.min(level, 4) * 0.75}rem` }}
      className={cn('pointer-events-none absolute right-2 h-0.5 rounded-full bg-brand', edge === 'top' ? '-top-px' : '-bottom-px')}
    />
  );
}
