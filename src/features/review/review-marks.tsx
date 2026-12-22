'use client';

import { useEffect, useMemo, useState } from 'react';
import { useEditorRef, useEditorSelector } from 'platejs/react';

import { jumpToBlock } from '@/features/block-jump/block-jump';
import { onOutsideChange } from '@/features/desktop-editor/apply-outside';
import { editorBridge, setDocumentBridge } from '@/features/local-agent/document-bridge';
import { useLocalAgentStore } from '@/features/local-agent/local-agent-store';
import { diffBlocks, type BlockNode } from '@/features/local-agent/turn-changes';
import { changeStyles, showChanges } from './change-marks-kit';
import { reviewItems } from './review-items';
import { setReviewItems, useReviewStore } from './review-store';

/**
 * Marks on the page what agents changed and nobody has decided on yet: words taken out struck through, words put in
 * on green. Render once inside the document's `<Plate>`.
 */
export function ReviewMarks() {
  const editor = useEditorRef();
  const turns = useLocalAgentStore((state) => state.turns);
  const { groups, originals, items, at } = useReviewStore();
  const pending = groups.length > 0 || turns.some((turn) => turn.review === 'pending');
  // Follow the text only while there is something to compare it with.
  const blocks = useEditorSelector((current) => pending ? current.children as BlockNode[] : undefined, [pending]);

  useEffect(() => {
    setDocumentBridge(editorBridge(editor));
    return () => setDocumentBridge(undefined);
  }, [editor]);

  useEffect(() => {
    setReviewItems(blocks ? reviewItems(blocks, turns, groups, originals) : []);
  }, [blocks, turns, groups, originals]);

  // The list is rebuilt as the person types; the comparison only changes when what waits for a decision does.
  const known = items.filter((item) => item.kind === 'block' && item.before !== undefined);
  const key = known.map((item) => item.id).join(' ');
  const [compared, setCompared] = useState(known);
  if (compared !== known && (key !== compared.map((item) => item.id).join(' ') || known.some((item, index) => item.before !== compared[index]!.before))) setCompared(known);
  const before = useMemo(() => new Map(compared.map((item) => [item.id, item.before!])), [compared]);
  useEffect(() => {
    showChanges(editor, before);
  }, [editor, before]);
  useEffect(() => () => {
    showChanges(editor, undefined);
    useReviewStore.setState({ groups: [], originals: {}, items: [], at: 0, hidden: false, submit: undefined });
  }, [editor]);

  useEffect(() => onOutsideChange((change) => {
    if (!useReviewStore.getState().follow) return;
    const first = diffBlocks(change.before as readonly BlockNode[], change.after as readonly BlockNode[]).find((item) => item.kind !== 'removed');
    if (first) requestAnimationFrame(() => jumpToBlock(first.id));
  }), []);

  if (!blocks || before.size === 0) return null;
  const present = new Set(blocks.map((node) => node.id));
  const removed = compared.flatMap((item) => item.before && !present.has(item.id) ? [{ node: item.before, ...(item.prev ? { prev: item.prev } : {}) }] : []);
  return <style>{changeStyles('live', blocks, before, removed, items[at]?.id)}</style>;
}
