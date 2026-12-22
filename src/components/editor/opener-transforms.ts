import type { PlateEditor } from 'platejs/react';

import { createEntryNode } from '@underleaf/document-core/entry';
import { coverFieldsFromFrontMatter, frontMatterFromCover, isCoverBlock, openingParagraphs } from '@underleaf/document-core/opener';
import { insertDocumentNodes } from '@/editor/document/editor-command-adapter';
import { useDocumentStore } from '@/editor/document/store';
import type { PublishingSettings } from '@/editor/document/schema';

/**
 * A document opens with a cover page or a title block, never both (see document-core/opener.ts). Adding one takes
 * the place of the other and carries its title, subtitle, authors, affiliation and date across.
 */

/** The fields of the older `coverPage` setting that a cover block has too. */
const LEGACY_COVER_FIELDS = ['title', 'subject', 'author', 'college', 'registrationNumber', 'date', 'logo', 'variant'] as const;

function legacyCover(publishing: PublishingSettings): Record<string, unknown> | undefined {
  const cover = publishing.coverPage as Record<string, unknown> | undefined;
  return cover?.enabled === true ? cover : undefined;
}

/** Turns the older cover setting off, keeping what it held. */
function withoutLegacyCover(publishing: PublishingSettings): PublishingSettings {
  const cover = publishing.coverPage as Record<string, unknown> | undefined;
  return cover?.enabled === true ? { ...publishing, coverPage: { ...cover, enabled: false } } : publishing;
}

function withoutFrontMatter(publishing: PublishingSettings): PublishingSettings {
  const next = { ...publishing } as Record<string, unknown>;
  delete next.frontMatter;
  return next as PublishingSettings;
}

function nodeId(node: unknown): string | undefined {
  const id = (node as { id?: unknown } | undefined)?.id;
  return typeof id === 'string' ? id : undefined;
}

/** The abstract and keywords, which a cover has no place for, as paragraphs. */
function openingNodes(frontMatter: unknown): Record<string, unknown>[] {
  return openingParagraphs(frontMatter).map(({ label, text }) => ({
    type: 'p',
    children: label ? [{ text: label, bold: true }, { text: ` ${text}` }] : [{ text }],
  }));
}

/** Cover fields set from `fields`: only the empty ones, or with `overwrite` every one `fields` names. */
function fillCover(cover: Record<string, unknown>, fields: Record<string, unknown>, overwrite = false): Record<string, unknown> {
  const filled: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(fields)) {
    if (value === undefined || value === '' || value === cover[key]) continue;
    if (overwrite || !(typeof cover[key] === 'string' && (cover[key] as string).trim())) filled[key] = value;
  }
  return filled;
}

/**
 * Inserts a cover block at the top of the document. A title block becomes part of it (its abstract and keywords
 * follow it as paragraphs), and so does the older cover setting. The caret stays where the person was writing.
 */
export function insertCoverBlock(editor: PlateEditor): void {
  const store = useDocumentStore.getState();
  const publishing = store.publishing;
  const legacy = legacyCover(publishing);
  const node: Record<string, unknown> = createEntryNode('cover');
  if (legacy) for (const key of LEGACY_COVER_FIELDS) if (legacy[key] !== undefined && legacy[key] !== '') node[key] = legacy[key];
  Object.assign(node, fillCover(node, { ...coverFieldsFromFrontMatter(publishing.frontMatter) }));
  const after = openingNodes(publishing.frontMatter);

  const first = editor.children[0];
  const beforeId = nodeId(first);
  const here = editor.selection?.anchor.path[0];
  const inserted = beforeId
    ? insertDocumentNodes(editor, [node, ...after], { select: true, beforeId })
    : insertDocumentNodes(editor, [node, ...after], { select: true });
  if (!inserted) return;
  if (beforeId && here !== undefined) editor.tf.select(editor.api.start([here + 1 + after.length])!);
  if (legacy || publishing.frontMatter !== undefined) store.setPublishing((prev) => withoutFrontMatter(withoutLegacyCover(prev)));
}

/**
 * Moves the title block into the document's first cover block, when an agent or a paste left the document with both.
 * Its abstract and keywords go after the cover as paragraphs. The title block fills the cover's empty fields, or with
 * `overwrite` (a paste, whose fields are the newer word) replaces the ones it names. Returns false with no cover block.
 */
export function moveTitleBlockIntoCover(editor: PlateEditor, options: { overwrite?: boolean; frontMatter?: unknown } = {}): boolean {
  const store = useDocumentStore.getState();
  const index = editor.children.findIndex(isCoverBlock);
  if (index < 0) return false;
  const cover = editor.children[index] as Record<string, unknown>;
  const frontMatter = store.publishing.frontMatter;
  const filled = fillCover(cover, { ...coverFieldsFromFrontMatter(frontMatter) }, false);
  // A paste's own fields replace the cover's; the rest of the title block only fills what the cover lacks.
  if (options.overwrite) Object.assign(filled, fillCover(cover, { ...coverFieldsFromFrontMatter(options.frontMatter) }, true));
  editor.tf.withoutNormalizing(() => {
    if (Object.keys(filled).length > 0) editor.tf.setNodes(filled, { at: [index] });
    const after = openingNodes(frontMatter);
    const coverId = nodeId(cover);
    if (after.length > 0 && coverId) insertDocumentNodes(editor, after, { afterId: coverId });
  });
  store.setPublishing((prev) => withoutFrontMatter(prev));
  return true;
}

/**
 * Adds the title block. A cover (block or the older setting) gives it its fields and is removed, since a document
 * has one or the other. With neither, it starts with the document's name.
 */
export function addTitleBlock(editor: PlateEditor, documentTitle: string): void {
  const store = useDocumentStore.getState();
  const publishing = store.publishing;
  const coverIndex = editor.children.findIndex(isCoverBlock);
  const cover = coverIndex >= 0 ? editor.children[coverIndex] as Record<string, unknown> : legacyCover(publishing);
  const carried = frontMatterFromCover(cover, publishing.frontMatter);
  const frontMatter = carried ?? { title: documentTitle.trim() || 'Untitled' };
  // frontMatterFromCover keeps every field within the title block's limits, so what the cover held is carried whole.
  if (coverIndex >= 0) {
    editor.tf.withoutNormalizing(() => {
      for (let at = editor.children.length - 1; at >= 0; at--) if (isCoverBlock(editor.children[at])) editor.tf.removeNodes({ at: [at] });
      // A document that was only a cover keeps an empty paragraph to write in.
      if (editor.children.length === 0) editor.tf.insertNodes({ type: 'p', id: crypto.randomUUID(), children: [{ text: '' }] }, { at: [0] });
    });
  }
  store.setPublishing((prev) => ({ ...withoutLegacyCover(prev), frontMatter }) as PublishingSettings);
}
