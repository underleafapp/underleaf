'use client';

import { HeadingRules } from '@platejs/basic-nodes';
import {
  BlockquotePlugin,
  H1Plugin,
  H2Plugin,
  H3Plugin,
  H4Plugin,
  H5Plugin,
  H6Plugin,
  HorizontalRulePlugin,
} from '@platejs/basic-nodes/react';
import { createBlockStartInputRule, KEYS, type SlateEditor, type TRange } from 'platejs';
import { ParagraphPlugin } from 'platejs/react';

import { BlockquoteElement } from '@/components/ui/blockquote-node';
import {
  H1Element,
  H2Element,
  H3Element,
  H4Element,
  H5Element,
  H6Element,
} from '@/components/ui/heading-node';
import { HrElement } from '@/components/ui/hr-node';
import { ParagraphElement } from '@/components/ui/paragraph-node';

const LIST_PROPS = [KEYS.listType, KEYS.indent, KEYS.listStart, KEYS.listRestart, KEYS.listRestartPolite, KEYS.listChecked];

/** The caret's block, when it is a plain top-level paragraph (not a list item). */
const topLevelParagraph = (editor: SlateEditor) => {
  const entry = editor.api.block();
  if (!entry) return;
  const [node, path] = entry;
  if (path.length !== 1 || node.type !== editor.getType(KEYS.p) || node[KEYS.listType]) return;
  return entry;
};

const insideCodeOrQuote = (editor: SlateEditor) =>
  editor.api.some({ match: { type: [editor.getType(KEYS.codeBlock), editor.getType(KEYS.blockquote)] } });

/**
 * `---`, `___ ` and `*** ` make a rule only from a top-level paragraph. The
 * typed marker is removed first (an hr is void, so text left in it corrupts
 * the document), and the paragraph that follows is a sibling at the top level.
 */
const applyHorizontalRule = (editor: SlateEditor, range: TRange) => {
  const entry = topLevelParagraph(editor);
  if (!entry) return false;
  const [, path] = entry;
  editor.tf.withoutNormalizing(() => {
    editor.tf.delete({ at: range });
    editor.tf.setNodes({ type: editor.getType(KEYS.hr) }, { at: path });
    editor.tf.insertNodes(
      { type: editor.getType(KEYS.p), children: [{ text: '' }] },
      { at: [path[0] + 1], select: true }
    );
  });
  return true;
};

const horizontalRuleRule = (match: string | RegExp, trigger: string) =>
  createBlockStartInputRule({
    enabled: ({ editor }) => !!topLevelParagraph(editor),
    match,
    trigger,
    apply: ({ editor }, found) => applyHorizontalRule(editor, found.range),
  });

/** `> ` quotes the block, leaving any list it was in. */
const blockquoteRule = createBlockStartInputRule({
  enabled: ({ editor }) => !insideCodeOrQuote(editor),
  match: '>',
  trigger: ' ',
  apply: ({ editor }, found) => {
    const entry = editor.api.block();
    if (!entry) return false;
    editor.tf.withoutNormalizing(() => {
      editor.tf.delete({ at: found.range });
      editor.tf.unsetNodes(LIST_PROPS, { at: entry[1] });
      editor.tf.wrapNodes(
        { type: editor.getType(KEYS.blockquote), children: [] },
        { at: entry[1] }
      );
    });
    return true;
  },
});

export const BasicBlocksKit = [
  ParagraphPlugin.withComponent(ParagraphElement),
  H1Plugin.configure({
    inputRules: [HeadingRules.markdown()],
    node: {
      component: H1Element,
    },
    shortcuts: { toggle: { keys: 'mod+alt+1' } },
  }),
  H2Plugin.configure({
    inputRules: [HeadingRules.markdown()],
    node: {
      component: H2Element,
    },
    shortcuts: { toggle: { keys: 'mod+alt+2' } },
  }),
  H3Plugin.configure({
    inputRules: [HeadingRules.markdown()],
    node: {
      component: H3Element,
    },
    shortcuts: { toggle: { keys: 'mod+alt+3' } },
  }),
  H4Plugin.configure({
    inputRules: [HeadingRules.markdown()],
    node: {
      component: H4Element,
    },
    shortcuts: { toggle: { keys: 'mod+alt+4' } },
  }),
  H5Plugin.configure({
    inputRules: [HeadingRules.markdown()],
    node: {
      component: H5Element,
    },
    shortcuts: { toggle: { keys: 'mod+alt+5' } },
  }),
  H6Plugin.configure({
    inputRules: [HeadingRules.markdown()],
    node: {
      component: H6Element,
    },
    shortcuts: { toggle: { keys: 'mod+alt+6' } },
  }),
  BlockquotePlugin.configure({
    inputRules: [blockquoteRule],
    node: { component: BlockquoteElement },
    shortcuts: { toggle: { keys: 'mod+shift+period' } },
  }),
  HorizontalRulePlugin.configure({
    inputRules: [
      horizontalRuleRule(/^(--|—)$/, '-'),
      horizontalRuleRule('___', ' '),
      horizontalRuleRule('***', ' '),
    ],
    node: {
      component: HrElement,
    },
  }),
];
