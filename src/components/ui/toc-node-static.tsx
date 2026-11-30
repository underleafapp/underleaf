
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
          <div className="text-gray-500 text-sm">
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

/**
 * DOCX-compatible TOC component.
 * Renders TOC items as anchor links for proper Word internal navigation.
 */
export function TocElementDocx(props: SlateElementProps) {
  const { editor } = props;
  const headingList = getHeadingList(editor);

  return (
    <SlateElement {...props}>
      <div
        style={{
          marginBottom: '12pt',
          padding: '8pt 0',
        }}
      >
        {headingList.length > 0 ? (
          headingList.map((item: Heading) => (
            <p
              key={item.id}
              style={{
                margin: '4pt 0',
                paddingLeft: `${(item.depth - 1) * 24}pt`,
              }}
            >
              <a
                href={`#${item.id}`}
                style={{
                  color: '#0066cc',
                  textDecoration: 'underline',
                }}
              >
                {item.title}
              </a>
            </p>
          ))
        ) : (
          <p style={{ color: '#666', fontSize: '10pt' }}>
            Create a heading to display the table of contents.
          </p>
        )}
      </div>
      {props.children}
    </SlateElement>
  );
}
