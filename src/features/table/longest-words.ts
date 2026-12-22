import { useEffect, useLayoutEffect, useState, type RefObject } from 'react';
import type { TTableElement } from 'platejs';

import { usePageViewMode } from '@/features/page-view/view-mode-store';

/** A word wider than this (an address, a hash) may be cut: it would take the whole table. */
const WIDEST_WORD_PX = 240;
/** Past this many cells the measuring would be felt while typing; a table this size is data, laid out as stored. */
const MOST_CELLS = 2000;

const NONE: LongestWords = { widths: [], mayScroll: false };
const widthsByFont = new Map<string, Map<string, number>>();
let pen: CanvasRenderingContext2D | null | undefined;

export interface LongestWords {
  /** For each column, the width its longest word needs, cell padding included. */
  widths: number[];
  /** The table is in the continuous view, where a wide one scrolls sideways. A page has no more room to give. */
  mayScroll: boolean;
}

/** Where the browser may start a new line: at spaces and after hyphens. */
export function unbreakableParts(text: string): string[] {
  return text.split(/\s+|(?<=[-\u2010\u2013\u2014])/u).filter(Boolean);
}

function wordWidth(word: string, font: string): number {
  let widths = widthsByFont.get(font);
  if (!widths) widthsByFont.set(font, (widths = new Map()));
  let width = widths.get(word);
  if (width === undefined) {
    pen ??= document.createElement('canvas').getContext('2d');
    if (!pen) return 0;
    pen.font = font;
    width = pen.measureText(word).width;
    if (widths.size > 5000) widths.clear();
    widths.set(word, width);
  }
  return width;
}

function measure(table: HTMLTableElement, columns: number): number[] {
  const widths = Array.from({ length: columns }, () => 0);
  const looks = new Map<string, { font: string; padding: number }>();
  for (const row of table.tBodies[0]?.rows ?? []) {
    const cells = [...row.cells].filter((cell) => cell.getAttribute('role') !== 'presentation');
    // A row with merged cells does not say which column each cell is in.
    if (cells.length !== columns || cells.some((cell) => cell.colSpan !== 1)) continue;
    cells.forEach((cell, column) => {
      let look = looks.get(cell.tagName);
      if (!look) {
        const text = cell.querySelector('[data-slate-string]') ?? cell;
        const box = cell.querySelector(':scope > div') ?? cell;
        const style = getComputedStyle(text);
        const { paddingLeft, paddingRight } = getComputedStyle(box);
        look = { font: `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`, padding: (Number.parseFloat(paddingLeft) || 0) + (Number.parseFloat(paddingRight) || 0) };
        looks.set(cell.tagName, look);
      }
      for (const word of unbreakableParts(cell.textContent ?? '')) {
        // A little over: kerning and a bold word in a plain cell.
        const width = Math.ceil(wordWidth(word, look.font) * 1.03) + look.padding + 2;
        widths[column] = Math.max(widths[column]!, Math.min(width, WIDEST_WORD_PX));
      }
    });
  }
  return widths;
}

/** The room each column's longest word needs, measured again as the table's text, its fonts or the view change. */
export function useLongestWords(tableRef: RefObject<HTMLTableElement | null>, element: TTableElement, off: boolean): LongestWords {
  const viewMode = usePageViewMode((state) => state.mode);
  const [longest, setLongest] = useState(NONE);
  const [fonts, setFonts] = useState(0);
  useEffect(() => {
    if (off || !document.fonts?.addEventListener) return;
    const loaded = () => {
      widthsByFont.clear();
      setFonts((count) => count + 1);
    };
    document.fonts.addEventListener('loadingdone', loaded);
    return () => document.fonts.removeEventListener('loadingdone', loaded);
  }, [off]);
  useLayoutEffect(() => {
    const table = tableRef.current;
    const columns = element.colSizes?.length ?? 0;
    if (off || !table || columns === 0 || columns * element.children.length > MOST_CELLS) return;
    const next = { widths: measure(table, columns), mayScroll: !!table.closest('.ul-continuous') };
    setLongest((last) => last.mayScroll === next.mayScroll && last.widths.join() === next.widths.join() ? last : next);
  }, [element, fonts, off, tableRef, viewMode]);
  return off ? NONE : longest;
}
