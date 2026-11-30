import { useEffect, useState, type ReactNode } from 'react';
import type { TElement } from 'platejs';
import { useEditorRef } from 'platejs/react';

import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { FIELD, PanelField, PanelRow } from './page-settings-controls';

export type Fields = Record<string, unknown>;

/** Write fields on one block; `undefined` removes a field. */
export function useBlockSetter(block: TElement) {
  const editor = useEditorRef();
  return (fields: Fields, at = editor.api.findPath(block)) => {
    if (!at) return;
    const set = Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined));
    const unset = Object.keys(fields).filter((key) => fields[key] === undefined);
    editor.tf.withoutNormalizing(() => {
      if (Object.keys(set).length > 0) editor.tf.setNodes(set as Partial<TElement>, { at });
      if (unset.length > 0) editor.tf.unsetNodes(unset, { at });
    });
  };
}

export const text = (value: unknown): string => (typeof value === 'string' ? value : '');

/**
 * A short text setting, written when the field loses focus or on Enter so
 * typing is one undo step and the page does not re-lay out on every key.
 */
export function TextField({ label, value, placeholder, onCommit, wide }: {
  label: string;
  value: string;
  placeholder?: string;
  onCommit: (value: string | undefined) => void;
  /** Label above a full-width field, for longer text. */
  wide?: boolean;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = () => {
    const next = draft.trim();
    if (next !== value.trim()) onCommit(next || undefined);
  };
  const input = (
    <Input
      aria-label={label}
      value={draft}
      placeholder={placeholder}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); commit(); } }}
      className={cn(FIELD, wide && 'w-full', 'placeholder:text-muted-foreground/60')}
    />
  );
  return wide ? <PanelField label={label}>{input}</PanelField> : <PanelRow label={label}>{input}</PanelRow>;
}

/** Several lines of text (diagram source), saved as you pause typing and when the field loses focus. */
export function SourceField({ label, value, placeholder, onCommit, footer }: {
  label: string;
  value: string;
  placeholder?: string;
  onCommit: (value: string) => void;
  footer?: ReactNode;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  useEffect(() => {
    if (draft === value) return;
    const timer = window.setTimeout(() => onCommit(draft), 500);
    return () => window.clearTimeout(timer);
  }, [draft, value, onCommit]);
  return (
    <PanelField label={label}>
      <textarea
        aria-label={label}
        value={draft}
        placeholder={placeholder}
        spellCheck={false}
        rows={Math.min(16, Math.max(5, draft.split('\n').length + 1))}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={() => { if (draft !== value) onCommit(draft); }}
        className="w-full resize-y rounded-md bg-secondary px-2.5 py-2 font-mono text-xs leading-relaxed text-foreground outline-none placeholder:text-muted-foreground/60 focus-visible:ring-1 focus-visible:ring-ring"
      />
      {footer}
    </PanelField>
  );
}

/** A labelled select over a fixed list. */
export function ChoiceField<T extends string>({ label, value, options, onChange, wide }: {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
  wide?: boolean;
}) {
  return (
    <PanelRow label={label}>
      <Select value={value} onValueChange={(next) => next && onChange(next as T)}>
        <SelectTrigger size="sm" aria-label={label} className={cn(FIELD, wide && 'w-44')}>
          <SelectValue>{(current: string | null) => options.find((option) => option.value === current)?.label ?? current}</SelectValue>
        </SelectTrigger>
        <SelectContent align="end" alignItemWithTrigger={false} className="max-h-80">
          {options.map((option) => <SelectItem key={option.value} value={option.value} className="text-xs">{option.label}</SelectItem>)}
        </SelectContent>
      </Select>
    </PanelRow>
  );
}
