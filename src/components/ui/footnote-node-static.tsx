import type { TFootnoteElement } from '@platejs/footnote';
import type { SlateElementProps } from 'platejs/static';

import { KEYS } from 'platejs';
import { SlateElement } from 'platejs/static';
import { footnoteCalls } from '@underleaf/document-export/print/page-features/footnotes';

export function FootnoteReferenceElementStatic(
  props: SlateElementProps<TFootnoteElement>
) {
  const { element, editor } = props;
  const identifier = element.identifier ?? '';
  const callNumber = editor ? footnoteCalls(editor.children).numbers.get(identifier) : undefined;
  const label = callNumber ?? identifier;

  return (
    <SlateElement
      {...props}
      as="sup"
      className="ul-footnote-ref mx-0.5 align-super font-medium text-primary text-xs"
    >
      {props.children}<a id={`footnote-ref-${element.id}`} href={`#footnote-${encodeURIComponent(identifier)}`}>[{label}]</a>
    </SlateElement>
  );
}

export function FootnoteDefinitionElementStatic(
  props: SlateElementProps<TFootnoteElement>
) {
  const { element, editor } = props;
  const identifier = element.identifier ?? '';
  const callNumber = editor ? footnoteCalls(editor.children).numbers.get(identifier) : undefined;
  const label = callNumber ?? identifier;
  const references = editor ? Array.from(editor.api.nodes({ at: [], match: (node) => node.type === KEYS.footnoteReference && node.identifier === element.identifier })) : [];
  const first = references[0]?.[0];
  return (
    <SlateElement {...props} as="div" attributes={{ ...props.attributes, id: `footnote-${encodeURIComponent(identifier)}` }} className="ul-footnote-def mt-2 flex items-start gap-2" style={{ display: 'flex', gap: 8, marginTop: 8 }}>
      <div className="ul-footnote-label mt-0.5 min-w-4 text-muted-foreground text-sm tabular-nums">
        {first ? <a href={`#footnote-ref-${first.id}`} aria-label={`Back to reference ${label}`}>{label}</a> : label}
      </div>
      <div className="min-w-0 flex-1">{props.children}</div>
    </SlateElement>
  );
}
