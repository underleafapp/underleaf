import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';

import { CARET_BLOCK } from './quests';

interface Box { top: number; left: number; width: number; height: number }

const PAD = 6;

/** The visible part of an element's box, padded, or null when it is off screen. */
export function visibleBox(rect: Pick<DOMRect, 'top' | 'left' | 'right' | 'bottom'>, viewport: { width: number; height: number }): Box | null {
  const top = Math.max(rect.top - PAD, 4);
  const left = Math.max(rect.left - PAD, 4);
  const bottom = Math.min(rect.bottom + PAD, viewport.height - 4);
  const right = Math.min(rect.right + PAD, viewport.width - 4);
  if (bottom - top < 8 || right - left < 8) return null;
  return { top, left, width: right - left, height: bottom - top };
}

/** The outermost block (a `data-block-id` wrapper) holding `node`, inside `editor`. */
export function outermostBlock(node: Node | null, editor: Element): Element | null {
  let element: Element | null = node instanceof Element ? node : node?.parentElement ?? null;
  if (!element || !editor.contains(element)) return null;
  let block: Element | null = null;
  for (; element && element !== editor; element = element.parentElement) {
    if (element.hasAttribute('data-block-id')) block = element;
  }
  return block;
}

type Span = { top: number; bottom: number };

/**
 * Line boxes grouped into the runs that sit together: a paragraph that breaks
 * across two pages gives two runs, with the page gap between them.
 */
export function lineRuns(lines: readonly Span[], gap = 24): Span[] {
  const runs: Span[] = [];
  for (const line of [...lines].filter((candidate) => candidate.bottom > candidate.top).sort((a, b) => a.top - b.top)) {
    const run = runs.at(-1);
    if (run && line.top - run.bottom <= gap) run.bottom = Math.max(run.bottom, line.bottom);
    else runs.push({ top: line.top, bottom: line.bottom });
  }
  return runs;
}

/** The run holding `y` (the caret), else the last run that ends above `floor`, else the first. */
export function pickRun(runs: readonly Span[], y: number | null, floor: number): Span | undefined {
  return (y === null ? undefined : runs.find((run) => y >= run.top - 2 && y <= run.bottom + 2))
    ?? [...runs].reverse().find((run) => run.bottom <= floor && run.bottom > 0)
    ?? runs[0];
}

/** Where the caret is on screen, when it is inside `block`. */
function caretY(block: Element): number | null {
  const selection = window.getSelection();
  if (!selection?.rangeCount || !selection.anchorNode || !block.contains(selection.anchorNode)) return null;
  const rect = selection.getRangeAt(0).getClientRects()[0];
  return rect ? rect.top + rect.height / 2 : null;
}

/** The block's box, cut down to the lines on the caret's page when the block breaks across pages. */
function blockRect(block: Element, floor: number): Pick<DOMRect, 'top' | 'left' | 'right' | 'bottom'> {
  const rect = block.getBoundingClientRect();
  if (rect.height < 120) return rect;
  // Text lines only: a range over the whole block also returns the paragraph's own box, which bridges the page gap.
  const lines: DOMRect[] = [];
  const range = document.createRange();
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
  for (let text = walker.nextNode(); text && lines.length < 400; text = walker.nextNode()) {
    if (!text.textContent?.trim()) continue;
    range.selectNodeContents(text);
    for (const line of range.getClientRects()) if (line.width > 0) lines.push(line);
  }
  const run = pickRun(lineRuns(lines), caretY(block), floor);
  return run ? { top: run.top, bottom: run.bottom, left: rect.left, right: rect.right } : rect;
}

function dockTop(): number {
  const dock = document.querySelector('[data-slot="editor-dock"] [aria-label="Editing toolbar"]')?.getBoundingClientRect();
  return dock && dock.height > 0 ? dock.top - 6 : Infinity;
}

const onScreen = (element: Element) => {
  const rect = element.getBoundingClientRect();
  return rect.bottom > 0 && rect.top < window.innerHeight && rect.height > 0;
};

/**
 * Where to write next: the block with the caret when it is on screen, else the
 * lowest block in view (found by probing up the middle of the page from the
 * bottom of the window), so a long document lights one block, not the page.
 */
function caretBlock(): Element | null {
  const editor = document.querySelector('[data-slate-editor="true"]');
  if (!editor) return null;
  const fromCaret = outermostBlock(window.getSelection()?.anchorNode ?? null, editor);
  if (fromCaret && onScreen(fromCaret)) return fromCaret;
  const page = editor.getBoundingClientRect();
  const x = page.left + page.width / 2;
  const top = Math.max(page.top, 0);
  // Stop above the docked toolbar, and skip a block it cuts off.
  const floor = Math.min(page.bottom, window.innerHeight, dockTop());
  for (let y = floor - 4; y > top; y -= 16) {
    const block = outermostBlock(document.elementFromPoint(x, y), editor);
    if (block && block.getBoundingClientRect().bottom <= floor + 2) return block;
  }
  return null;
}

/** How often the caret block is looked up again; its box is still measured every frame. */
const RESOLVE_MS = 200;

/**
 * A pulsing ring around whatever the current quest is about, following it as
 * the window scrolls and resizes. It never takes clicks: the person presses
 * the real control underneath.
 */
export function TourSpotlight({ selector, emphasis = false }: { selector: string | null; emphasis?: boolean }) {
  const [box, setBox] = useState<Box | null>(null);

  useEffect(() => {
    if (!selector) { setBox(null); return; }
    let frame = 0;
    let last = '';
    let element: Element | null = null;
    let resolvedAt = -Infinity;
    const measure = (now = performance.now()) => {
      if (selector !== CARET_BLOCK) element = document.querySelector(selector);
      else if (now - resolvedAt > RESOLVE_MS || !element?.isConnected) { element = caretBlock(); resolvedAt = now; }
      const rect = element && (selector === CARET_BLOCK ? blockRect(element, Math.min(window.innerHeight, dockTop())) : element.getBoundingClientRect());
      const next = rect ? visibleBox(rect, { width: window.innerWidth, height: window.innerHeight }) : null;
      const key = next ? `${next.top}|${next.left}|${next.width}|${next.height}` : '';
      if (key !== last) { last = key; setBox(next); }
      frame = requestAnimationFrame(measure);
    };
    measure();
    return () => cancelAnimationFrame(frame);
  }, [selector]);

  if (!box || typeof document === 'undefined') return null;
  return createPortal(
    <div
      aria-hidden="true"
      data-tour-spotlight=""
      className="pointer-events-none fixed z-(--z-index-spotlight) rounded-xl transition-[top,left,width,height] duration-300 ease-(--ease-in-out)"
      style={box}
    >
      <span className="absolute inset-0 rounded-[inherit] ring-2 ring-brand" />
      <span className="absolute inset-0 animate-ping rounded-[inherit] ring-2 ring-brand/60 [animation-duration:1.6s]" />
      {emphasis ? <span className="absolute inset-0 rounded-[inherit] bg-brand/10" /> : null}
    </div>,
    document.body,
  );
}
