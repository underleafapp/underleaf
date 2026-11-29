'use client';

import type { PlateElementProps } from 'platejs/react';
import { PlateElement, useEditorSelector } from 'platejs/react';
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
  const label = useEditorSelector(
    (current) => proof ? THEOREM_NAMES.proof : numberingFor(current.children, publishing).byId.get(id)?.label ?? THEOREM_NAMES[kind],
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

  const quiet = 'opacity-0 transition-opacity duration-150 group-hover/theorem:opacity-100 group-focus-within/theorem:opacity-100 focus:opacity-100 max-md:opacity-100 motion-reduce:transition-none';

  // Reads like a typeset theorem: a bold label and the body, no box. The title
  // field and the kind picker appear on hover or focus.
  return (
    <PlateElement
      {...props}
      className={cn('group/theorem my-3', props.className)}
      data-theorem-kind={kind}
    >
      <div contentEditable={false} className="mb-0.5 flex select-none items-center gap-1.5">
        <span className="font-semibold" data-theorem-label="">{proof ? (title || label) : label}{proof ? '.' : ''}</span>
        <input
          aria-label={proof ? 'Proof title' : 'Theorem title'}
          className={cn(
            'min-w-0 flex-1 rounded-sm bg-transparent px-1 text-muted-foreground outline-none placeholder:text-muted-foreground/50 focus:bg-muted/60',
            !title && quiet,
          )}
          placeholder={proof ? 'Replace “Proof”' : 'Add a title'}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
        />
        <Select value={kind} onValueChange={(next) => { if (next) setKind(next as TheoremKind); }}>
          <SelectTrigger data-underleaf-ui size="sm" aria-label="Theorem kind" className={cn('h-6 gap-1 bg-transparent px-2 text-xs text-muted-foreground shadow-none hover:bg-muted', quiet)}>
            <SelectValue>{THEOREM_NAMES[kind]}</SelectValue>
          </SelectTrigger>
          <SelectContent align="end">
            {THEOREM_KINDS.map((option) => <SelectItem key={option} value={option}>{THEOREM_NAMES[option]}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      <div className={cn(THEOREM_ITALIC_KINDS.has(kind) && 'italic')}>{props.children}</div>
    </PlateElement>
  );
}
