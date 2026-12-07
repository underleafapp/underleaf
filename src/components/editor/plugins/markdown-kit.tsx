import {
  BaseFootnoteDefinitionPlugin,
  BaseFootnoteReferencePlugin,
} from '@platejs/footnote';
import {
  convertChildrenDeserialize,
  MarkdownPlugin,
  type MdDecoration,
  type MdMdxJsxFlowElement,
  type MdRules,
  type DeserializeMdOptions,
  remarkMdx,
} from '@platejs/markdown';
import { KEYS } from 'platejs';
import remarkEmoji from 'remark-emoji';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import type { Plugin } from 'unified';
import { editorMarkdownRules } from '@underleaf/document-export/markdown-rules';
import { isNodeRecord } from '@/editor/document/node-utils';

interface MarkdownExpressionNode {
  value?: string | null;
}

/**
 * Parse only literal MDX attributes. Expression attributes are deliberately
 * ignored because evaluating arbitrary expressions during import is unsafe.
 */
function parseCalloutAttributes(attributes: MdMdxJsxFlowElement['attributes']): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const attribute of attributes) {
    if (attribute.type !== 'mdxJsxAttribute' || !attribute.name || typeof attribute.value !== 'string') continue;
    try {
      const parsed: unknown = JSON.parse(attribute.value);
      result[attribute.name] = isNodeRecord(parsed) || Array.isArray(parsed) || typeof parsed === 'string' || typeof parsed === 'number' || typeof parsed === 'boolean'
        ? parsed
        : null;
    } catch {
      result[attribute.name] = attribute.value;
    }
  }
  return result;
}

const markdownRules = {
  ...editorMarkdownRules,
  mdxTextExpression: {
    deserialize: (node: MarkdownExpressionNode) => ({ text: `{${node.value ?? ''}}` }),
  },
  mdxFlowExpression: {
    deserialize: (node: MarkdownExpressionNode) => ({ type: 'p', children: [{ text: `{${node.value ?? ''}}` }] }),
  },
  callout: {
    deserialize: (
      node: MdMdxJsxFlowElement,
      deco: MdDecoration,
      options: DeserializeMdOptions,
    ) => ({
      ...parseCalloutAttributes(node.attributes),
      type: 'callout',
      children: convertChildrenDeserialize(node.children, deco, options),
    }),
  },
} satisfies MdRules;

// remark-emoji specializes its transformer to mdast Root while Plate's
// markdown options expose unified's broader Plugin<Node> type. Keep this
// third-party variance bridge explicit and localized instead of using `any`.
const remarkEmojiPlugin = remarkEmoji as unknown as Plugin;

export const MarkdownPluginConfig = MarkdownPlugin.configure({
  options: {
    plainMarks: [KEYS.suggestion, KEYS.comment],
    remarkPlugins: [
      remarkMath,
      remarkGfm,
      remarkEmojiPlugin,
      remarkMdx,
    ],
    rules: markdownRules,
  },
});

export const MarkdownKit = [
  BaseFootnoteReferencePlugin,
  BaseFootnoteDefinitionPlugin,
  MarkdownPluginConfig,
];
