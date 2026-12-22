'use client';

import { useStructureSelector } from '@/editor/document/structure';
import type { PlateElementProps } from 'platejs/react';
import { PlateElement } from 'platejs/react';
import { useDocumentStore } from '@/editor/document/store';
import { numberingFor } from '@/editor/features/references/numbering';
import { THEOREM_ITALIC_KINDS, THEOREM_KINDS, THEOREM_NAMES, theoremKindOf, type TheoremKind } from '@underleaf/document-core/theorem';
import { cn } from '@/lib/utils';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

type NodeRecord = Record<string, unknown>;

/** Theorem-like container with a live label ("Lemma 3") and kind and title controls. */
export function TheoremElement(props: PlateElementProps) {
  const { editor } = props;
  const element = props.element as NodeRecord;
  const publishing = useDocumentStore((state) => state.publishing);
  const kind = theoremKindOf(element);
  const id = typeof element.id === 'string' ? element.id : '';
  const title = typeof element.title === 'string' ? element.title : '';
  const proof = kind === 'proof';
  // Select a string so the header re-renders only when its own label changes.
  const label = useStructureSelector(
    (children) => proof ? THEOREM_NAMES.proof : numberingFor(children, publishing).byId.get(id)?.label ?? THEOREM_NAMES[kind],
    [id, kind, proof, publishing],
  );

  const setKind = (next: TheoremKind) => {
    const at = editor.api.findPath(props.element);
    if (at) editor.tf.setNodes({ kind: next } as Partial<NodeRecord>, { at });
  };
  const setTitle = (next: string) => {
    const at = editor.api.findPath(props.element);
    if (!at) return;
    if (next) editor.tf.setNodes({ title: next } as Partial<NodeRecord>, { at });
    else editor.tf.unsetNodes('title', { at });
  };

  const trimmed = title.trim();
  const header = proof ? `${trimmed || label}.` : `${label}${trimmed ? ` (${trimmed})` : ''}.`;
  // Hidden until the pointer is over the block or a control has focus; while hidden it takes no
  // clicks, so it never blocks the text it floats above.
  const quiet = 'pointer-events-none opacity-0 transition-opacity duration-150 group-hover/theorem:pointer-events-auto group-hover/theorem:opacity-100 group-focus-within/theorem:pointer-events-auto group-focus-within/theorem:opacity-100 motion-reduce:transition-none';

  return (
    <PlateElement
      {...props}
      className={cn('group/theorem my-3', props.className)}
      data-theorem-kind={kind}
    >
      {/* The run-in header print sets ("Theorem 1 (Title)." in bold, "Proof." in italics). The title
          field and kind picker sit in a small toolbar above the block's top right, off the text, so
          they take no room on the page and never cover a line. */}
      <div contentEditable={false} data-theorem-header="" className="flex select-none items-center">
        <span data-theorem-label="" style={{ fontWeight: proof ? 'normal' : 'bold', fontStyle: proof ? 'italic' : 'normal' }}>{header}</span>
        <div data-theorem-controls="" data-underleaf-ui className={cn('z-40 pb-1 print:hidden', quiet)}>
          <div className="native-toolbar flex items-center gap-0.5">
            <input
              aria-label={proof ? 'Proof title' : 'Theorem title'}
              className="h-6 w-44 rounded-md bg-transparent px-2 outline-none placeholder:text-muted-foreground focus:bg-muted"
              placeholder={proof ? 'Replace “Proof”' : 'Add a title'}
              value={title}
              onChange={(event) => setTitle(event.target.value)}
            />
            <Select value={kind} onValueChange={(next) => { if (next) setKind(next as TheoremKind); }}>
              <SelectTrigger size="sm" aria-label="Theorem kind" className="h-6 gap-1 border-0 bg-transparent px-2 text-xs shadow-none hover:bg-muted">
                <SelectValue>{THEOREM_NAMES[kind]}</SelectValue>
              </SelectTrigger>
              <SelectContent align="end">
                {THEOREM_KINDS.map((option) => <SelectItem key={option} value={option}>{THEOREM_NAMES[option]}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        </div>
      </div>
      <div className={cn(THEOREM_ITALIC_KINDS.has(kind) && 'italic')}>{props.children}</div>
      {proof ? <div contentEditable={false} data-theorem-qed="" className="select-none" style={{ textAlign: 'right', fontStyle: 'normal' }}>∎</div> : null}
    </PlateElement>
  );
}
