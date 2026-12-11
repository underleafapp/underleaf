'use client';

import { KEYS, defineInputRule, type SlateEditor } from 'platejs';
import {
  CodeBlockPlugin,
  CodeLinePlugin,
  CodeSyntaxPlugin,
} from '@platejs/code-block/react';
import {
  CodeBlockElement,
  CodeLineElement,
  CodeSyntaxLeaf,
} from '@/components/ui/code-block-node';
import { normalizeCodeLanguage } from '@/components/ui/code-block-languages';

/**
 * A paragraph that reads ``` or ```python turns into a code block when Enter
 * is pressed, with the language after the backticks. Converting on Enter
 * rather than on the third backtick leaves room to type the language.
 */
const FENCE = /^```([\w+#.-]*)\s*$/;

const codeFenceRule = defineInputRule({
  priority: 100,
  target: 'insertBreak',
  enabled: ({ editor }) => !editor.api.some({ match: { type: editor.getType(KEYS.codeBlock) } }),
  resolve: ({ editor }) => {
    const entry = editor.api.block();
    if (!entry || !editor.selection || !editor.api.isCollapsed()) return;
    const [node, path] = entry;
    if (node.type !== editor.getType(KEYS.p) || !editor.api.isEnd(editor.selection.focus, path)) return;
    const match = FENCE.exec(editor.api.string(path));
    if (!match) return;
    return { path, lang: normalizeCodeLanguage(match[1]) || undefined };
  },
  apply: ({ editor }, { path, lang }) => {
    editor.tf.withoutNormalizing(() => {
      editor.tf.removeNodes({ at: path });
      editor.tf.insertNodes(
        {
          type: editor.getType(KEYS.codeBlock),
          ...(lang ? { lang } : {}),
          children: [{ type: editor.getType(KEYS.codeLine), children: [{ text: '' }] }],
        },
        { at: path }
      );
    });
    const start = editor.api.start([...path, 0]);
    if (start) editor.tf.select(start);
    return true;
  },
});

/**
 * Enter on a blank last line that follows another blank line leaves the code
 * block: the two blank lines are dropped and a paragraph follows the block,
 * the way three Enters end a code block in most editors.
 */
const exitCodeBlock = (editor: SlateEditor): boolean => {
  if (!editor.selection || !editor.api.isCollapsed()) return false;
  const block = editor.api.above({ match: { type: editor.getType(KEYS.codeBlock) } });
  const line = editor.api.above({ match: { type: editor.getType(KEYS.codeLine) } });
  if (!block || !line) return false;
  const [blockNode, blockPath] = block;
  const lines = blockNode.children;
  const index = line[1][line[1].length - 1];
  if (lines.length < 3 || index !== lines.length - 1) return false;
  const blank = (i: number) => editor.api.string([...blockPath, i]) === '';
  if (!blank(index) || !blank(index - 1)) return false;
  const after = [...blockPath.slice(0, -1), blockPath[blockPath.length - 1] + 1];
  editor.tf.withoutNormalizing(() => {
    editor.tf.removeNodes({ at: [...blockPath, index] });
    editor.tf.removeNodes({ at: [...blockPath, index - 1] });
    editor.tf.insertNodes(
      { type: editor.getType(KEYS.p), children: [{ text: '' }] },
      { at: after }
    );
  });
  const start = editor.api.start(after);
  if (start) editor.tf.select(start);
  return true;
};

export const CodeBlockKit = [
  CodeBlockPlugin.configure({
    inputRules: [codeFenceRule],
    node: { component: CodeBlockElement },
    // The code element loads grammars on its first render and redecorates.
    options: { defaultLanguage: 'auto' },
    shortcuts: { toggle: { keys: 'mod+alt+8' } },
    // Runs before the code block's own Enter, which indents the new line.
  }).overrideEditor(({ editor, tf: { insertBreak } }) => ({
    transforms: {
      insertBreak() {
        if (exitCodeBlock(editor)) return;
        insertBreak();
      },
    },
  })),
  CodeLinePlugin.withComponent(CodeLineElement),
  CodeSyntaxPlugin.withComponent(CodeSyntaxLeaf),
];
