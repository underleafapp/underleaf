import {
  BaseFootnoteDefinitionPlugin,
  BaseFootnoteReferencePlugin,
} from '@platejs/footnote';
import { convertChildrenDeserialize, MarkdownPlugin, parseAttributes, remarkMdx } from '@platejs/markdown';
import { KEYS } from 'platejs';
import remarkEmoji from 'remark-emoji';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';

export const MarkdownPluginConfig = MarkdownPlugin.configure({
  options: {
    plainMarks: [KEYS.suggestion, KEYS.comment],
    remarkPlugins: [
      remarkMath,
      remarkGfm,
      remarkEmoji as any,
      remarkMdx,
    ],
    rules: {
      mdxTextExpression: {
        deserialize: (node: any) => ({ text: `{${node.value ?? ''}}` }),
      },
      mdxFlowExpression: {
        deserialize: (node: any) => ({ type: 'p', children: [{ text: `{${node.value ?? ''}}` }] }),
      },
      callout: {
        deserialize: (node: any, deco: any, options: any) => ({
          type: 'callout',
          ...parseAttributes(node.attributes),
          children: convertChildrenDeserialize(node.children || [], deco, options),
        }),
      },
    } as any,
  },
});

export const MarkdownKit = [
  BaseFootnoteReferencePlugin,
  BaseFootnoteDefinitionPlugin,
  MarkdownPluginConfig,
];
