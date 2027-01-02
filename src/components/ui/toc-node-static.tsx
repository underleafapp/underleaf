import type { SlateElementProps } from 'platejs/static';

import { tocDepth, tocEntries, tocMaxLevel, tocStyle, tocTitle, tocVisible } from '@underleaf/document-export/print/toc';
import { SlateElement } from 'platejs/static';
import { numberingFor } from '@/editor/features/references/numbering';
import { useViewPublishing } from '@/features/page-view/view-publishing';

export function TocElementStatic(props: SlateElementProps) {
  const { editor, element } = props;
  const publishing = useViewPublishing();
  const record = element as Record<string, unknown>;
  const style = tocStyle(record);
  const title = tocTitle(record);
  const hasExplicitDepth = typeof record.depth === 'number' || style === 'compact';
  const maxLevel = hasExplicitDepth ? tocMaxLevel(record) : 6;
  const numbering = editor ? numberingFor(editor.children, publishing) : undefined;
  const allEntries = editor ? tocEntries(editor.children, numbering) : [];
  const entries = tocVisible(allEntries, maxLevel);

  return (
    <SlateElement {...props} as="nav" className={`ul-toc ul-toc-style-${style} mb-1 p-0`}>
      <div>
        {title && entries.length > 0 ? <h2 className="ul-toc-title">{title}</h2> : null}
        {entries.length > 0 ? (
          <ol className="ul-toc-list">
            {entries.map((entry) => (
              <li key={entry.id} className={`ul-toc-entry ul-toc-level-${tocDepth(entry, entries)}`}>
                <a
                  href={`#block-${entry.id}`}
                  style={{ display: 'flex', paddingLeft: (entry.level - 1) * 24, margin: '6px 0' }}
                >
                  {entry.number !== undefined ? <span className="ul-toc-number">{entry.number}</span> : null}
                  <span className="ul-toc-text">{entry.title}</span>
                  <span className="ul-toc-leader" aria-hidden="true" />
                  <span className="ul-page" />
                </a>
              </li>
            ))}
          </ol>
        ) : (
          <div className="text-muted-foreground text-sm">
            Create a heading to display the table of contents.
          </div>
        )}
      </div>
      {props.children}
    </SlateElement>
  );
}
