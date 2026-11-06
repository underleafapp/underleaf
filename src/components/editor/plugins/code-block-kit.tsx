'use client';

import { KEYS, defineInputRule } from 'platejs';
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

export const CodeBlockKit = [
  CodeBlockPlugin.configure({
    inputRules: [codeFenceRule],
    node: { component: CodeBlockElement },
    // The code element loads grammars on its first render and redecorates.
    options: { defaultLanguage: 'auto' },
    shortcuts: { toggle: { keys: 'mod+alt+8' } },
  }),
  CodeLinePlugin.withComponent(CodeLineElement),
  CodeSyntaxPlugin.withComponent(CodeSyntaxLeaf),
];
