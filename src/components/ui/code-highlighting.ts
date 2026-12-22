import { useEffect } from 'react';
import { setCodeBlockToDecorations } from '@platejs/code-block';
import { CodeBlockPlugin } from '@platejs/code-block/react';
import type { NodeEntry, TCodeBlockElement } from 'platejs';
import type { PlateEditor } from 'platejs/react';

/**
 * Colors the code already on the page once the grammars have loaded.
 *
 * A code line reads its colors from what its block worked out. On a redraw the lines are asked before their block, so
 * without working the blocks out first every line answered "no colors" and stayed plain until someone typed in it.
 */
export function colorCodeBlocks(editor: PlateEditor, lowlight: unknown): void {
  editor.setOptions(CodeBlockPlugin, { lowlight: lowlight as never });
  const type = editor.getType(CodeBlockPlugin.key);
  for (const entry of editor.api.nodes({ at: [], match: { type } })) setCodeBlockToDecorations(editor, entry as NodeEntry<TCodeBlockElement>);
  editor.api.redecorate();
}

/** Loads the code grammars with the first code block on the page. */
export function useCodeHighlighting(editor: PlateEditor): void {
  useEffect(() => {
    if (editor.getOptions(CodeBlockPlugin).lowlight) return;
    let active = true;
    void import('@/components/editor/plugins/lowlight').then(({ lowlight }) => {
      if (active && !editor.getOptions(CodeBlockPlugin).lowlight) colorCodeBlocks(editor, lowlight);
    }).catch(() => { /* Keep source editable if the optional grammar chunk fails. */ });
    return () => { active = false; };
  }, [editor]);
}
