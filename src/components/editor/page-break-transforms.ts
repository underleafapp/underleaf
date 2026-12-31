import { scrollBehavior } from "@/lib/motion"
import { type Path, type TElement, KEYS } from 'platejs';
import type { PlateEditor } from 'platejs/react';

import { insertDocumentNodes } from '@/editor/document/editor-command-adapter';

export const PAGE_BREAK_TYPE = 'pagebreak';

const BREAKABLE_TYPES = new Set<string>([KEYS.p, ...KEYS.heading]);

export function isPageBreak(node: unknown): boolean {
  return !!node && typeof node === 'object' && (node as { type?: unknown }).type === PAGE_BREAK_TYPE;
}

function blockId(node: unknown): string | undefined {
  const id = node && typeof node === 'object' ? (node as { id?: unknown }).id : undefined;
  return typeof id === 'string' && id.length > 0 ? id : undefined;
}

/**
 * Slate learns of a caret move (End, an arrow key, a click) from the browser's
 * asynchronous `selectionchange`. A shortcut pressed right after one would act
 * on the old caret, so read the caret from the page itself first.
 */
export function syncSelectionFromDom(editor: PlateEditor): void {
  if (typeof window === 'undefined') return;
  try {
    const dom = window.getSelection();
    if (!dom || dom.rangeCount === 0 || !editor.api.isFocused()) return;
    const range = editor.api.toSlateRange(dom, { exactMatch: false, suppressThrow: true });
    if (range) editor.tf.select(range);
  } catch {
    // The page has no usable selection; keep Slate's own.
  }
}

/**
 * Start a new page at the caret, the way Ctrl/Cmd+Enter does in a word
 * processor: text after the caret moves to the next page and the caret goes
 * with it. A page break is stored as its own node, but the editor never
 * treats it as a block to select, drag or type in.
 *
 * Returns false when the caret is not in body text (inside a table, a code
 * block, a callout...), where a page cannot start.
 */
export function insertPageBreakAtCaret(editor: PlateEditor): boolean {
  syncSelectionFromDom(editor);
  if (!editor.selection) return false;
  const entry = editor.api.block();
  if (!entry || entry[1].length !== 1 || !BREAKABLE_TYPES.has(entry[0].type)) return false;

  let done = false;
  editor.tf.withoutNormalizing(() => {
    if (editor.api.isExpanded()) editor.tf.deleteFragment();
    const current = editor.api.block();
    if (!current || !editor.selection) return;
    const [, path] = current;
    const point = editor.selection.anchor;
    const atStart = editor.api.isStart(point, path);
    const atEnd = editor.api.isEnd(point, path);

    if (!atStart && !atEnd) editor.tf.splitNodes({ always: true });

    // The block that opens the new page: the one holding the caret, unless the caret closed its block.
    const opensNewPage = atEnd && !atStart ? undefined : editor.api.block();
    const node = { type: PAGE_BREAK_TYPE, children: [{ text: '' }] };
    if (opensNewPage) {
      const beforeId = blockId(opensNewPage[0]);
      done = !!beforeId && insertDocumentNodes(editor, [node], { beforeId });
      return;
    }

    const afterId = blockId(current[0]);
    if (!afterId || !insertDocumentNodes(editor, [node], { afterId })) return;
    done = true;
    const next: Path = [path[0]! + 2];
    const following = editor.children[next[0]!];
    if (!following || isPageBreak(following)) {
      editor.tf.insertNodes(editor.api.create.block({ type: KEYS.p }), { at: next });
    }
    const start = editor.api.start(next);
    if (start) editor.tf.select(start);
  });
  if (done) followCaretToNewPage(editor);
  return done;
}

/** The new page is laid out a frame after the break lands; bring the caret into view once it has. */
function followCaretToNewPage(editor: PlateEditor) {
  if (typeof requestAnimationFrame !== 'function') return;
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const block = editor.selection ? editor.api.block() : undefined;
    const element = block ? editor.api.toDOMNode(block[0]) : undefined;
    if (!element || typeof element.scrollIntoView !== 'function') return;
    const { top, bottom } = element.getBoundingClientRect();
    if (top < 0 || bottom > window.innerHeight - 96) element.scrollIntoView({ block: 'center', behavior: scrollBehavior() });
  }));
}

/** Backspace at the top of a page that a break opened: the break goes, the text stays. */
export function removePageBreakBesideCaret(editor: PlateEditor, direction: 'backward' | 'forward'): boolean {
  if (!editor.selection || !editor.api.isCollapsed()) return false;
  const entry = editor.api.block({ highest: true });
  if (!entry) return false;
  const [, path] = entry;
  const point = editor.selection.anchor;
  const index = path[0]!;
  const target = direction === 'backward' ? index - 1 : index + 1;
  const atEdge = direction === 'backward' ? editor.api.isStart(point, path) : editor.api.isEnd(point, path);
  if (!atEdge || !isPageBreak(editor.children[target])) return false;
  editor.tf.removeNodes({ at: [target] });
  return true;
}

/**
 * Where the caret goes instead of landing on a page break: the start of the
 * next page when moving down, the end of the previous one when moving up.
 */
export function caretTargetAroundPageBreak(editor: PlateEditor, index: number, forward: boolean) {
  const children = editor.children as TElement[];
  const step = forward ? 1 : -1;
  for (const direction of [step, -step]) {
    let cursor = index + direction;
    while (cursor >= 0 && cursor < children.length && isPageBreak(children[cursor])) cursor += direction;
    if (cursor < 0 || cursor >= children.length) continue;
    const point = direction > 0 ? editor.api.start([cursor]) : editor.api.end([cursor]);
    if (point) return point;
  }
  return undefined;
}
