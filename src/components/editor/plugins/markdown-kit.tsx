import {
  BaseFootnoteDefinitionPlugin,
  BaseFootnoteReferencePlugin,
} from '@platejs/footnote';
import { convertChildrenDeserialize, MarkdownPlugin, parseAttributes, remarkMdx, remarkMention } from '@platejs/markdown';
import { KEYS } from 'platejs';
import remarkEmoji from 'remark-emoji';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';

export const MarkdownKit = [
  BaseFootnoteReferencePlugin,
  BaseFootnoteDefinitionPlugin,
  MarkdownPlugin.configure({
    options: {
      plainMarks: [KEYS.suggestion, KEYS.comment],
      remarkPlugins: [
        remarkMath,
        remarkGfm,
        remarkEmoji as any,
        remarkMdx,
        remarkMention,
      ],
      rules: {
        mermaid: {
          serialize: (node: any) => ({
            type: 'code',
            lang: 'mermaid',
            value: node.source || node.value || '',
          }),
        },
        drawing: {
          serialize: (node: any) => ({
            type: 'code',
            lang: 'drawing',
            value: node.caption ? `caption: ${node.caption}` : '',
          }),
        },
        barchart: {
          serialize: (node: any) => ({
            type: 'code',
            lang: 'chart',
            value: JSON.stringify({
              title: node.title,
              labels: node.labels,
              datasets: node.datasets,
            }),
          }),
        },
        callout: {
          deserialize: (node: any, deco: any, options: any) => ({
            type: 'callout',
            ...parseAttributes(node.attributes),
            children: convertChildrenDeserialize(node.children || [], deco, options),
          }),
        },
        problem: {
          serialize: (node: any) => ({
            type: 'blockquote',
            children: [
              {
                type: 'paragraph',
                children: [{ type: 'text', value: node.number ? `Problem ${node.number}` : 'Problem' }],
              },
            ],
          }),
        },
        problem_question: {
          serialize: () => ({
            type: 'paragraph',
            children: [{ type: 'text', value: '' }],
          }),
        },
        problem_solution: {
          serialize: () => ({
            type: 'paragraph',
            children: [{ type: 'text', value: 'Solution: ' }],
          }),
        },
        definition: {
          serialize: (node: any) => ({
            type: 'blockquote',
            children: [
              {
                type: 'paragraph',
                children: [{ type: 'text', value: node.title || 'Definition' }],
              },
            ],
          }),
        },
      } as any,
    },
  }),
];
