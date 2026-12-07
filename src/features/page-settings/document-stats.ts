export interface DocumentStats {
  words: number;
  characters: number;
  /** Minutes at 230 words a minute, at least one for any text. */
  readingMinutes: number;
  headings: number;
  tables: number;
  figures: number;
  equations: number;
}

const FIGURE_TYPES = new Set(['img', 'barchart', 'plot', 'mermaid', 'drawing', 'terminal']);
/** Blocks whose text is not prose: their words are not counted. */
const NON_PROSE_TYPES = new Set(['code_block', 'bibliography']);

interface NodeLike {
  type?: unknown;
  text?: unknown;
  children?: unknown;
}

/** Counts for the Info tab, from the editor's value. Pure, so it can run on every change. */
export function documentStats(value: readonly unknown[]): DocumentStats {
  const stats: DocumentStats = { words: 0, characters: 0, readingMinutes: 0, headings: 0, tables: 0, figures: 0, equations: 0 };

  const textOf = (node: NodeLike): string => {
    if (typeof node.text === 'string') return node.text;
    return Array.isArray(node.children) ? node.children.map((child) => textOf(child as NodeLike)).join('') : '';
  };

  const visit = (node: NodeLike) => {
    const type = typeof node.type === 'string' ? node.type : undefined;
    if (type && /^h[1-6]$/.test(type)) stats.headings += 1;
    else if (type === 'table') stats.tables += 1;
    else if (type === 'equation') stats.equations += 1;
    else if (type && FIGURE_TYPES.has(type)) stats.figures += 1;

    if (type && NON_PROSE_TYPES.has(type)) return;
    if (isTextBlock(node)) {
      const text = textOf(node);
      stats.characters += text.length;
      stats.words += text.split(/\s+/).filter((token) => /[\p{L}\p{N}]/u.test(token)).length;
      return;
    }
    if (Array.isArray(node.children)) node.children.forEach((child) => visit(child as NodeLike));
  };

  value.forEach((node) => visit(node as NodeLike));
  stats.readingMinutes = stats.words === 0 ? 0 : Math.max(1, Math.round(stats.words / 230));
  return stats;
}

/** A text block. Slate keeps a text leaf beside every inline element, so a block holding text holds a leaf directly; one holding blocks never does. */
function isTextBlock(node: NodeLike): boolean {
  return Array.isArray(node.children) && node.children.some((child) => typeof (child as NodeLike).text === 'string');
}
