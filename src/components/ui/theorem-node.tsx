'use client';

import type { PlateElementProps } from 'platejs/react';
import { PlateElement, useEditorSelector } from 'platejs/react';
import { useDocumentStore } from '@/editor/document/store';
import { numberingFor } from '@/editor/features/references/numbering';
import { THEOREM_ITALIC_KINDS, THEOREM_KINDS, THEOREM_NAMES, theoremKindOf, type TheoremKind } from '@underleaf/document-core/theorem';
import { cn } from '@/lib/utils';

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

  return (
    <PlateElement
      {...props}
      className={cn('my-2 rounded-md border-l-[3px] border-violet-500/60 bg-violet-500/5 py-2 pl-3 pr-2', props.className)}
      data-theorem-kind={kind}
    >
      <div contentEditable={false} className="mb-1 flex select-none items-center gap-2 text-sm">
        <span className="font-semibold" data-theorem-label="">{proof ? (title || label) : label}{proof ? '.' : ''}</span>
        {!proof && (
          <input
            aria-label="Theorem title"
            className="min-w-0 flex-1 rounded bg-transparent px-1 text-sm text-muted-foreground outline-none placeholder:text-muted-foreground/60 focus:bg-secondary/60"
            placeholder="Title (optional)"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
          />
        )}
        {proof && (
          <input
            aria-label="Proof title"
            className="min-w-0 flex-1 rounded bg-transparent px-1 text-sm text-muted-foreground outline-none placeholder:text-muted-foreground/60 focus:bg-secondary/60"
            placeholder="Replace “Proof” (optional)"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
          />
        )}
        <select
          aria-label="Theorem kind"
          className="rounded bg-secondary/60 px-1 py-0.5 text-xs"
          value={kind}
          onChange={(event) => setKind(event.target.value as TheoremKind)}
        >
          {THEOREM_KINDS.map((option) => <option key={option} value={option}>{THEOREM_NAMES[option]}</option>)}
        </select>
      </div>
      <div className={cn(THEOREM_ITALIC_KINDS.has(kind) && 'italic')}>{props.children}</div>
    </PlateElement>
  );
}
