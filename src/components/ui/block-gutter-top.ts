import type { TElement } from 'platejs';
import type { PlateEditor } from 'platejs/react';

/** The first line of editable text in a block, or null for a block with none (an image, an equation, a rule). */
const firstLineRect = (block: HTMLElement): DOMRect | null => {
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) =>
      node.textContent?.trim() && !node.parentElement?.closest('[contenteditable="false"]')
        ? NodeFilter.FILTER_ACCEPT
        : NodeFilter.FILTER_REJECT,
  });
  const text = walker.nextNode();
  if (!text) return null;
  const offset = text.textContent!.search(/\S/);
  const range = document.createRange();
  range.setStart(text, offset);
  range.setEnd(text, offset + 1);
  const rect = range.getClientRects()[0] ?? range.getBoundingClientRect();
  return rect.height > 0 ? rect : null;
};

/**
 * Offset that puts the handle beside the block's first line, as Notion does:
 * centered on the first line of text, or flush with the top of a block that
 * has no text. Margins, padding, space the paginator opened above the block
 * and the page zoom (a transform on the sheet) are all read from the layout.
 */
export const calcDragButtonTop = (editor: PlateEditor, element: TElement, container: HTMLElement): number => {
  try {
    const block = editor.api.toDOMNode(element);
    const toolbar = container.querySelector<HTMLElement>(':scope > .slate-gutterLeft > .slate-blockToolbarWrapper');
    if (!block || !toolbar) return 0;
    const containerRect = container.getBoundingClientRect();
    // Rects are in screen pixels; the margin is set in the sheet's own, unscaled pixels.
    const scale = container.offsetHeight > 0 ? containerRect.height / container.offsetHeight : 1;
    const toolbarHeight = toolbar.offsetHeight * scale;
    const line = firstLineRect(block);
    // A glyph box is shorter than its line but shares its middle.
    let center: number;
    if (line) {
      center = line.top + line.height / 2;
    } else {
      const box = block.getBoundingClientRect();
      center = box.top + Math.min(box.height, toolbarHeight) / 2;
    }
    const top = (center - toolbarHeight / 2 - containerRect.top) / scale;
    // Negative when the handle is taller than a first line that starts the block.
    return Number.isFinite(top) ? top : 0;
  } catch {
    return 0;
  }
};
