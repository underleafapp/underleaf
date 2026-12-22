'use client';

import { useContext, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useEditorReadOnly, useEditorRef } from 'platejs/react';
import { ChatsIcon } from '@underleaf/document-export/product-icons';

import { readEditorSelection } from '@/editor/read-selection';
import { AskAgentContext } from '@/features/local-agent/ask-agent-context';
import { useLocalAgentStore } from '@/features/local-agent/local-agent-store';
import { DockMoreToolbarButton } from '@/components/ui/dock-more-toolbar-button';
import { InsertToolbarButton } from '@/components/ui/insert-toolbar-button';
import { BulletedListToolbarButton, NumberedListToolbarButton } from '@/components/ui/list-toolbar-button';
import { Toolbar } from '@/components/ui/toolbar';
import { TextStyleToolbarButton, useTextContext } from '@/components/ui/text-style-toolbar-button';
import type { PagePlacement } from '@/components/document-editor-canvas';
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
  useLayoutEffect(() => {
    const pill = pillRef.current;
    if (!pill) return;
    const measure = () => setPillWidth(pill.offsetWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(pill);
    return () => observer.disconnect();
  }, [readOnly]);
  const context = useTextContext();
  const askAgent = useContext(AskAgentContext);
  const agentWorking = useLocalAgentStore((state) => state.running);
  const [askOpen, setAskOpen] = useState(false);
  const [askText, setAskText] = useState('');
  if (readOnly) return null;
  const shift = placement ? dockShift(placement.centerPx, placement.deskWidthPx, placement.rightReservePx, pillWidth, leftReservePx) : 0;
  const submitAsk = () => {
    const prompt = askText.trim();
    if (!askAgent || !prompt) return;
    const selection = readEditorSelection(editor);
    setAskOpen(false);
    setAskText('');
    askAgent(prompt, { silent: true, ...(selection ? { selection } : {}) });
  };

  return (
    <div
      data-slot="editor-dock"
      className={cn(
        'pointer-events-none absolute inset-x-0 bottom-4 z-40 flex flex-col items-center gap-2 px-3 print:hidden',
        className,
      )}
      style={style}
    >
      {askOpen && askAgent && (
        <form
          data-underleaf-ui
          style={shift ? { transform: `translateX(${shift}px)` } : undefined}
          onSubmit={(event) => {
            event.preventDefault();
            submitAsk();
          }}
          className="surface-floating pointer-events-auto flex h-11 w-[min(32rem,calc(100vw-2rem))] items-center gap-2 rounded-xl px-3"
        >
          <input
            autoFocus
            type="text"
            aria-label="Describe a change"
            placeholder="Describe a change…"
            value={askText}
            onChange={(event) => setAskText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                event.preventDefault();
                setAskOpen(false);
              }
            }}
            className="min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground"
          />
          <button
            type="submit"
            disabled={!askText.trim()}
            className="shrink-0 rounded-lg bg-fill-hover px-2.5 py-1 text-xs font-medium text-foreground transition-colors hover:bg-fill-pressed disabled:opacity-40"
          >
            Ask
          </button>
        </form>
      )}
      <Toolbar
        ref={pillRef}
        style={shift ? { transform: `translateX(${shift}px)` } : undefined}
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
        {askAgent && (
          <>
            <DockSeparator />
            <button
              type="button"
              aria-expanded={askOpen}
              onClick={() => setAskOpen((open) => !open)}
              className={cn(
                'flex h-7 shrink-0 items-center gap-1.5 rounded-lg px-2 text-ui font-medium transition-colors',
                askOpen ? 'bg-fill-selected text-foreground' : 'text-foreground/85 hover:bg-fill-hover hover:text-foreground',
              )}
            >
              <ChatsIcon className="size-3.5" />
              <span>Ask Chipi</span>
              {agentWorking && (
                <span aria-label="working" className="relative flex size-1.5">
                  <span className="absolute inset-0 animate-ping rounded-full bg-brand/60" />
                  <span className="relative size-1.5 rounded-full bg-brand" />
                </span>
              )}
            </button>
          </>
        )}
      </Toolbar>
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
