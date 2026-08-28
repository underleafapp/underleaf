'use client';

import type { PlateEditor } from 'platejs/react';

import { insertCallout } from '@platejs/callout';
import { insertCodeBlock, toggleCodeBlock } from '@platejs/code-block';
import { insertDate } from '@platejs/date';
import { insertFootnote } from '@platejs/footnote';
import { insertColumnGroup, toggleColumnGroup } from '@platejs/layout';
import { triggerFloatingLink } from '@platejs/link/react';
import { insertEquation, insertInlineEquation } from '@platejs/math';
import {
  insertAudioPlaceholder,
  insertFilePlaceholder,
  insertMedia,
  insertVideoPlaceholder,
} from '@platejs/media';
import { TablePlugin } from '@platejs/table/react';
import { BlockSelectionPlugin } from '@platejs/selection/react';
import { insertToc } from '@platejs/toc';
import {
  type NodeEntry,
  type Path,
  type TElement,
  KEYS,
  PathApi,
} from 'platejs';

const ACTION_THREE_COLUMNS = 'action_three_columns';
const ACTION_FOOTNOTE = 'action_footnote';

const cloneSlateNode = <T,>(node: T): T => {
  if (Array.isArray(node)) return node.map(cloneSlateNode) as T;
  if (node && typeof node === 'object') {
    const prototype = Object.getPrototypeOf(node);
    if (prototype !== Object.prototype && prototype !== null) return node;

    return Object.fromEntries(
      Object.entries(node).map(([key, value]) => [key, cloneSlateNode(value)]),
    ) as T;
  }
  return node;
};

const insertList = (editor: PlateEditor, type: string) => {
  editor.tf.insertNodes(
    editor.api.create.block({
      indent: 1,
      listStyleType: type,
    }),
    { select: true }
  );
};

const createBlockquote = (editor: PlateEditor) => ({
  children: [editor.api.create.block({ type: KEYS.p })],
  type: KEYS.blockquote,
});

const selectBlockquoteStart = (editor: PlateEditor, path: Path) => {
  const start = editor.api.start(path.concat([0]));

  if (start) {
    editor.tf.select(start);
  }
};

const insertBlockMap: Record<
  string,
  (editor: PlateEditor, type: string) => void
> = {
  [KEYS.listTodo]: insertList,
  [KEYS.ol]: insertList,
  [KEYS.ul]: insertList,
  [ACTION_THREE_COLUMNS]: (editor) =>
    insertColumnGroup(editor, { columns: 3, select: true }),
  [KEYS.audio]: (editor) => insertAudioPlaceholder(editor, { select: true }),
  [KEYS.callout]: (editor) => insertCallout(editor, { select: true }),
  [KEYS.codeBlock]: (editor) => insertCodeBlock(editor, { select: true }),
  [KEYS.equation]: (editor) => insertEquation(editor, { select: true }),
  [KEYS.file]: (editor) => insertFilePlaceholder(editor, { select: true }),
  [KEYS.img]: (editor) =>
    insertMedia(editor, {
      select: true,
      type: KEYS.img,
    }),
  [KEYS.mediaEmbed]: (editor) =>
    insertMedia(editor, {
      select: true,
      type: KEYS.mediaEmbed,
    }),
  [KEYS.table]: (editor) =>
    editor.getTransforms(TablePlugin).insert.table({}, { select: true }),
  [KEYS.toc]: (editor) => insertToc(editor, { select: true }),
  [KEYS.video]: (editor) => insertVideoPlaceholder(editor, { select: true }),
  pagebreak: (editor) => {
    editor.tf.insertNodes(
      { type: 'pagebreak', children: [{ text: '' }] },
      { select: true }
    );
  },
  mermaid: (editor) => {
    editor.tf.insertNodes(
      {
        type: 'mermaid',
        source: 'graph TD\n  A[Start] --> B{Process}\n  B -->|Yes| C[Result]\n  B -->|No| D[Retry]',
        theme: 'default',
        caption: '',
        children: [{ text: '' }],
      },
      { select: true }
    );
  },
  drawing: (editor) => {
    editor.tf.insertNodes(
      {
        type: 'drawing',
        strokes: [],
        caption: '',
        children: [{ text: '' }],
      },
      { select: true }
    );
  },
  barchart: (editor) => {
    editor.tf.insertNodes(
      {
        type: 'barchart',
        title: 'Quarterly Results',
        labels: ['Q1', 'Q2', 'Q3', 'Q4'],
        datasets: [{ label: 'Performance', data: [15, 28, 42, 60] }],
        caption: '',
        children: [{ text: '' }],
      },
      { select: true }
    );
  },
  problem: (editor) => {
    editor.tf.insertNodes(
      {
        type: 'problem',
        number: '1',
        children: [
          {
            type: 'problem_question',
            children: [{ type: 'p', children: [{ text: 'State the problem here...' }] }],
          },
          {
            type: 'problem_solution',
            children: [{ type: 'p', children: [{ text: 'Explain the step-by-step solution here...' }] }],
          },
        ],
      },
      { select: true }
    );
  },
  definition: (editor) => {
    editor.tf.insertNodes(
      {
        type: 'definition',
        title: 'Definition 1.1',
        children: [
          {
            type: 'p',
            children: [{ text: 'State the formal definition or theorem here...' }],
          },
        ],
      },
      { select: true }
    );
  },
};

const insertInlineMap: Record<
  string,
  (editor: PlateEditor, type: string) => void
> = {
  [KEYS.date]: (editor) => insertDate(editor, { select: true }),
  [ACTION_FOOTNOTE]: (editor) => insertFootnote(editor, { select: true }),
  [KEYS.inlineEquation]: (editor) =>
    insertInlineEquation(editor, '', { select: true }),
  [KEYS.link]: (editor) => triggerFloatingLink(editor, { focused: true }),
};

type InsertBlockOptions = {
  upsert?: boolean;
};

export const insertBlock = (
  editor: PlateEditor,
  type: string,
  options: InsertBlockOptions = {}
) => {
  const { upsert = false } = options;

  editor.tf.withoutNormalizing(() => {
    const block = editor.api.block();

    if (!block) return;

    const [currentNode, path] = block;
    const isCurrentBlockEmpty = editor.api.isEmpty(currentNode);
    const currentBlockType = getBlockType(currentNode);

    const isSameBlockType = type === currentBlockType;

    if (upsert && isCurrentBlockEmpty && isSameBlockType) {
      return;
    }

    if (type === KEYS.blockquote) {
      const insertPath = PathApi.next(path);

      editor.tf.insertNodes(createBlockquote(editor), { at: insertPath });

      if (!isSameBlockType && isCurrentBlockEmpty) {
        editor.tf.removeNodes({ at: path });
      }

      selectBlockquoteStart(
        editor,
        isCurrentBlockEmpty && !isSameBlockType ? path : insertPath
      );

      return;
    }
    if (type in insertBlockMap) {
      insertBlockMap[type](editor, type);
    } else {
      editor.tf.insertNodes(editor.api.create.block({ type }), {
        at: PathApi.next(path),
        select: true,
      });
    }

    if (!isSameBlockType) {
      editor.tf.removeNodes({ previousEmptyBlock: true });
    }
  });
};

export const insertInlineElement = (editor: PlateEditor, type: string) => {
  if (insertInlineMap[type]) {
    insertInlineMap[type](editor, type);
  }
};

const setList = (
  editor: PlateEditor,
  type: string,
  entry: NodeEntry<TElement>
) => {
  editor.tf.setNodes(
    editor.api.create.block({
      indent: 1,
      listStyleType: type,
    }),
    {
      at: entry[1],
    }
  );
};

const setBlockMap: Record<
  string,
  (editor: PlateEditor, type: string, entry: NodeEntry<TElement>) => void
> = {
  [KEYS.listTodo]: setList,
  [KEYS.ol]: setList,
  [KEYS.ul]: setList,
  [ACTION_THREE_COLUMNS]: (editor) => toggleColumnGroup(editor, { columns: 3 }),
  [KEYS.codeBlock]: (editor) => toggleCodeBlock(editor),
};

export const setBlockType = (
  editor: PlateEditor,
  type: string,
  { at }: { at?: Path } = {}
) => {
  editor.tf.withoutNormalizing(() => {
    if (type === KEYS.blockquote) {
      const target = at ?? editor.selection;

      if (!target || editor.api.some({ at: target, match: { type } })) {
        return;
      }

      editor.tf.toggleBlock(type, {
        ...(at ? { at } : {}),
        wrap: true,
      });

      return;
    }

    const setEntry = (entry: NodeEntry<TElement>) => {
      const [node, path] = entry;

      if (node[KEYS.listType]) {
        editor.tf.unsetNodes([KEYS.listType, 'indent'], { at: path });
      }
      if (type in setBlockMap) {
        return setBlockMap[type](editor, type, entry);
      }
      if (node.type !== type) {
        editor.tf.setNodes({ type }, { at: path });
      }
    };

    if (at) {
      const entry = editor.api.node<TElement>(at);

      if (entry) {
        setEntry(entry);

        return;
      }
    }

    const entries = editor.api.blocks({ mode: 'lowest' });

    entries.forEach((entry) => {
      setEntry(entry);
    });
  });
};

export const getBlockType = (block: TElement) => {
  if (block[KEYS.listType]) {
    if (block[KEYS.listType] === KEYS.ol) {
      return KEYS.ol;
    }
    if (block[KEYS.listType] === KEYS.listTodo) {
      return KEYS.listTodo;
    }
    return KEYS.ul;
  }

  return block.type;
};

/** Move the selected top-level blocks as a group, preserving their IDs. */
export const moveSelectedBlocks = (
  editor: PlateEditor,
  direction: 'up' | 'down',
) => {
  const selectionApi = editor.getApi(BlockSelectionPlugin)?.blockSelection;
  let entries = selectionApi
    ? selectionApi
        .getNodes({ sort: true })
        .filter(([, path]) => path.length === 1)
    : [];

  if (entries.length === 0 && editor.selection) {
    const topIndex = editor.selection.anchor.path[0];
    const topNode = editor.children[topIndex];
    if (topNode) {
      entries = [[topNode as any, [topIndex]]];
    }
  }

  if (entries.length === 0) return;

  const indices = entries.map(([, path]) => path[0]);
  if (direction === 'up') {
    if (indices[0] <= 0) return;
  } else {
    if (indices.at(-1)! >= editor.children.length - 1) return;
  }

  const selectedIds = entries
    .map(([node]) => node.id)
    .filter((id): id is string => typeof id === 'string');

  editor.tf.withoutNormalizing(() => {
    if (direction === 'up') {
      for (const idx of indices) {
        const node = cloneSlateNode(editor.children[idx]);
        editor.tf.removeNodes({ at: [idx] });
        editor.tf.insertNodes([node as any], { at: [idx - 1] });
      }
    } else {
      for (const idx of [...indices].reverse()) {
        const node = cloneSlateNode(editor.children[idx]);
        editor.tf.removeNodes({ at: [idx] });
        editor.tf.insertNodes([node as any], { at: [idx + 1] });
      }
    }
  });

  if (selectionApi && selectedIds.length > 0) {
    selectionApi.set(selectedIds);
  }
};
