'use client';

import * as React from 'react';
import type { BibliographyEntry } from '@underleaf/document-core/references';
import { BIBLIOGRAPHY_ENTRY_TYPES } from '@underleaf/document-core/references';
import { Button } from '@/components/ui/plate/button';
import { Input } from '@/components/ui/input';
import { Trash2Icon } from '@/components/ui/icons';
import {
  DETAIL_FIELDS,
  ENTRY_TYPE_LABELS,
  PRIMARY_FIELDS,
  draftToEntry,
  suggestKey,
  type EntryDraft,
  type FieldSpec,
} from '@/editor/features/references/bibliography-fields';
import { cn } from '@/lib/utils';

export const selectClass = 'h-8 rounded-lg bg-secondary/60 px-2 text-sm outline-none hover:bg-secondary/80 focus:bg-secondary focus-visible:ring-2 focus-visible:ring-ring/40 dark:bg-secondary/50';

function FieldRow({ spec, draft, error, onChange, onBlur }: {
  spec: FieldSpec;
  draft: EntryDraft;
  error?: string;
  onChange: (name: string, value: string) => void;
  onBlur: (name: string) => void;
}) {
  const id = React.useId();
  const common = {
    id,
    value: draft[spec.name] ?? '',
    placeholder: spec.placeholder,
    'aria-invalid': error ? true : undefined,
    'aria-describedby': error ? `${id}-error` : undefined,
    onBlur: () => onBlur(spec.name),
  };
  return (
    <div className={cn('flex flex-col gap-0.5', spec.name === 'title' || spec.list ? 'col-span-2' : '')}>
      <label htmlFor={id} className="text-xs text-muted-foreground">{spec.label}</label>
      {spec.list ? (
        <textarea
          {...common}
          rows={2}
          spellCheck={false}
          onChange={(event) => onChange(spec.name, event.target.value)}
          className="w-full resize-y rounded-lg bg-secondary/60 px-2.5 py-1.5 text-sm outline-none focus:bg-secondary focus-visible:ring-2 focus-visible:ring-ring/40 aria-invalid:ring-2 aria-invalid:ring-destructive/30"
        />
      ) : (
        <Input {...common} spellCheck={false} onChange={(event) => onChange(spec.name, event.target.value)} />
      )}
      {error && <p id={`${id}-error`} role="alert" className="text-xs text-destructive">{error}</p>}
    </div>
  );
}

/** Edits one entry, validated by the schema agents write through. */
export function BibliographyEntryForm({ initial, otherKeys, isNew, onSave, onCancel, onDelete, deleteWarning }: {
  initial: EntryDraft;
  otherKeys: ReadonlySet<string>;
  isNew: boolean;
  onSave: (entry: BibliographyEntry) => void;
  onCancel: () => void;
  onDelete?: () => void;
  deleteWarning?: string;
}) {
  const [draft, setDraft] = React.useState(initial);
  const [touched, setTouched] = React.useState<ReadonlySet<string>>(new Set());
  const [attempted, setAttempted] = React.useState(false);
  const [more, setMore] = React.useState(() => DETAIL_FIELDS.some((field) => (initial[field.name] ?? '').trim() !== ''));
  const typeId = React.useId();
  const result = draftToEntry(draft, otherKeys);
  const errors = result.ok ? {} : result.errors;
  const visibleError = (name: string) => (attempted || touched.has(name) ? errors[name] : undefined);

  const change = (name: string, value: string) => {
    setDraft((current) => {
      const next = { ...current, [name]: value };
      if (name === 'key') setTouched((seen) => new Set(seen).add('key'));
      // A new entry's key follows its first author and year until the key is edited.
      if (isNew && name !== 'key' && name !== 'type' && !touched.has('key')) next.key = suggestKey(next, otherKeys);
      return next;
    });
  };
  const blur = (name: string) => setTouched((current) => new Set(current).add(name));
  const save = () => {
    setAttempted(true);
    if (!result.ok) {
      if (Object.keys(result.errors).some((name) => DETAIL_FIELDS.some((field) => field.name === name))) setMore(true);
      return;
    }
    onSave(result.entry);
  };

  return (
    <form
      aria-label={isNew ? 'New bibliography entry' : `Edit ${initial.key}`}
      className="space-y-2 rounded-lg border border-border/70 bg-background p-3"
      onSubmit={(event) => { event.preventDefault(); save(); }}
    >
      <div className="grid grid-cols-2 gap-2">
        <div className="col-span-2 flex flex-col gap-0.5">
          <label htmlFor={typeId} className="text-xs text-muted-foreground">Type</label>
          <select id={typeId} value={draft.type} onChange={(event) => change('type', event.target.value)} className={selectClass}>
            {BIBLIOGRAPHY_ENTRY_TYPES.map((type) => <option key={type} value={type}>{ENTRY_TYPE_LABELS[type]}</option>)}
          </select>
        </div>
        {PRIMARY_FIELDS.map((spec) => <FieldRow key={spec.name} spec={spec} draft={draft} error={visibleError(spec.name)} onChange={change} onBlur={blur} />)}
        {more && DETAIL_FIELDS.map((spec) => <FieldRow key={spec.name} spec={spec} draft={draft} error={visibleError(spec.name)} onChange={change} onBlur={blur} />)}
      </div>
      {deleteWarning && <p role="alert" className="text-xs text-destructive">{deleteWarning}</p>}
      <div className="flex items-center justify-between gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={() => setMore(!more)}>{more ? 'Fewer fields' : 'More fields'}</Button>
        <div className="flex items-center gap-2">
          {onDelete && (
            <Button type="button" variant="ghost" size="sm" aria-label={`Delete ${initial.key}`} onClick={onDelete}><Trash2Icon className="size-4" />Delete</Button>
          )}
          <Button type="button" variant="ghost" size="sm" onClick={onCancel}>Cancel</Button>
          <Button type="submit" size="sm">{isNew ? 'Add entry' : 'Save'}</Button>
        </div>
      </div>
    </form>
  );
}
