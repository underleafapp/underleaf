'use client';

import type { PlateEditor } from 'platejs/react';

import { insertCallout } from '@platejs/callout';
import { insertCodeBlock, toggleCodeBlock } from '@platejs/code-block';
import { insertDate } from '@platejs/date';
import { isOrderedList } from '@platejs/list';
import { getFootnoteDefinition, getNextFootnoteIdentifier, insertFootnote } from '@platejs/footnote';
import { insertColumnGroup, toggleColumnGroup } from '@platejs/layout';
import { triggerFloatingLink } from '@platejs/link/react';
import { insertEquation, insertInlineEquation } from '@platejs/math';
import { insertFilePlaceholder, insertImagePlaceholder } from '@platejs/media';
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
import { createCustomDocumentNode, type CustomDocumentNodeType } from '@underleaf/document-export/custom-node-definitions';
import { insertDocumentNodes } from '@/editor/document/editor-command-adapter';
import { openReferencePicker } from '@/components/editor/reference-transforms';
import { insertPageBreakAtCaret } from '@/components/editor/page-break-transforms';
import { holdCaretUntilPainted } from '@/components/editor/hold-caret';
import { THEOREM_KINDS } from '@underleaf/document-core/theorem';
import { ENTRY_KIND_DEFINITIONS, ENTRY_KINDS, createEntryNode } from '@underleaf/document-core/entry';
import { useDocumentStore } from '@/editor/document/store';
import { equalTableColumnSizes } from '@/features/table/table-layout';

/** Side by side: the value is kept as is so saved slash-menu history and tests still match. */
const ACTION_SIDE_BY_SIDE = 'action_three_columns';
const ACTION_FOOTNOTE = 'action_footnote';

/**
 * Inserts a footnote and puts the caret in its text at once; keys typed before the definition is drawn go there
 * too (Plate's own focusing landed late: the first key went into the body, the rest into the footnote). */
function insertFootnoteAndWrite(editor: PlateEditor): void {
  const identifier = getNextFootnoteIdentifier(editor);
  insertFootnote(editor, { select: true, identifier, focusDefinition: false });
  const definition = getFootnoteDefinition(editor, { identifier });
  if (!definition) return;
  const point = editor.api.start(definition[1]);
  if (!point) return;
  editor.tf.select(point);
  editor.tf.focus();
  holdCaretUntilPainted(editor);
}

function actionFor<Action>(actions: Record<string, Action>, type: string): Action | undefined {
  return Object.hasOwn(actions, type) ? actions[type] : undefined;
}

function entryIds(entries: readonly NodeEntry<TElement>[]): string[] {
  return entries.flatMap(([node]) => typeof node.id === 'string' ? [node.id] : []);
}

export function insertionAfterCurrentTopLevelBlock(editor: Pick<PlateEditor, "api"> & Partial<Pick<PlateEditor, "children">>): { afterId?: string } {
  const block = editor.api.block()
  const id = block && block[1].length > 1 ? editor.children?.[block[1][0]]?.id : block?.[0].id
  // Document commands need the enclosing top-level node, even from a table cell.
  return typeof id === 'string' && id.length > 0 ? { afterId: id } : {}
}

/**
 * Leaves the caret in a paragraph after the block just inserted. A void block
 * (a chart, diagram, table of contents or bibliography) has no caret on the
 * page, so the next keystroke would act on wherever the DOM selection fell:
 * dropped, or typed into the block above. The insert selects the new block
 * (its ID can be renumbered on the way in).
 */
const placeCaretAfterInserted = (editor: PlateEditor, type: string) => {
  const index = editor.selection?.anchor.path[0];
  if (index === undefined || editor.children[index]?.type !== type) return;
  const next = editor.children[index + 1];
  if (!next || next.type !== KEYS.p || !editor.api.isEmpty(next)) {
    editor.tf.insertNodes({ ...editor.api.create.block({ type: KEYS.p }), id: crypto.randomUUID() }, { at: [index + 1] });
  }
  editor.tf.select(editor.api.start([index + 1])!);
};

const insertCustomNode = (editor: PlateEditor, type: CustomDocumentNodeType) => {
  const node = createCustomDocumentNode(type);
  if (!insertDocumentNodes(editor, [node], { select: true, ...insertionAfterCurrentTopLevelBlock(editor) })) return;
  placeCaretAfterInserted(editor, type);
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

const STARTER_TABLE = { colCount: 3, rowCount: 3 };

/**
 * A new table is three by three with a header row, and its columns share
 * the text width equally, so it looks like a table before anything is typed.
 */
const insertStarterTable = (editor: PlateEditor) => {
  editor.getTransforms(TablePlugin).insert.table({ ...STARTER_TABLE, header: true }, { select: true });
  const table = editor.api.above({ match: { type: editor.getType(KEYS.table) } });
  if (!table) return;
  const dom = editor.api.toDOMNode(editor);
  // clientWidth includes the page margins, which are the editor's padding.
  const padding = dom ? parseFloat(getComputedStyle(dom).paddingLeft) + parseFloat(getComputedStyle(dom).paddingRight) : 0;
  const textWidth = Math.max(0, (dom?.clientWidth ?? 0) - (Number.isFinite(padding) ? padding : 0));
  editor.tf.setNodes(
    { colSizes: equalTableColumnSizes(STARTER_TABLE.colCount, textWidth) },
    { at: table[1] }
  );
};

const insertBlockMap: Record<
  string,
  (editor: PlateEditor, type: string) => void
> = {
  [KEYS.listTodo]: insertList,
  [KEYS.ol]: insertList,
  [KEYS.ul]: insertList,
  [ACTION_SIDE_BY_SIDE]: (editor) =>
    insertColumnGroup(editor, { columns: 2, select: true }),
  [KEYS.callout]: (editor) => insertCallout(editor, { select: true }),
  [KEYS.codeBlock]: (editor) => insertCodeBlock(editor, { select: true }),
  [KEYS.equation]: (editor) => insertEquation(editor, { select: true }),
  [KEYS.file]: (editor) => insertFilePlaceholder(editor, { select: true }),
  [KEYS.img]: (editor) => {
    insertImagePlaceholder(editor, { select: true });
    placeCaretAfterInserted(editor, editor.getType(KEYS.placeholder));
  },
  [KEYS.hr]: (editor) => {
    editor.tf.insertNodes({ ...editor.api.create.block({ type: KEYS.hr }), id: crypto.randomUUID() }, { select: true });
    placeCaretAfterInserted(editor, KEYS.hr);
  },
  [KEYS.table]: insertStarterTable,
  [KEYS.toc]: (editor) => {
    insertToc(editor, { select: true });
    placeCaretAfterInserted(editor, editor.getType(KEYS.toc));
  },
  ...Object.fromEntries(THEOREM_KINDS.map((kind) => [`theorem:${kind}`, (editor: PlateEditor) => {
    const node = { type: 'theorem', kind, children: [{ type: 'p', children: [{ text: '' }] }] };
    insertDocumentNodes(editor, [node], { select: true, ...insertionAfterCurrentTopLevelBlock(editor) });
  }])),
  ...Object.fromEntries(ENTRY_KINDS.map((kind) => [`entry:${kind}`, (editor: PlateEditor) => {
    const node = createEntryNode(kind);
    if (!ENTRY_KIND_DEFINITIONS[kind].page) {
      if (insertDocumentNodes(editor, [node], { select: true, ...insertionAfterCurrentTopLevelBlock(editor) })) placeCaretAfterInserted(editor, 'entry');
      return;
    }
    if (kind === 'cover') {
      // The cover opens the document, ahead of whatever is there; it is an ordinary block, so it can be dragged anywhere.
      // The caret stays where the person was writing (a block's index moves down by one).
      const first = editor.children[0];
      const beforeId = first && typeof first.id === 'string' ? first.id : undefined;
      const here = editor.selection?.anchor.path[0];
      if (beforeId) insertDocumentNodes(editor, [node], { select: true, beforeId });
      else insertDocumentNodes(editor, [node], { select: true, ...insertionAfterCurrentTopLevelBlock(editor) });
      if (beforeId && here !== undefined) editor.tf.select(editor.api.start([here + 1])!);
      else placeCaretAfterInserted(editor, 'entry');
      return;
    }
    // A whole-page block starts its own page: in an empty document it takes the place of the
    // empty paragraph, otherwise a page break goes before it.
    const only = editor.children.length === 1 ? editor.children[0] : undefined;
    if (only && editor.api.isEmpty(only) && typeof only.id === 'string') {
      if (!insertDocumentNodes(editor, [node], { select: true, afterId: only.id })) return;
      editor.tf.removeNodes({ at: [0] });
      // A resume that is the whole document is set like the LaTeX original: narrow margins, no page number.
      if (kind === 'resume') useDocumentStore.getState().setPublishing((prev) => ({ ...prev, margin: 'compact', pageNumbers: false }));
      return;
    }
    if (insertDocumentNodes(editor, [{ type: 'pagebreak', children: [{ text: '' }] }, node], { select: true, ...insertionAfterCurrentTopLevelBlock(editor) })) {
      placeCaretAfterInserted(editor, 'entry');
    }
  }])),
  bibliography: (editor) => {
    const node = { type: 'bibliography', style: 'ieee', entries: [], children: [{ text: '' }] };
    if (insertDocumentNodes(editor, [node], { select: true, ...insertionAfterCurrentTopLevelBlock(editor) })) {
      placeCaretAfterInserted(editor, 'bibliography');
    }
  },
  pagebreak: (editor) => {
    if (insertPageBreakAtCaret(editor)) return;
    // Not in body text (a table cell, say): the new page starts after the enclosing block.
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
  plot: (editor) => {
    insertCustomNode(editor, 'plot');
  },
  terminal: (editor) => {
    insertCustomNode(editor, 'terminal');
  },
};

const insertInlineMap: Record<
  string,
  (editor: PlateEditor, type: string) => void
> = {
  [KEYS.date]: (editor) => insertDate(editor, { select: true }),
  [ACTION_FOOTNOTE]: (editor) => insertFootnoteAndWrite(editor),
  action_reference: (editor) => openReferencePicker(editor, 'ref'),
  action_cite: (editor) => openReferencePicker(editor, 'cite'),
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
    const insert = actionFor(insertBlockMap, type);
    const sourceRef = isCurrentBlockEmpty && !isSameBlockType ? editor.api.pathRef(path) : null;
    if (insert) {
      insert(editor, type);
    } else {
      editor.tf.insertNodes(editor.api.create.block({ type }), {
        at: PathApi.next(path),
        select: true,
      });
    }

    // The empty block the command was typed in is replaced, wherever the
    // caret ended up (inside a table cell, say, it has no previous block).
    const sourcePath = sourceRef?.unref();
    const source = sourcePath ? editor.api.node(sourcePath) : undefined;
    const caretStayed = !!sourcePath && !!editor.selection && PathApi.isAncestor(sourcePath, editor.selection.anchor.path);
    if (source && !caretStayed && editor.api.isEmpty(source[0] as TElement)) {
      editor.tf.removeNodes({ at: source[1] });
    }
  });
};

export const insertInlineElement = (editor: PlateEditor, type: string) => {
  actionFor(insertInlineMap, type)?.(editor, type);
};

const setList = (
  editor: PlateEditor,
  type: string,
  entry: NodeEntry<TElement>
) => {
  const [node, path] = entry;
  editor.tf.setNodes({
    indent: typeof node.indent === "number" && node.indent > 0 ? node.indent : 1,
    listStyleType: type,
    ...(type === KEYS.listTodo ? { checked: node.checked === true } : {}),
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
  [ACTION_SIDE_BY_SIDE]: (editor, _type, [, path]) => {
    editor.tf.select(editor.api.range(path)!);
    toggleColumnGroup(editor, { columns: 2 });
  },
  [KEYS.codeBlock]: (editor, _type, [, path]) => {
    editor.tf.select(editor.api.range(path)!);
    toggleCodeBlock(editor);
  },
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
        selectionApi?.set(entryIds(selectedEntries));
        return;
      }

      const selectedPath = selectedEntries[0]?.[1];
      const target = at ?? selectedPath ?? editor.selection;

      if (!target || editor.api.some({ at: target, match: { type } })) {
        return;
      }

      editor.tf.toggleBlock(type, {
        ...((at ?? selectedPath) ? { at: at ?? selectedPath } : {}),
        wrap: true,
      });

      return;
    }

    const setEntry = (entry: NodeEntry<TElement>) => {
      const [node, path] = entry;

      const isListTarget = [KEYS.ol, KEYS.ul, KEYS.listTodo].some(key => key === type);
      if (node[KEYS.listType] && !isListTarget) {
        editor.tf.unsetNodes([KEYS.listType, 'indent'], { at: path });
      }
      if (!isListTarget || type !== KEYS.ol) {
        editor.tf.unsetNodes(['listStart', 'listRestart', 'listRestartPolite'], { at: path });
      }
      if (type !== KEYS.listTodo && node.checked !== undefined) {
        editor.tf.unsetNodes('checked', { at: path });
      }
      const setBlock = actionFor(setBlockMap, type);
      if (setBlock) {
        return setBlock(editor, type, entry);
      }
      if (node.type !== type) {
        editor.tf.setNodes({ type }, { at: path });
      }
    };

    if (type === ACTION_SIDE_BY_SIDE && selectedEntries.length > 0) {
      editor.tf.select(editor.api.nodesRange(selectedEntries));
      toggleColumnGroup(editor, { columns: 2 });
      selectionApi?.set(entryIds(selectedEntries));
      return;
    }

    if (at) {
      const entry = editor.api.node<TElement>(at);

      if (entry) setEntry(entry);
      return;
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
  const listType = block[KEYS.listType];
  if (!listType) return block.type;
  if (listType === KEYS.listTodo) return listType;
  if (isOrderedList(block)) return KEYS.ol;
  return KEYS.ul;
};

function getMovableSelectedEntries(editor: PlateEditor): NodeEntry<TElement>[] {
  const selectionApi = editor.getApi(BlockSelectionPlugin)?.blockSelection;
  const selectedEntries = selectionApi?.getNodes({ sort: true }) ?? [];

  if (selectedEntries.length > 0) {
    // Block selection entries can retain paths from before a drag. Resolve
    // stable identities against the current tree before enabling or moving.
    const current = selectedEntries.flatMap(([node, oldPath]) => {
      const path = typeof node.id === 'string'
        ? editor.children.findIndex((child) => child.id === node.id)
        : oldPath.length === 1 ? oldPath[0] : -1;
      return path >= 0 && oldPath.length === 1
        ? [[editor.children[path] as TElement, [path]] as NodeEntry<TElement>] : [];
    });
    return current.length === selectedEntries.length
      ? current.sort((a, b) => a[1][0] - b[1][0]) : [];
  }

  if (!editor.selection) return [];

  const edges = editor.api.edges(editor.selection);
  if (!edges) return [];
  const [start, end] = edges;
  const first = start.path[0];
  // An endpoint at the start of the next block does not select that block.
  const last = end.path[0] > first && editor.api.isStart(end, [end.path[0]]) ? end.path[0] - 1 : end.path[0];
  return editor.children.slice(first, last + 1).map((node, index) => [node as TElement, [first + index]]);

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

  const selectedIds = entryIds(entries);
  // Moved from a caret, the caret goes along and typing goes on in the text: turning it into a block selection
  // put focus in Plate's hidden input, where the next letter replaced the whole moved paragraph.
  const blocksSelected = Boolean(editor.getOption(BlockSelectionPlugin, 'isSelectingSome'));
  const delta = direction === 'up' ? -1 : 1;
  const moveOrder = direction === 'up' ? indices : [...indices].reverse();

  editor.tf.withoutNormalizing(() => {
    for (const index of moveOrder) {
      editor.tf.moveNodes({ at: [index], to: [index + delta] });
    }
  });

  if (blocksSelected && selectionApi && selectedIds.length > 0) {
    selectionApi.set(selectedIds);
  }
};
