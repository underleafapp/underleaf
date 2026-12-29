
import type { SlateElementProps } from 'platejs/static';

import type { Heading } from '@platejs/toc';
import { tocEntries } from '@underleaf/document-export/print/toc';
import type { SlateEditor } from 'platejs';
import { SlateElement } from 'platejs/static';

export function TocElementStatic(props: SlateElementProps) {
  const { editor } = props;
  const headingList = getHeadingList(editor);

  return (
    <SlateElement {...props} className="mb-1 p-0">
      <div>
        {headingList.length > 0 ? (
          headingList.map((item: Heading) => (
            <a key={item.id} href={`#block-${item.id}`} style={{ display: 'block', paddingLeft: (item.depth - 1) * 24, margin: '6px 0' }}>
              {item.title}
            </a>
          ))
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

/** The same headings as the PDF's table of contents (none from inside tables). */
const getHeadingList = (editor?: SlateEditor): Heading[] =>
  editor ? tocEntries(editor.children, undefined).map((entry) => ({ id: entry.id, depth: entry.level, path: [], title: entry.title, type: `h${entry.level}` })) : [];
