import type { PlateElementProps } from 'platejs/react';

import { PlateElement, useEditorSelector } from 'platejs/react';
import { useStore } from 'zustand';
import { useShallow } from 'zustand/react/shallow';
import { type TocEntry, tocDepth, tocEntries, tocMaxLevel, tocStyle, tocTitle, tocVisible } from '@underleaf/document-export/print/toc';

import { useDocumentStore } from '@/editor/document/store';
import { numberingFor } from '@/editor/features/references/numbering';
import { scrollToOutlineTarget } from '@/features/document-outline/outline';
import { blockPageLabel, blockPagesStore } from '@/features/page-view/block-pages-store';

function sameEntries(a: readonly TocEntry[], b: readonly TocEntry[]): boolean {
  return a.length === b.length && a.every((entry, index) => {
    const other = b[index]!;
    return entry.id === other.id && entry.blockId === other.blockId && entry.level === other.level && entry.number === other.number && entry.title === other.title;
  });
}

/**
 * The table of contents as the PDF prints it (print/toc.ts and the print
 * stylesheet's `.ul-toc` rules): title, numbers, dot leaders and the page
 * each entry starts on in the page view. Clicking an entry scrolls to it.
 */
export function TocElement(props: PlateElementProps) {
  const publishing = useDocumentStore((state) => state.publishing);
  const maxLevel = tocMaxLevel(props.element as Record<string, unknown>);
  const entries = useEditorSelector(
    (editor) => tocVisible(tocEntries(editor.children, numberingFor(editor.children, publishing)), maxLevel),
    [publishing, maxLevel],
    { equalityFn: sameEntries },
  );
  const labels = useStore(
    blockPagesStore(props.editor),
    useShallow((state) => entries.map((entry) => blockPageLabel(state, entry.blockId) ?? '')),
  );
  const title = tocTitle(props.element as Record<string, unknown>);
  const style = tocStyle(props.element as Record<string, unknown>);

  return (
    <PlateElement {...props} as="nav" className={`ul-toc ul-toc-style-${style}`}>
      <div contentEditable={false} className="select-none">
        {title ? <h2 className="ul-toc-title">{title}</h2> : null}
        {entries.length > 0 ? (
          <ol className="ul-toc-list">
            {entries.map((entry, index) => (
              <li key={entry.id} className={`ul-toc-entry ul-toc-level-${tocDepth(entry, entries)}`}>
                <a
                  href={`#block-${entry.id}`}
                  className="rounded-sm hover:bg-fill-hover"
                  onClick={(event) => {
                    event.preventDefault();
                    scrollToOutlineTarget(entry.id);
                  }}
                >
                  {entry.number !== undefined ? <span className="ul-toc-number">{entry.number}</span> : null}
                  <span className="ul-toc-text">{entry.title}</span>
                  <span className="ul-toc-leader" aria-hidden="true" />
                  <span className="ul-page">{labels[index]}</span>
                </a>
              </li>
            ))}
          </ol>
        ) : (
          <p data-underleaf-ui data-underleaf-hint className="text-ink-faint">
            Add a heading and it appears here.
          </p>
        )}
      </div>
      {props.children}
    </PlateElement>
  );
}
