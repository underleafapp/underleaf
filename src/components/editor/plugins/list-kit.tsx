import { htmlListProperties } from '@/editor/html-node-properties';
'use client';

import {
  BulletedListRules,
  isOrderedList,
  OrderedListRules,
  TaskListRules,
  toggleList,
} from '@platejs/list';
import { ListPlugin } from '@platejs/list/react';
import { createBlockStartInputRule, KEYS } from 'platejs';

import { IndentKit } from '@/components/editor/plugins/indent-kit';
import { BlockList } from '@/components/ui/block-list';

export const ListKit = [
  ...IndentKit,
  ListPlugin.configure({
    parsers: { html: { deserializer: { parse: ({ element }) => htmlListProperties(element) } } },
    inputRules: [
      BulletedListRules.markdown({ variant: '-' }),
      BulletedListRules.markdown({ variant: '*' }),
      createBlockStartInputRule({
        enabled: ({ editor }) => !editor.api.some({ match: { type: [editor.getType(KEYS.codeBlock)] } }),
        match: '+',
        trigger: ' ',
        apply: ({ editor }, match) => {
          editor.tf.delete({ at: match.range });
          toggleList(editor, { listStyleType: KEYS.ul });
          return true;
        },
      }),
      OrderedListRules.markdown({ variant: '.' }),
      OrderedListRules.markdown({ variant: ')' }),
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

          return !!element?.listStyleType && !isOrderedList(element);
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
