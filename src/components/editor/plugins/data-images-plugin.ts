import { createPlatePlugin, type PlateEditor } from 'platejs/react';
import type { Descendant, Path, TElement } from 'platejs';
import { toast } from 'sonner';

import { assetService } from '@/lib/asset-service';
import { isBrowserEditor } from '@/lib/product-mode';
import { useDocumentStore } from '@/editor/document/store';
import { relabelPastedFootnotes } from '@/editor/paste-footnotes';

/** The app stores no picture larger than this (the engine's limit for a document's images). */
export const MAX_PASTED_IMAGE_BYTES = 25 * 1024 * 1024;

/** About how many bytes a data URL's picture holds. */
export function dataUrlBytes(url: string): number {
  const comma = url.indexOf(',');
  if (comma < 0) return 0;
  const payload = url.length - comma - 1;
  return /;base64$/i.test(url.slice(0, comma)) ? Math.floor((payload * 3) / 4) : payload;
}

interface Pending {
  id: string;
  url: string;
}

/**
 * Pictures inside a pasted fragment that came as `data:` or web URLs (from a web page's or another editor's HTML): a
 * `data:` one over the limit is left out, the rest keep an id so they can be copied to the document's assets folder
 * once inserted (PDFs are printed offline, and a document should not reach the network when it opens).
 */
export function takeDataImages(fragment: Descendant[], pending: Pending[], dropped: { count: number }): Descendant[] {
  const out: Descendant[] = [];
  for (const node of fragment) {
    if (!node || typeof node !== 'object' || !('children' in node)) {
      out.push(node);
      continue;
    }
    const element = node as TElement & { url?: unknown; id?: unknown };
    if (element.type === 'img' && typeof element.url === 'string' && /^(?:data|https?):/i.test(element.url)) {
      if (/^data:/i.test(element.url) && dataUrlBytes(element.url) > MAX_PASTED_IMAGE_BYTES) {
        dropped.count += 1;
        continue;
      }
      const id = typeof element.id === 'string' && element.id ? element.id : crypto.randomUUID();
      pending.push({ id, url: element.url });
      out.push({ ...element, id } as Descendant);
      continue;
    }
    out.push({ ...element, children: takeDataImages(element.children as Descendant[], pending, dropped) } as Descendant);
  }
  return out;
}

/** A `data:` URL as a file. */
function dataUrlFile(url: string): File {
  const comma = url.indexOf(',');
  const meta = url.slice(5, comma);
  const type = meta.split(';')[0] || 'image/png';
  const payload = url.slice(comma + 1);
  const bytes = /;base64/i.test(meta)
    ? Uint8Array.from(atob(payload.replace(/\s+/g, '')), (c) => c.charCodeAt(0))
    : new TextEncoder().encode(decodeURIComponent(payload));
  return new File([bytes], `pasted.${type.split('/')[1]?.split('+')[0] || 'png'}`, { type });
}

/** Stores one picture beside the document: a `data:` one from its bytes, a web one downloaded as Markdown imports do. */
async function storeOne(url: string, draftId: string): Promise<{ url: string }> {
  if (/^data:/i.test(url)) return assetService.upload(crypto.randomUUID(), dataUrlFile(url), { type: 'draft-image', draftId, compress: true });
  const node: Record<string, unknown> = { type: 'img', url, children: [{ text: '' }] };
  const { materializeMarkdownImages } = await import('@/editor/export/markdown-assets');
  await materializeMarkdownImages([node] as never, draftId);
  return { url: String(node.url) };
}

async function storeDataImages(editor: PlateEditor, pending: Pending[]): Promise<void> {
  const draftId = useDocumentStore.getState().id;
  if (!draftId) return;
  for (const { id, url } of pending) {
    try {
      const stored = await storeOne(url, draftId);
      const entry = editor.api.node<TElement>({ at: [], match: (n) => (n as { id?: unknown }).id === id && (n as { url?: unknown }).url === url });
      if (!entry) continue;
      const at: Path = entry[1];
      // The stored copy replaces the embedded one; it is the same picture, so it is not an edit of its own to undo.
      editor.tf.withoutSaving(() => editor.tf.setNodes({ url: stored.url }, { at }));
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      toast.error(/^data:/i.test(url)
        ? `A pasted picture could not be stored beside the document: ${reason}`
        : 'A pasted web picture could not be downloaded, so it stays on the web and prints as “Image unavailable”. Save it and add it from the file.');
    }
  }
}

/**
 * In the app, pictures pasted as `data:` or web URLs go to the document's assets folder like any other pasted picture,
 * under the same 25 MiB limit, instead of making the document as large as its pictures or leaving them on the web.
 */
export const DataImagesPlugin = createPlatePlugin({ key: 'dataImages' }).overrideEditor(({ editor, tf: { insertFragment } }) => ({
  transforms: {
    insertFragment(pasted, options) {
      // Notes brought along with a pasted passage get labels of their own (paste-footnotes.ts).
      const fragment = relabelPastedFootnotes(pasted, editor.children);
      if (isBrowserEditor()) return insertFragment(fragment, options);
      const pending: Pending[] = [];
      const dropped = { count: 0 };
      const kept = takeDataImages(fragment, pending, dropped);
      if (dropped.count > 0) toast.error(`${dropped.count === 1 ? 'A pasted picture is' : `${dropped.count} pasted pictures are`} larger than 25 MB and ${dropped.count === 1 ? 'was' : 'were'} left out.`);
      insertFragment(kept, options);
      if (pending.length > 0) void storeDataImages(editor, pending);
    },
  },
}));
