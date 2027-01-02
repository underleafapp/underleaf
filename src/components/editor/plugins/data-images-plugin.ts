import { createPlatePlugin } from 'platejs/react';
import type { Descendant, TElement } from 'platejs';
import { toast } from 'sonner';

import { isBrowserEditor } from '@/lib/product-mode';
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

export interface Pending {
  id: string;
  url: string;
}

/**
 * Pictures inside a pasted fragment that came as `data:` or web URLs (from a web page's or another editor's HTML): a
 * `data:` one over the limit is left out, the rest keep an id so they can be copied to the document's assets folder
 * once inserted (PDFs are printed offline, and a document should not reach the network when it opens).
 */
export function takeDataImages(fragment: Descendant[], pending: Pending[], dropped: { count: number }, existingIds?: ReadonlySet<string>): Descendant[] {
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
      const candidate = typeof element.id === 'string' && element.id ? element.id : '';
      const id = candidate && !existingIds?.has(candidate) ? candidate : crypto.randomUUID();
      pending.push({ id, url: element.url });
      out.push({ ...element, id } as Descendant);
      continue;
    }
    out.push({ ...element, children: takeDataImages(element.children as Descendant[], pending, dropped, existingIds) } as Descendant);
  }
  return out;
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
      const existingIds = new Set<string>();
      const collect = (nodes: readonly unknown[]) => {
        for (const node of nodes) {
          if (!node || typeof node !== 'object') continue;
          const record = node as { id?: unknown; children?: unknown[] };
          if (typeof record.id === 'string') existingIds.add(record.id);
          if (Array.isArray(record.children)) collect(record.children);
        }
      };
      collect(editor.children);
      const kept = takeDataImages(fragment, pending, dropped, existingIds);
      if (dropped.count > 0) toast.error(`${dropped.count === 1 ? 'A pasted picture is' : `${dropped.count} pasted pictures are`} larger than 25 MB and ${dropped.count === 1 ? 'was' : 'were'} left out.`);
      insertFragment(kept, options);
      // Storing them (and the decoding it needs) loads on the first such paste.
      if (pending.length > 0) void import('./data-images-store').then(({ storeDataImages }) => storeDataImages(editor, pending));
    },
  },
}));
