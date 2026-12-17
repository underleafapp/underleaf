import { createPlatePlugin } from 'platejs/react';

import { fragmentToHtml, fragmentToText } from '@/editor/clipboard-out';

/**
 * A copy or cut from the page gives other apps clean text and HTML (clipboard-out.ts) in place of the editor's own
 * DOM; the editor's fragment, which Underleaf itself pastes from, is left as Slate wrote it.
 */
export const ClipboardOutPlugin = createPlatePlugin({ key: 'clipboardOut' }).overrideEditor(({ editor, tf: { setFragmentData } }) => ({
  transforms: {
    setFragmentData(data, originEvent) {
      setFragmentData(data, originEvent);
      try {
        const fragment = editor.api.fragment();
        if (!fragment || fragment.length === 0) return;
        data.setData('text/plain', fragmentToText(fragment));
        data.setData('text/html', fragmentToHtml(fragment));
      } catch {
        // Keep what Slate wrote.
      }
    },
  },
}));
