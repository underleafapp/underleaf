import { createPlatePlugin } from 'platejs/react';

type ClipboardOut = typeof import('@/editor/clipboard-out');

// Loaded once the editor exists (a copy needs it synchronously); until then Slate's own data is kept.
let clipboardOut: ClipboardOut | undefined;
function loadClipboardOut(): void {
  if (!clipboardOut) void import('@/editor/clipboard-out').then((module) => { clipboardOut = module; });
}

/**
 * A copy or cut from the page gives other apps clean text and HTML (clipboard-out.ts) in place of the editor's own
 * DOM; the editor's fragment, which Underleaf itself pastes from, is left as Slate wrote it.
 */
export const ClipboardOutPlugin = createPlatePlugin({ key: 'clipboardOut' }).overrideEditor(({ editor, tf: { setFragmentData } }) => {
  loadClipboardOut();
  return {
    transforms: {
      setFragmentData(data, originEvent) {
        setFragmentData(data, originEvent);
        try {
          const fragment = editor.api.fragment();
          if (!clipboardOut || !fragment || fragment.length === 0) return;
          data.setData('text/plain', clipboardOut.fragmentToText(fragment));
          data.setData('text/html', clipboardOut.fragmentToHtml(fragment));
        } catch {
          // Keep what Slate wrote.
        }
      },
    },
  };
});
