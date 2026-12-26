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

/** A record block's fields that are not words on the page. */
const ENTRY_SETTINGS = new Set(['type', 'id', 'kind', 'variant', 'children', 'align', 'width', 'currency']);

interface NodeLike {
  type?: unknown;
  text?: unknown;
  children?: unknown;
}

const empty = (): DocumentStats => ({ words: 0, characters: 0, readingMinutes: 0, headings: 0, tables: 0, figures: 0, equations: 0 });

/** A block's own counts, kept for as long as the block is: an edit replaces only the block it is in. */
const counted = new WeakMap<object, DocumentStats>();

/** The document's counts, from the editor's value. Only blocks that changed since the last call are counted again. */
export function documentStats(value: readonly unknown[]): DocumentStats {
  const stats = empty();
  for (const node of value) {
    if (typeof node !== 'object' || node === null) continue;
    let block = counted.get(node);
    if (!block) counted.set(node, (block = blockStats(node as NodeLike)));
    stats.words += block.words;
    stats.characters += block.characters;
    stats.headings += block.headings;
    stats.tables += block.tables;
    stats.figures += block.figures;
    stats.equations += block.equations;
  }
  stats.readingMinutes = stats.words === 0 ? 0 : Math.max(1, Math.round(stats.words / 230));
  return stats;
}

/** Words in some blocks. */
export function countWords(value: readonly unknown[]): number {
  return documentStats(value).words;
}

function blockStats(root: NodeLike): DocumentStats {
  const stats = empty();

  const textOf = (node: NodeLike): string => {
    if (typeof node.text === 'string') return node.text;
    return Array.isArray(node.children) ? node.children.map((child) => textOf(child as NodeLike)).join('') : '';
  };

  /** Counts a text, or every text in a record field. */
  const count = (value: unknown) => {
    if (typeof value === 'string') {
      if (value.startsWith('data:')) return;
      stats.characters += value.length;
      stats.words += value.split(/\s+/).filter((token) => /[\p{L}\p{N}]/u.test(token)).length;
    } else if (typeof value === 'object' && value !== null) {
      for (const [key, inner] of Object.entries(value)) if (key !== 'url') count(inner);
    }
  };

  const visit = (node: NodeLike) => {
    const type = typeof node.type === 'string' ? node.type : undefined;
    if (type && /^h[1-6]$/.test(type)) stats.headings += 1;
    else if (type === 'table') stats.tables += 1;
    else if (type === 'equation') stats.equations += 1;
    else if (type && FIGURE_TYPES.has(type)) stats.figures += 1;

    if (type && NON_PROSE_TYPES.has(type)) return;
    // A record block (résumé, invoice, cover…) keeps what it prints in fields, not in its children.
    if (type === 'entry') {
      for (const [key, value] of Object.entries(node)) if (!ENTRY_SETTINGS.has(key)) count(value);
      return;
    }
    if (isTextBlock(node)) {
      count(textOf(node));
      return;
    }
    if (Array.isArray(node.children)) node.children.forEach((child) => visit(child as NodeLike));
  };

  visit(root);
  return stats;
}

/** A text block. Slate keeps a text leaf beside every inline element, so a block holding text holds a leaf directly; one holding blocks never does. */
function isTextBlock(node: NodeLike): boolean {
  return Array.isArray(node.children) && node.children.some((child) => typeof (child as NodeLike).text === 'string');
}
