'use client';

import { CodeBlockRules } from '@platejs/code-block';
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
import { lowlight } from './lowlight';

export const CodeBlockKit = [
  CodeBlockPlugin.configure({
    // A fence is only structural once its author commits it with Enter. This
    // leaves ` ```lang` editable while it is being typed and matches the
    // interaction used by the other block-prefix shortcuts.
    inputRules: [CodeBlockRules.markdown({ on: 'break' })],
    node: { component: CodeBlockElement },
    options: { lowlight },
    shortcuts: { toggle: { keys: 'mod+alt+8' } },
  }),
  CodeLinePlugin.withComponent(CodeLineElement),
  CodeSyntaxPlugin.withComponent(CodeSyntaxLeaf),
];
