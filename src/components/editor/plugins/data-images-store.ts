import type { PlateEditor } from 'platejs/react';
import type { Path, TElement } from 'platejs';
import { toast } from 'sonner';

import { assetService } from '@/lib/asset-service';
import { useDocumentStore } from '@/editor/document/store';
import type { Pending } from './data-images-plugin';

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

export async function storeDataImages(editor: PlateEditor, pending: Pending[]): Promise<void> {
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
      if (/^data:/i.test(url)) {
        // Left in place, the picture's bytes would stay inside the document file (past the upload limit, and
        // unreadable anyway), so it is taken out again.
        const entry = editor.api.node<TElement>({ at: [], match: (n) => (n as { id?: unknown }).id === id && (n as { url?: unknown }).url === url });
        if (entry) editor.tf.withoutSaving(() => editor.tf.removeNodes({ at: entry[1] }));
        toast.error(`A pasted picture was left out because it could not be stored beside the document: ${reason}`);
      } else {
        toast.error('A pasted web picture could not be downloaded, so it stays on the web and prints as “Image unavailable”. Save it and add it from the file.');
      }
    }
  }
}
