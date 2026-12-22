import { HEADER_PX } from '@/components/progressive-fade';
import { useDocumentStore } from '@/editor/document/store';
import { useStructureSelector } from '@/editor/document/structure';
import { numberingFor } from '@/editor/features/references/numbering';
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode, type RefObject } from 'react';
import { useEditorRef, type PlateEditor } from 'platejs/react';

import { cn } from '@/lib/utils';
import { extractStructuredOutline, findOutlineTarget, normalizedOutlineId, scrollToOutlineTarget, type StructuredOutlineItem } from './outline';
import { DragGhost, DropIndicator } from '@/features/drag-drop/drop-indicator';
import { OutlinePreview, type OutlinePreviewAnchor } from './outline-preview';
import { outlineEntryRange, planOutlineMove } from './outline-move';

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

/**
 * Desk (the window less a docked side panel) the outline needs beside the page: below it the page would shrink
 * to a strip (224px at 1,025px wide with both docked), so the outline steps aside instead.
 */
export const OUTLINE_RAIL_MIN_DESK_PX = 900;

/** The window's width, kept up to date. */
function useWindowWidth(): number {
  const [width, setWidth] = useState(() => window.innerWidth);
  useEffect(() => {
    const update = () => setWidth(window.innerWidth);
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);
  return width;
}

/** True while the window is wide enough to keep the outline beside the page, and beside a docked panel `panelPx` wide. */
export function useOutlineRailFits(panelPx = 0): boolean {
  const wide = useMediaQuery(OUTLINE_RAIL_QUERY);
  const width = useWindowWidth();
  return wide && width - panelPx >= OUTLINE_RAIL_MIN_DESK_PX;
}

const OUTLINE_EDGE_MASK = 'linear-gradient(to bottom, transparent 0, black 14px, black calc(100% - 18px), transparent 100%)';

/**
 * The document outline on the desk beside the page: plain labels on the desk
 * itself, level with the top of the page. It stays while you write, and a
 * click jumps to the block without closing anything. The header's outline
 * button shows and hides it.
 */
export function OutlineRail({ children, side = 'left', style }: { children: ReactNode; /** The desk edge it sits by: the one the side panel does not take. */ side?: 'left' | 'right'; style?: React.CSSProperties }) {
  return (
    <aside
      aria-label="Document outline"
      data-outline-side={side}
      className={cn('absolute z-30 flex max-h-[calc(100%-8rem-52px)] w-56 flex-col print:hidden', side === 'left' ? 'left-3.5' : 'right-3.5')}
      style={{ top: HEADER_PX + 8, ...style }}
    >
      {/* A short, light fade at both ends (no blur) so the list is not cut off hard as it scrolls. */}
      <div
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain py-1 [scrollbar-width:none]"
        style={{ maskImage: OUTLINE_EDGE_MASK, WebkitMaskImage: OUTLINE_EDGE_MASK }}
      >
        {children}
      </div>
    </aside>
  );
}

function sameOutline(a: readonly StructuredOutlineItem[], b: readonly StructuredOutlineItem[]): boolean {
  return a.length === b.length && a.every((item, index) => {
    const other = b[index]!;
    return item.url === other.url && item.title === other.title && item.level === other.level;
  });
}

/** The outline's entries, kept the same while typing inside a paragraph leaves them as they were. */
export function useOutlineItems(): StructuredOutlineItem[] {
  const previous = useRef<StructuredOutlineItem[]>([]);
  const publishing = useDocumentStore((state) => state.publishing);
  // Typing inside a paragraph leaves the outline as it was, so the list does not re-render per key.
  return useStructureSelector((children) => {
    const numbers = numberingFor(children, publishing).byId;
    const next = extractStructuredOutline(children, (id) => {
      const target = numbers.get(id);
      return target && !target.provisional ? target.label : undefined;
    });
    if (sameOutline(previous.current, next)) return previous.current;
    previous.current = next;
    return next;
  }, [publishing]);
}

/**
 * The entry at the top of the window, kept up to date as it scrolls. While `pinned` holds an entry (one just
 * clicked, whose scroll is running) that one is marked, until the person scrolls or types.
 */
export function useActiveOutlineUrl(scrollContainerRef: RefObject<HTMLElement | null>, urls: readonly string[], pinned?: RefObject<string | undefined>): [string | undefined, (url: string | undefined) => void] {
  const [activeUrl, setActiveUrl] = useState<string | undefined>(undefined);
  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      if (pinned?.current) {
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
      if (pinned) pinned.current = undefined;
    };
    schedule();
    container.addEventListener('scroll', schedule, { passive: true });
    for (const type of ['wheel', 'touchstart', 'keydown', 'pointerdown'] as const) container.addEventListener(type, unpin, { passive: true });
    return () => {
      container.removeEventListener('scroll', schedule);
      for (const type of ['wheel', 'touchstart', 'keydown', 'pointerdown'] as const) container.removeEventListener(type, unpin);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [scrollContainerRef, urls, pinned]);
  return [activeUrl, setActiveUrl];
}

/** Headings and objects as a list of labels; the one at the top of the window is marked. */
export function OutlineList({ scrollContainerRef, onItemClick }: {
  scrollContainerRef: RefObject<HTMLElement | null>;
  onItemClick?: () => void;
}) {
  const items = useOutlineItems();
  const editor = useEditorRef();
  // The entry being dragged, the entries that go with it (a heading's section) and the gap it would drop into.
  const [dragUrl, setDragUrl] = useState<string | undefined>(undefined);
  const [dropGap, setDropGap] = useState<number | undefined>(undefined);
  const [ghost, setGhost] = useState<{ x: number; y: number; title: string } | undefined>(undefined);
  const [preview, setPreview] = useState<OutlinePreviewAnchor | undefined>(undefined);
  const listRef = useRef<HTMLUListElement>(null);
  const suppressClick = useRef(false);
  const previewTimer = useRef(0);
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
  const [activeUrl, setActiveUrl] = useActiveOutlineUrl(scrollContainerRef, urls, pinned);

  if (items.length === 0) {
    return <p className="border-border border-l py-0.5 pl-3 text-muted-foreground/80 text-xs leading-relaxed">Headings, tables and figures appear here as you add them.</p>;
  }

  /** The gap (0..items.length) the pointer is closest to. */
  const gapAt = (clientY: number): number => {
    const rows = Array.from(listRef.current?.children ?? []) as HTMLElement[];
    for (const [index, row] of rows.entries()) {
      const box = row.getBoundingClientRect();
      if (clientY < box.top + box.height / 2) return index;
    }
    return rows.length;
  };
  const beforeIdOf = (gap: number) => {
    const before = items[gap];
    return before ? normalizedOutlineId(before.url) : null;
  };
  const endDrag = () => {
    setDragUrl(undefined);
    setDropGap(undefined);
    setGhost(undefined);
  };

  // Dragging follows the pointer rather than the browser's drag and drop, which the desktop webview renders
  // as a faded snapshot and which the editor's own block dragging competes for.
  const onRowPointerDown = (event: ReactPointerEvent<HTMLButtonElement>, item: StructuredOutlineItem) => {
    if (event.button !== 0) return;
    const startX = event.clientX;
    const startY = event.clientY;
    const target = event.currentTarget;
    const pointerId = event.pointerId;
    let dragging = false;
    const move = (e: PointerEvent) => {
      if (!dragging) {
        if (Math.hypot(e.clientX - startX, e.clientY - startY) < 5) return;
        dragging = true;
        suppressClick.current = true;
        setPreview(undefined);
        setDragUrl(item.url);
        try {
          target.setPointerCapture(pointerId);
        } catch {
          // The pointer is already gone; the drag ends on its own.
        }
      }
      const gap = gapAt(e.clientY);
      const plan = planOutlineMove(editor.children, normalizedOutlineId(item.url), beforeIdOf(gap));
      setDropGap(plan ? gap : undefined);
      setGhost({ x: e.clientX, y: e.clientY, title: item.title });
    };
    const finish = (e: PointerEvent | null) => {
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', up);
      target.removeEventListener('pointercancel', cancel);
      window.removeEventListener('keydown', key, true);
      if (dragging) {
        if (e) {
          const gap = gapAt(e.clientY);
          moveOutlineEntry(editor, normalizedOutlineId(item.url), beforeIdOf(gap));
        }
        endDrag();
        // The click that follows a drag must not scroll the page.
        setTimeout(() => {
          suppressClick.current = false;
        }, 0);
      }
    };
    const up = (e: PointerEvent) => finish(e);
    const cancel = () => finish(null);
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      finish(null);
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', up);
    target.addEventListener('pointercancel', cancel);
    window.addEventListener('keydown', key, true);
  };

  return (
    <nav aria-label="Document outline">
      {/* One rule down the side; the entry at the top of the window darkens its stretch of it. */}
      <ul ref={listRef} className="relative flex flex-col border-border border-l" onPointerLeave={() => setPreview(undefined)}>
        {items.map((item, index) => {
          const active = item.url === activeUrl;
          const dragged = draggedUrls.has(item.url);
          return (
            <li key={item.url} className="relative">
              {dropGap === index && <DropLine level={item.level} edge="top" />}
              {dropGap === items.length && index === items.length - 1 && <DropLine level={0} edge="bottom" />}
              <button
                type="button"
                onPointerDown={(event) => onRowPointerDown(event, item)}
                onPointerEnter={(event) => {
                  if (!item.preview || dragUrl) return;
                  const box = event.currentTarget.getBoundingClientRect();
                  const right = event.currentTarget.closest('aside')?.getBoundingClientRect().right ?? box.right;
                  previewTimer.current = window.setTimeout(() => setPreview({ url: item.url, top: box.top, height: box.height, right }), 120);
                }}
                onPointerLeave={() => {
                  window.clearTimeout(previewTimer.current);
                  setPreview((current) => (current?.url === item.url ? undefined : current));
                }}
                aria-current={active ? 'location' : undefined}
                title={item.title}
                onClick={() => {
                  if (suppressClick.current) return;
                  scrollToOutlineTarget(item.url);
                  pinned.current = item.url;
                  setActiveUrl(item.url);
                  onItemClick?.();
                }}
                style={{ paddingLeft: `${0.75 + Math.min(item.level, 4) * 0.75}rem`, touchAction: 'none' }}
                className={cn(
                  '-ml-px ui-focus block w-full cursor-default select-none truncate border-transparent border-l py-[3px] pr-2 text-left text-ui leading-5 transition-[color,opacity] hover:bg-fill-hover hover:text-foreground focus-visible:text-foreground',
                  item.kind === 'heading' ? 'text-muted-foreground' : 'text-muted-foreground/70 text-xs',
                  active && 'border-brand text-foreground font-medium',
                  dragged && 'opacity-40'
                )}
              >
                {item.title}
              </button>
            </li>
          );
        })}
      </ul>
      {preview && !dragUrl && <OutlinePreview anchor={preview} />}
      {ghost && <DragGhost x={ghost.x} y={ghost.y} label={ghost.title} />}
    </nav>
  );
}

/** Where a dragged entry would land, indented to the entry it would sit before. */
function DropLine({ level, edge }: { level: number; edge: 'top' | 'bottom' }) {
  return <DropIndicator className={cn('absolute right-2', edge === 'top' ? '-top-px' : '-bottom-px')} style={{ left: `${0.75 + Math.min(level, 4) * 0.75}rem` }} />;
}
