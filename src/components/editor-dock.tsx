import { useContext, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useEditorReadOnly, useEditorRef, useEditorSelector } from 'platejs/react';
import { RangeApi } from 'platejs';
import { SparkleIcon } from '@underleaf/document-export/product-icons';

import { readEditorSelection } from '@/editor/read-selection';
import { AskChipiBox } from '@/features/ask-chipi/ask-chipi-box';
import { holdSelection, selectedRange, useAskChipi } from '@/features/ask-chipi/use-ask-chipi';
import { ReviewBar, useReviewing } from '@/features/review/review-bar';
import { openReview, useReviewStore } from '@/features/review/review-store';
import { AskAgentContext } from '@/features/local-agent/ask-agent-context';
import { useLocalAgentStore } from '@/features/local-agent/local-agent-store';
import { DockMoreToolbarButton } from '@/components/ui/dock-more-toolbar-button';
import { InsertToolbarButton } from '@/components/ui/insert-toolbar-button';
import { BulletedListToolbarButton, NumberedListToolbarButton } from '@/components/ui/list-toolbar-button';
import { Toolbar } from '@/components/ui/toolbar';
import { TextStyleToolbarButton, useTextContext } from '@/components/ui/text-style-toolbar-button';
import type { PagePlacement } from '@/features/page-view/use-page-placement';
import { cn } from '@/lib/utils';

/**
 * The always-visible editing toolbar, docked near the bottom of the editor
 * area: what applies to the paragraph at the caret (text style, lists,
 * alignment and indent under ⋯) and inserting blocks. Marks on selected text
 * are the selection toolbar's alone, so the two never repeat a control.
 * Render it inside `<Plate>` in a positioned parent. Hidden when the editor
 * is read-only and in print.
 */
/** Desk kept clear on each side of the pill (the container's `px-3`). */
const DOCK_EDGE_PX = 12;

/**
 * How far to slide the pill from the desk's center: under the page's center,
 * then back left just enough to clear `rightReservePx` (the zoom buttons), and
 * never past the desk's left edge or `leftReservePx` (the word count).
 */
export function dockShift(centerPx: number, deskWidthPx: number, rightReservePx: number, pillWidthPx: number, leftReservePx = 0): number {
  if (pillWidthPx <= 0) return 0;
  const maxLeft = deskWidthPx - rightReservePx - pillWidthPx;
  const left = Math.max(DOCK_EDGE_PX, leftReservePx, Math.min(centerPx - pillWidthPx / 2, maxLeft));
  return Math.round(left - (deskWidthPx - pillWidthPx) / 2);
}

export function EditorDock({ className, style, placement, leftReservePx }: {
  className?: string;
  /** Insets that keep the dock beside the side panel. */
  style?: CSSProperties;
  /** Where the page sits, so the pill centers under it rather than under the desk. */
  placement?: PagePlacement;
  /** Desk on the left kept clear for the word count. */
  leftReservePx?: number;
}) {
  const editor = useEditorRef();
  const readOnly = useEditorReadOnly();
  const pillRef = useRef<HTMLDivElement>(null);
  const [pillWidth, setPillWidth] = useState(0);
  const context = useTextContext();
  const hasSelection = useEditorSelector(e => !!e.selection && !RangeApi.isCollapsed(e.selection), []);
  const askAgent = useContext(AskAgentContext);
  const agentWorking = useLocalAgentStore((state) => state.running);
  const [askOpen, setAskOpen] = useState(false);
  // Whether the box asks about selected text is settled when it opens: focus then moves into the box.
  const [asksSelection, setAsksSelection] = useState(false);
  const held = useRef<(() => void) | undefined>(undefined);
  const closeAsk = () => { held.current?.(); held.current = undefined; ask.stop(); setAskOpen(false); };
  const ask = useAskChipi(() => { held.current?.(); held.current = undefined; setAskOpen(false); });
  useEffect(() => () => held.current?.(), []);
  const reviewing = useReviewing(agentWorking);
  const waiting = useReviewStore((state) => state.items.length);
  useLayoutEffect(() => {
    const pill = pillRef.current;
    if (!pill) return;
    const measure = () => setPillWidth(pill.offsetWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(pill);
    return () => observer.disconnect();
  }, [readOnly, reviewing]);
  if (readOnly) return null;
  const available = placement && placement.deskWidthPx > 0
    ? Math.max(0, placement.deskWidthPx - Math.max(DOCK_EDGE_PX, leftReservePx ?? 0) - Math.max(DOCK_EDGE_PX, placement.rightReservePx))
    : undefined;
  const compact = available !== undefined && available < (waiting ? 550 : 410);
  const shift = placement ? dockShift(placement.centerPx, placement.deskWidthPx, Math.max(DOCK_EDGE_PX, placement.rightReservePx), pillWidth, leftReservePx) : 0;
  const pillStyle = { maxWidth: available, transform: shift ? `translateX(${shift}px)` : undefined };
  const askLabel = agentWorking ? 'Chipi is working' : 'Ask Chipi';
  const toggleAsk = () => {
    // While Chipi is already working, reveal the live conversation and Stop control instead of opening an empty box.
    if (agentWorking) {
      closeAsk();
      askAgent?.();
      return;
    }
    if (askOpen) { closeAsk(); return; }
    const range = selectedRange();
    setAsksSelection(range !== undefined || readEditorSelection(editor) !== null);
    held.current = range && holdSelection(range);
    setAskOpen(true);
  };

  return (
    <div
      data-slot="editor-dock"
      className={cn(
        'pointer-events-none absolute inset-x-0 bottom-4 z-(--z-index-tools) flex flex-col items-center gap-2 px-3 print:hidden',
        className,
      )}
      style={style}
    >
      {askOpen && askAgent && (
        <div
          className="surface-floating pointer-events-auto w-full max-w-[26rem] rounded-xl"
        >
          <AskChipiBox
            placeholder={asksSelection ? 'Ask Chipi to change this…' : 'Ask Chipi for a change…'}
            quickEdits={asksSelection}
            working={ask.working}
            onSend={ask.send}
            onQuickEdit={(edit) => void ask.quickEdit(edit)}
            onStop={ask.stop}
            onClose={closeAsk}
          />
        </div>
      )}
      {reviewing ? <ReviewBar ref={pillRef} compact={available !== undefined && available < 580} style={pillStyle} /> : (
      <Toolbar
        ref={pillRef}
        style={pillStyle}
        aria-label="Editing toolbar"
        // Keep the editor selection when pressing the pill's padding or separators.
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) event.preventDefault();
        }}
        // On a phone the groups wrap onto a second row rather than scrolling out of reach.
        data-underleaf-ui
        // Drawn as the platform draws a floating toolbar (`native-toolbar`, src/index.css), like the selection toolbar.
        className="native-toolbar pointer-events-auto max-w-full justify-center [&_.flex-wrap]:flex-nowrap"
      >
        {/* Text tools appear only where they apply and slide in or out as the caret moves. */}
        <Reveal show={context.canSwitchStyle}>
          <TextStyleToolbarButton />
          <DockSeparator />
        </Reveal>
        <Reveal show={context.inText}>
          <BulletedListToolbarButton />
          <NumberedListToolbarButton />
          <DockSeparator />
        </Reveal>
        <div className="flex items-center">
          <InsertToolbarButton />
          <DockMoreToolbarButton inText={context.inText} />
        </div>
        {askAgent && (!hasSelection || askOpen || agentWorking) && (
          <>
            <DockSeparator />
            <button
              type="button"
              aria-expanded={askOpen}
              aria-label={askLabel}
              title={askLabel}
              onClick={toggleAsk}
              className={cn(
                'ui-focus flex h-7 shrink-0 items-center gap-1.5 rounded-lg px-2 text-ui font-medium transition-colors',
                askOpen ? 'bg-fill-selected text-foreground' : 'text-foreground/85 hover:bg-fill-hover hover:text-foreground',
              )}
            >
              <SparkleIcon className="size-4" />
              {!compact && <span>{askLabel}</span>}
            </button>
          </>
        )}
        {waiting > 0 && !agentWorking && (
          <>
            <DockSeparator />
            <button type="button" className="flex h-7 shrink-0 items-center rounded-lg px-2 text-ui font-medium text-brand hover:bg-fill-hover" onClick={() => openReview()}>
              {compact ? `Review (${waiting})` : waiting === 1 ? 'Review 1 Change' : `Review ${waiting} Changes`}
            </button>
          </>
        )}
      </Toolbar>
      )}
    </div>
  );
}

/**
 * Toolbar controls that come and go with the selection. The width eases
 * between zero and its content (a grid track from 0fr to 1fr), so the pill
 * resizes smoothly instead of jumping. Hidden controls are inert.
 */
function Reveal({ show, children }: { show: boolean; children: ReactNode }) {
  return (
    <div
      aria-hidden={!show}
      inert={!show}
      className={cn(
        'grid transition-[grid-template-columns,opacity] duration-200 ease-out motion-reduce:transition-none',
        show ? 'grid-cols-[1fr] opacity-100' : 'grid-cols-[0fr] opacity-0',
      )}
    >
      <div className="flex min-w-0 items-center overflow-hidden">{children}</div>
    </div>
  );
}

function DockSeparator() {
  return <div aria-hidden className="mx-1 h-4 w-px shrink-0 bg-line" />;
}
