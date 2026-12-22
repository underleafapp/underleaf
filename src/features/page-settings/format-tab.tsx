import { useMemo, useState } from 'react';

import { FoldHeading, FoldingSections } from '@/components/ui/inspector';
import { BlockOptions, useOptionsBlock } from './block-options';
import { ListOptions, useListItem } from './block-options-text';
import { DocumentTab } from './document-tab';

const FOLDED_KEY = 'underleaf:format-folded';
/** The whole document's settings, folded under one name like a block's. */
const DOCUMENT = 'Document';

function readFolded(): string[] {
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(FOLDED_KEY) ?? '[]');
    return Array.isArray(stored) ? stored.filter((title): title is string => typeof title === 'string') : [];
  } catch {
    return [];
  }
}

/** The settings of the block at the caret (a table, a chart, a list…). Text marks stay in the selection toolbar. */
function BlockSections() {
  const block = useOptionsBlock();
  const listItem = useListItem();
  return (
    <>
      {block && <BlockOptions block={block} />}
      {listItem && <ListOptions item={listItem} />}
    </>
  );
}

/**
 * Format: what the person clicked on top, the whole document below. Each part folds, and stays as it was left for the
 * next document too.
 */
export function FormatTab() {
  const [folded, setFolded] = useState(readFolded);
  const folding = useMemo(() => ({
    folded: (title: string) => folded.includes(title),
    toggle: (title: string) => {
      const next = folded.includes(title) ? folded.filter((other) => other !== title) : [...folded, title];
      setFolded(next);
      try {
        window.localStorage.setItem(FOLDED_KEY, JSON.stringify(next));
      } catch {
        // Private windows: the choice lasts for this visit only.
      }
    },
  }), [folded]);
  const open = !folding.folded(DOCUMENT);
  return (
    <>
      <FoldingSections value={folding}><BlockSections /></FoldingSections>
      <section aria-label="Document settings" className="not-first:mt-4 not-first:border-t not-first:border-line not-first:pt-1">
        <FoldHeading title={DOCUMENT} open={open} onToggle={() => folding.toggle(DOCUMENT)} className="mx-3 my-3" />
        {open && <DocumentTab />}
      </section>
    </>
  );
}
