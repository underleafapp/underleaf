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
import { createCustomDocumentNode } from '@/editor/document/custom-node-definitions';
import { insertDocumentNodes } from '@/editor/document/editor-command-adapter';

const ACTION_THREE_COLUMNS = 'action_three_columns';
const ACTION_FOOTNOTE = 'action_footnote';

export function insertionAfterCurrentTopLevelBlock(editor: Pick<PlateEditor, "api">): { afterId?: string } {
  const block = editor.api.block()
  const id = block?.[0].id
  // Document commands operate on top-level persistence nodes. A nested block
  // (for example a table-cell paragraph) is not a valid command anchor.
  return block?.[1].length === 1 && typeof id === 'string' && id.length > 0 ? { afterId: id } : {}
}

const insertCustomNode = (editor: PlateEditor, type: 'mermaid' | 'drawing' | 'barchart') => {
  const node = createCustomDocumentNode(type);
  insertDocumentNodes(editor, [node], { select: true, ...insertionAfterCurrentTopLevelBlock(editor) });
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
    const node = { type: 'pagebreak', children: [{ text: '' }] };
    insertDocumentNodes(editor, [node], { select: true, ...insertionAfterCurrentTopLevelBlock(editor) });
  },
  mermaid: (editor) => {
    insertCustomNode(editor, 'mermaid');
  },
  drawing: (editor) => {
    insertCustomNode(editor, 'drawing');
  },
  barchart: (editor) => {
    insertCustomNode(editor, 'barchart');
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
  const [, path] = entry;
  editor.tf.setNodes({
    indent: 1,
    listStyleType: type,
    ...(type === KEYS.listTodo ? { checked: false } : {}),
  }, { at: path });

  if (type !== KEYS.listTodo) {
    editor.tf.unsetNodes('checked', { at: path });
  }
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
    const selectionApi = editor.getApi(BlockSelectionPlugin)?.blockSelection;
    const selectedEntries = at ? [] : (selectionApi?.getNodes({ sort: true }) ?? []);

    if (type === KEYS.blockquote) {
      if (selectedEntries.length > 1) {
        if (selectedEntries.some(([node]) => node.type === type)) return;

        editor.tf.select(editor.api.nodesRange(selectedEntries));
        editor.tf.toggleBlock(type, { wrap: true });
        selectionApi?.set(selectedEntries
          .map(([node]) => node.id)
          .filter((id): id is string => typeof id === 'string'));
        return;
      }

      const selectedPath = selectedEntries[0]?.[1];
      const target = at ?? selectedPath ?? editor.selection;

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
      if (type !== KEYS.listTodo && node.checked !== undefined) {
        editor.tf.unsetNodes('checked', { at: path });
      }
      if (type in setBlockMap) {
        return setBlockMap[type](editor, type, entry);
      }
      if (node.type !== type) {
        editor.tf.setNodes({ type }, { at: path });
      }
    };

    if (type === ACTION_THREE_COLUMNS && selectedEntries.length > 0) {
      editor.tf.select(editor.api.nodesRange(selectedEntries));
      setBlockMap[type](editor, type, selectedEntries[0]);
      selectionApi?.set(selectedEntries
        .map(([node]) => node.id)
        .filter((id): id is string => typeof id === 'string'));
      return;
    }

    if (at) {
      const entry = editor.api.node<TElement>(at);

      if (entry) {
        setEntry(entry);

        return;
      }
    }

    const entries = selectedEntries.length > 0
      ? selectedEntries
      : editor.api.blocks({ mode: 'lowest' });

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

function getMovableSelectedEntries(editor: PlateEditor): NodeEntry<TElement>[] {
  const selectionApi = editor.getApi(BlockSelectionPlugin)?.blockSelection;
  const selectedEntries = selectionApi?.getNodes({ sort: true }) ?? [];

  if (selectedEntries.length > 0) {
    return selectedEntries.every(([, path]) => path.length === 1)
      ? selectedEntries
      : [];
  }

  if (!editor.selection) return [];

  const topIndex = editor.selection.anchor.path[0];
  const topNode = editor.children[topIndex];
  if (!topNode) return [];

  return [[topNode as TElement, [topIndex]]];
}

export function canMoveSelectedBlocks(
  editor: PlateEditor,
  direction: 'up' | 'down',
): boolean {
  const entries = getMovableSelectedEntries(editor);
  if (entries.length === 0) return false;

  const indices = entries.map(([, path]) => path[0]);
  return direction === 'up'
    ? indices[0] > 0
    : indices.at(-1)! < editor.children.length - 1;
}

/** Move the selected top-level blocks as a group, preserving their IDs. */
export const moveSelectedBlocks = (
  editor: PlateEditor,
  direction: 'up' | 'down',
) => {
  const selectionApi = editor.getApi(BlockSelectionPlugin)?.blockSelection;
  const entries = getMovableSelectedEntries(editor);

  if (entries.length === 0) return;

  const indices = entries.map(([, path]) => path[0]);
  if (!canMoveSelectedBlocks(editor, direction)) return;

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
        editor.tf.moveNodes({ at: [idx], to: [idx - 1] });
      }
    } else {
      for (const idx of [...indices].reverse()) {
        editor.tf.moveNodes({ at: [idx], to: [idx + 1] });
      }
    }
  });

  if (selectionApi && selectedIds.length > 0) {
    selectionApi.set(selectedIds);
  }
};
