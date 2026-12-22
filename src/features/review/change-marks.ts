import { diffInlineText, type DiffTextToken } from '@/editor/document/diff';
import { isNodeRecord, nodeChildren } from '@/editor/document/node-utils';
import type { BlockNode } from '@/features/local-agent/turn-changes';

/** What one stretch of a text node shows: added words, and removed words drawn before or after it. */
export interface TextMark {
  /** Path of the text node inside the block. */
  path: number[];
  start: number;
  end: number;
  added?: boolean;
  removedBefore?: string;
  removedAfter?: string;
}

export interface BlockMarks {
  text: TextMark[];
  /** The block as a whole: new, or changed in a way its words don't show (a chart, an image, a style). */
  whole?: 'added' | 'changed';
}

/** Longer removed text is cut: the mark says what went, it does not reprint a page. */
const MAX_REMOVED_CHARS = 600;

interface TextPiece { path: number[]; start: number; text: string }

/** A block's words as one string, one line per paragraph or cell in it, and where each text node starts. */
function readText(block: BlockNode): { text: string; pieces: TextPiece[] } {
  const pieces: TextPiece[] = [];
  let text = '';
  let line: unknown = null;
  const walk = (node: unknown, path: number[], owner: unknown) => {
    if (!isNodeRecord(node)) return;
    if (typeof node.text === 'string') {
      if (line !== null && line !== owner) text += '\n';
      line = owner;
      pieces.push({ path, start: text.length, text: node.text });
      text += node.text;
      return;
    }
    const children = nodeChildren(node);
    // The element holding text is the line; links and formulas inside it are part of that line.
    const holdsText = children.some((child) => isNodeRecord(child) && typeof child.text === 'string');
    children.forEach((child, index) => walk(child, [...path, index], owner ?? (holdsText ? node : null)));
  };
  walk(block, [], null);
  return { text, pieces };
}

interface Change { removed: string; added: string }

/** The difference as runs of kept text and changes, with changes a word or a space apart joined into one phrase. */
export function phraseDiff(before: string, after: string): (string | Change)[] {
  const out: (string | Change)[] = [];
  const last = () => out[out.length - 1];
  const change = (): Change => {
    const current = last();
    if (current && typeof current !== 'string') return current;
    const next = { removed: '', added: '' };
    out.push(next);
    return next;
  };
  const tokens: DiffTextToken[] = trimmedDiff(before, after);
  tokens.forEach((token, index) => {
    if (token.type === 'removed') { change().removed += token.text; return; }
    if (token.type === 'added') { change().added += token.text; return; }
    const between = index > 0 && index < tokens.length - 1;
    const joins = between && !token.text.includes('\n') && token.text.trim().split(/\s+/).length <= 1;
    if (joins && last() && typeof last() !== 'string') {
      const current = change();
      current.removed += token.text;
      current.added += token.text;
      return;
    }
    out.push(token.text);
  });
  return out;
}

/** Words, spaces and single punctuation marks, so a comma does not take the word before it along. */
const WORDS = /\s+|[\p{L}\p{N}_'’-]+|[^\s]/gu;

/** The word diff of the part that differs, so a small edit in a long table stays a small comparison. */
function trimmedDiff(before: string, after: string): DiffTextToken[] {
  const a = before.match(WORDS) ?? [];
  const b = after.match(WORDS) ?? [];
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head += 1;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail += 1;
  const equal = (text: string): DiffTextToken[] => text ? [{ type: 'equal', text }] : [];
  return [
    ...equal(a.slice(0, head).join('')),
    ...diffInlineText(a.slice(head, a.length - tail).join(''), b.slice(head, b.length - tail).join('')).tokens,
    ...equal(a.slice(a.length - tail).join('')),
  ];
}

function shorten(text: string): string {
  const flat = text.replace(/\s*\n\s*/g, ' ');
  return flat.length > MAX_REMOVED_CHARS ? `${flat.slice(0, MAX_REMOVED_CHARS)}…` : flat;
}

/** What to draw on `now` so it shows how it differs from `before` (null for a block that was not there). */
export function markBlock(before: BlockNode | null, now: BlockNode): BlockMarks {
  if (!before) return { text: [], whole: 'added' };
  const { text, pieces } = readText(now);
  const was = readText(before).text;
  if (was === text) return { text: [], whole: 'changed' };

  // Each character that starts or ends a mark, by its place in the block's text.
  const added: [number, number][] = [];
  const removedBefore = new Map<number, string>();
  const removedAfter = new Map<number, string>();
  let at = 0;
  let lost = false;
  for (const part of phraseDiff(was, text)) {
    if (typeof part === 'string') { at += part.length; continue; }
    if (part.removed.trim()) {
      const removed = shorten(part.removed);
      if (at < text.length && text[at] !== '\n') removedBefore.set(at, removed);
      else if (at > 0 && text[at - 1] !== '\n') removedAfter.set(at - 1, removed);
      else lost = true;
    }
    if (part.added) added.push([at, at + part.added.length]);
    at += part.added.length;
  }

  const marks: TextMark[] = [];
  for (const piece of pieces) {
    const from = piece.start;
    const to = from + piece.text.length;
    if (to === from) continue;
    const cuts = new Set([from, to]);
    for (const [start, end] of added) { if (start > from && start < to) cuts.add(start); if (end > from && end < to) cuts.add(end); }
    for (const spot of [...removedBefore.keys(), ...removedAfter.keys()]) {
      if (spot < from || spot >= to) continue;
      cuts.add(spot);
      cuts.add(spot + 1);
    }
    const stops = [...cuts].sort((a, b) => a - b);
    for (let index = 0; index < stops.length - 1; index += 1) {
      const start = stops[index]!;
      const end = stops[index + 1]!;
      const isAdded = added.some(([a, b]) => start >= a && end <= b);
      const one = end - start === 1;
      const beforeText = one ? removedBefore.get(start) : undefined;
      const afterText = one ? removedAfter.get(start) : undefined;
      if (!isAdded && beforeText === undefined && afterText === undefined) continue;
      marks.push({
        path: piece.path, start: start - from, end: end - from,
        ...(isAdded ? { added: true } : {}),
        ...(beforeText !== undefined ? { removedBefore: beforeText } : {}),
        ...(afterText !== undefined ? { removedAfter: afterText } : {}),
      });
    }
  }
  return { text: marks, ...(marks.length === 0 || lost ? { whole: 'changed' as const } : {}) };
}

/** The plain words of a block that is gone, for the struck-out line drawn where it was. */
export function removedText(block: BlockNode): string {
  const { text } = readText(block);
  const flat = text.trim();
  return flat.length > MAX_REMOVED_CHARS ? `${flat.slice(0, MAX_REMOVED_CHARS)}…` : flat;
}
