import { htmlListProperties } from '@/editor/html-node-properties';
'use client';

import {
  isOrderedList,
  TaskListRules,
  toggleList,
} from '@platejs/list';
import { ListPlugin } from '@platejs/list/react';
import { createBlockStartInputRule, KEYS, type SlateEditor } from 'platejs';

import { IndentKit } from '@/components/editor/plugins/indent-kit';
import { BlockList } from '@/components/ui/block-list';

const notInCode = ({ editor }: { editor: SlateEditor }) =>
  !editor.api.some({ match: { type: [editor.getType(KEYS.codeBlock)] } });

/**
 * Starts a list at the caret's block. A block that is already a list item
 * changes only its own marker: Plate's toggle would restyle every sibling
 * item, turning the bullets above into a numbered list.
 */
const startList = (editor: SlateEditor, listStyleType: string, start?: number) => {
  const entry = editor.api.block();
  if (!entry) return;
  const [node, path] = entry;
  if (node[KEYS.listType]) {
    editor.tf.unsetNodes([KEYS.listChecked, KEYS.listStart, KEYS.listRestart, KEYS.listRestartPolite], { at: path });
    editor.tf.setNodes(
      { [KEYS.listType]: listStyleType, ...(start && start > 1 ? { [KEYS.listRestartPolite]: start } : {}) },
      { at: path }
    );
    return;
  }
  toggleList(editor, { listStyleType, ...(start ? { listRestartPolite: start } : {}) });
};

const bulletRule = (marker: string) =>
  createBlockStartInputRule({
    enabled: notInCode,
    match: marker,
    trigger: ' ',
    apply: ({ editor }, match) => {
      editor.tf.delete({ at: match.range });
      startList(editor, KEYS.ul);
      return true;
    },
  });

const orderedRule = (pattern: RegExp) =>
  createBlockStartInputRule({
    enabled: notInCode,
    match: pattern,
    trigger: ' ',
    apply: ({ editor }, match) => {
      editor.tf.delete({ at: match.range });
      startList(editor, KEYS.ol, Number(/\d+/.exec(match.text)?.[0] ?? 1) || 1);
      return true;
    },
  });

export const ListKit = [
  ...IndentKit,
  ListPlugin.configure({
    parsers: { html: { deserializer: { parse: ({ element }) => htmlListProperties(element) } } },
    inputRules: [
      bulletRule('-'),
      bulletRule('*'),
      bulletRule('+'),
      orderedRule(/^\d+\.$/),
      orderedRule(/^\d+\)$/),
      TaskListRules.markdown({ checked: false }),
      TaskListRules.markdown({ checked: true }),
      createBlockStartInputRule({
        enabled: ({ editor }) => !editor.api.some({ match: { type: [editor.getType(KEYS.codeBlock)] } }),
        trigger: ' ',
        match: '[ ]',
        apply: ({ editor }, match) => {
          editor.tf.delete({ at: match.range });
          toggleList(editor, { listStyleType: KEYS.listTodo });
          editor.tf.setNodes({
            checked: false,
            listStyleType: KEYS.listTodo,
          });
          return true;
        },
      }),
    ],
    inject: {
      nodeProps: {
        nodeKey: KEYS.listType,
        query: ({ nodeProps }) => {
          const element = nodeProps.element;

          // To-do items are drawn as a list of their own with a box, as print draws them (block-list.tsx).
          return !!element?.listStyleType && !isOrderedList(element) && element.listStyleType !== 'todo';
        },
        transformProps: ({ props }) => ({
          ...props,
          role: 'listitem',
          style: {
            ...props.style,
            display: 'list-item',
          },
        }),
      },
      targetPlugins: [
        ...KEYS.heading,
        KEYS.p,
        KEYS.blockquote,
        KEYS.codeBlock,
        KEYS.toggle,
        KEYS.img,
      ],
    },
    render: {
      belowNodes: BlockList,
    },
  }),
];
