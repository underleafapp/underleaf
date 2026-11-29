'use client';

import * as React from 'react';
import type { PlateElementProps } from 'platejs/react';
import { PlateElement, useEditorSelector, useReadOnly } from 'platejs/react';
import {
  ENTRY_KIND_DEFINITIONS,
  entryKindOf,
  entryVariantOf,
  type EntryFieldDefinition,
  type EntryLink,
} from '@underleaf/document-core/entry';
import { EntryPreview, problemNumberOf } from '@underleaf/document-export/entry-element-static';
import { Check, PencilSimpleIcon, Plus, Trash2 } from '@/components/ui/icons';
import { createEditKit } from '@/components/ui/edit-in-place';
import { cn } from '@/lib/utils';

type NodeRecord = Record<string, unknown>;

/**
 * Record block ("entry"): shows its typeset look on the page and turns into
 * an edit card in place when clicked. Esc, Done or a click outside closes the
 * card. A hover bar names the block and switches its variant in one click.
 */

/** Stop the editor from treating keys typed into the card as document edits. */
const stopEditorKeys = (event: React.KeyboardEvent) => event.stopPropagation();

const INPUT = 'w-full rounded-md border border-border bg-background px-2 py-1 text-sm text-foreground outline-none placeholder:text-muted-foreground/60 focus:border-ring focus:ring-2 focus:ring-ring/20';

function textValue(element: NodeRecord, key: string): string {
  return typeof element[key] === 'string' ? element[key] as string : '';
}

function listValue(element: NodeRecord, key: string): string[] {
  const value = element[key];
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

function linksValue(element: NodeRecord): EntryLink[] {
  const value = element.links;
  return Array.isArray(value)
    ? value.map((item) => ({ label: typeof item?.label === 'string' ? item.label : '', url: typeof item?.url === 'string' ? item.url : '' }))
    : [];
}

function AutoTextarea({ value, onChange, placeholder, label }: { value: string; onChange: (value: string) => void; placeholder?: string; label: string }) {
  const ref = React.useRef<HTMLTextAreaElement>(null);
  React.useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    node.style.height = 'auto';
    node.style.height = `${Math.max(node.scrollHeight, 56)}px`;
  }, [value]);
  return (
    <textarea
      ref={ref}
      aria-label={label}
      className={cn(INPUT, 'resize-none leading-relaxed')}
      placeholder={placeholder}
      rows={2}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    />
  );
}

function ListField({ items, onChange, placeholder, label }: { items: string[]; onChange: (items: string[]) => void; placeholder?: string; label: string }) {
  const refs = React.useRef<Array<HTMLInputElement | null>>([]);
  const [focusIndex, setFocusIndex] = React.useState<number | null>(null);
  React.useEffect(() => {
    if (focusIndex === null) return;
    refs.current[focusIndex]?.focus();
    setFocusIndex(null);
  }, [focusIndex]);
  const rows = items.length ? items : [''];
  const update = (index: number, value: string) => onChange(rows.map((item, i) => (i === index ? value : item)));
  const insertAfter = (index: number) => {
    onChange([...rows.slice(0, index + 1), '', ...rows.slice(index + 1)]);
    setFocusIndex(index + 1);
  };
  const remove = (index: number) => {
    onChange(rows.filter((_, i) => i !== index));
    setFocusIndex(Math.max(0, index - 1));
  };
  return (
    <div className="space-y-1">
      {rows.map((item, index) => (
        <div key={index} className="flex items-center gap-1">
          <span className="w-3 shrink-0 text-center text-muted-foreground">•</span>
          <input
            ref={(node) => { refs.current[index] = node; }}
            aria-label={`${label} ${index + 1}`}
            className={INPUT}
            placeholder={index === 0 ? placeholder : undefined}
            value={item}
            onChange={(event) => update(index, event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') { event.preventDefault(); insertAfter(index); }
              if (event.key === 'Backspace' && item === '' && rows.length > 1) { event.preventDefault(); remove(index); }
            }}
          />
          <button type="button" aria-label={`Remove ${label.toLowerCase()} ${index + 1}`} className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-destructive" onClick={() => remove(index)}>
            <Trash2 className="size-3.5" />
          </button>
        </div>
      ))}
      <button type="button" className="ml-4 inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground" onClick={() => insertAfter(rows.length - 1)}>
        <Plus className="size-3" /> Add
      </button>
    </div>
  );
}

function LinksField({ links, onChange }: { links: EntryLink[]; onChange: (links: EntryLink[]) => void }) {
  const rows = links.length ? links : [{ label: '', url: '' }];
  const update = (index: number, patch: Partial<EntryLink>) => onChange(rows.map((link, i) => (i === index ? { ...link, ...patch } : link)));
  return (
    <div className="space-y-1">
      {rows.map((link, index) => (
        <div key={index} className="flex items-center gap-1">
          <input aria-label={`Link ${index + 1} label`} className={cn(INPUT, 'w-32 shrink-0')} placeholder="GitHub" value={link.label} onChange={(event) => update(index, { label: event.target.value })} />
          <input aria-label={`Link ${index + 1} URL`} className={INPUT} placeholder="https://…" value={link.url} onChange={(event) => update(index, { url: event.target.value })} />
          <button type="button" aria-label={`Remove link ${index + 1}`} className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-destructive" onClick={() => onChange(rows.filter((_, i) => i !== index))}>
            <Trash2 className="size-3.5" />
          </button>
        </div>
      ))}
      <button type="button" className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground" onClick={() => onChange([...rows, { label: '', url: '' }])}>
        <Plus className="size-3" /> Add link
      </button>
    </div>
  );
}

type PairRow = Record<string, string>;

function pairsValue(element: NodeRecord, key: string): PairRow[] {
  const value = element[key];
  if (!Array.isArray(value)) return [];
  return value.map((item) => Object.fromEntries(Object.entries(item && typeof item === 'object' ? item : {}).filter(([, part]) => typeof part === 'string')) as PairRow);
}

function PairsField({ field, rows: stored, onChange }: { field: EntryFieldDefinition; rows: PairRow[]; onChange: (rows: PairRow[]) => void }) {
  const [first, second] = field.pair!;
  const rows = stored.length ? stored : [{}];
  const update = (index: number, key: string, value: string) => onChange(rows.map((row, i) => (i === index ? { ...row, [key]: value } : row)));
  return (
    <div className="space-y-1">
      {rows.map((row, index) => (
        <div key={index} className="flex items-center gap-1">
          <input aria-label={`${first.label} ${index + 1}`} className={cn(INPUT, 'w-32 shrink-0')} placeholder={index === 0 ? first.placeholder : undefined} value={row[first.key] ?? ''} onChange={(event) => update(index, first.key, event.target.value)} />
          <input aria-label={`${second.label} ${index + 1}`} className={INPUT} placeholder={index === 0 ? second.placeholder : undefined} value={row[second.key] ?? ''} onChange={(event) => update(index, second.key, event.target.value)} />
          <button type="button" aria-label={`Remove ${field.label.toLowerCase()} ${index + 1}`} className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-destructive" onClick={() => onChange(rows.filter((_, i) => i !== index))}>
            <Trash2 className="size-3.5" />
          </button>
        </div>
      ))}
      <button type="button" className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground" onClick={() => onChange([...rows, {}])}>
        <Plus className="size-3" /> Add
      </button>
    </div>
  );
}

function VariantSwitch({ variants, value, onChange }: { variants: readonly string[]; value: string; onChange: (variant: string) => void }) {
  return (
    <div role="radiogroup" aria-label="Style" className="flex items-center rounded-md bg-muted p-0.5">
      {variants.map((variant) => (
        <button
          key={variant}
          type="button"
          role="radio"
          aria-checked={value === variant}
          className={cn('rounded px-2 py-0.5 text-xs capitalize transition-colors', value === variant ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground')}
          onClick={() => onChange(variant)}
        >
          {variant}
        </button>
      ))}
    </div>
  );
}

export function EntryElement(props: PlateElementProps) {
  const { editor } = props;
  const element = props.element as NodeRecord;
  const readOnly = useReadOnly();
  const kind = entryKindOf(element);
  const definition = ENTRY_KIND_DEFINITIONS[kind];
  const variant = entryVariantOf(element);
  const id = typeof element.id === 'string' ? element.id : '';
  const problemNumber = useEditorSelector((current) => (kind === 'problem' ? problemNumberOf(current.children, id) : undefined), [id, kind]);
  const [editing, setEditing] = React.useState(false);
  const cardRef = React.useRef<HTMLDivElement>(null);

  const at = () => editor.api.findPath(props.element);
  const setField = (key: string, value: unknown) => {
    const path = at();
    if (!path) return;
    const empty = value === '' || value === false || (Array.isArray(value) && value.length === 0);
    if (empty) editor.tf.unsetNodes(key, { at: path });
    else editor.tf.setNodes({ [key]: value } as Partial<NodeRecord>, { at: path });
  };

  const close = React.useCallback(() => {
    setEditing(false);
    // Drop blank list rows and links left over from editing.
    const path = editor.api.findPath(props.element);
    const node = path ? editor.api.node(path)?.[0] as NodeRecord | undefined : undefined;
    if (!path || !node) return;
    for (const field of ENTRY_KIND_DEFINITIONS[entryKindOf(node)].fields) {
      if (field.input === 'list') {
        const items = listValue(node, field.key);
        const kept = items.map((item) => item.trim()).filter(Boolean);
        if (kept.length !== items.length || kept.some((item, index) => item !== items[index])) {
          if (kept.length) editor.tf.setNodes({ [field.key]: kept } as Partial<NodeRecord>, { at: path });
          else editor.tf.unsetNodes(field.key, { at: path });
        }
      }
      if (field.input === 'pairs') {
        const rows = pairsValue(node, field.key);
        const kept = rows
          .map((row) => Object.fromEntries(Object.entries(row).map(([key, value]) => [key, value.trim()]).filter(([, value]) => value)))
          .filter((row) => Object.keys(row).length > 0);
        if (JSON.stringify(kept) !== JSON.stringify(rows)) {
          if (kept.length) editor.tf.setNodes({ [field.key]: kept } as Partial<NodeRecord>, { at: path });
          else editor.tf.unsetNodes(field.key, { at: path });
        }
      }
      if (field.input === 'links') {
        const links = linksValue(node);
        const kept = links.filter((link) => link.label.trim() || link.url.trim());
        if (kept.length !== links.length) {
          if (kept.length) editor.tf.setNodes({ links: kept } as Partial<NodeRecord>, { at: path });
          else editor.tf.unsetNodes('links', { at: path });
        }
      }
    }
  }, [editor, props.element]);

  React.useEffect(() => {
    if (!editing) return;
    const onPointerDown = (event: PointerEvent) => {
      if (cardRef.current && !cardRef.current.contains(event.target as Node)) close();
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => document.removeEventListener('pointerdown', onPointerDown, true);
  }, [editing, close]);

  React.useEffect(() => {
    if (!editing) return;
    const first = cardRef.current?.querySelector<HTMLElement>('input, textarea');
    first?.focus();
  }, [editing]);

  const open = () => { if (!readOnly) setEditing(true); };

  if (definition.inPlace) {
    // Whole-page kinds (resume, invoice) are edited where they are printed: click the text and type.
    const kit = createEditKit({
      id,
      readOnly,
      read: () => {
        const path = at();
        return (path ? editor.api.node(path)?.[0] as NodeRecord | undefined : undefined) ?? element;
      },
      write: (key, value) => {
        const path = at();
        if (!path) return;
        if (value === undefined) editor.tf.unsetNodes(key, { at: path });
        else editor.tf.setNodes({ [key]: value } as Partial<NodeRecord>, { at: path });
      },
    });
    return (
      <PlateElement
        {...props}
        className={cn('group/entry my-3', props.className)}
        attributes={{ ...props.attributes, contentEditable: false, 'data-entry-kind': kind } as typeof props.attributes}
      >
        <div contentEditable={false}>
          <EntryPreview entry={element} edit={kit} />
        </div>
        {props.children}
      </PlateElement>
    );
  }

  const renderField = (field: EntryFieldDefinition) => {
    const label = <span className="mb-0.5 block text-xs font-medium text-muted-foreground">{field.label}</span>;
    switch (field.input) {
      case 'text':
        return <label key={field.key} className={cn('block', !field.half && 'col-span-2')}>{label}<input aria-label={field.label} className={INPUT} placeholder={field.placeholder} value={textValue(element, field.key)} onChange={(event) => setField(field.key, event.target.value)} /></label>;
      case 'multiline':
        return <label key={field.key} className="col-span-2 block">{label}<AutoTextarea label={field.label} placeholder={field.placeholder} value={textValue(element, field.key)} onChange={(value) => setField(field.key, value)} /></label>;
      case 'toggle':
        return (
          <label key={field.key} className={cn('flex items-end gap-2 pb-1.5 text-sm', !field.half && 'col-span-2')}>
            <input type="checkbox" className="size-4 accent-foreground" checked={element[field.key] === true} onChange={(event) => setField(field.key, event.target.checked)} />
            {field.label}
          </label>
        );
      case 'list':
        return <div key={field.key} className="col-span-2">{label}<ListField label={field.label} placeholder={field.placeholder} items={listValue(element, field.key)} onChange={(items) => setField(field.key, items)} /></div>;
      case 'pairs':
        return <div key={field.key} className="col-span-2">{label}<PairsField field={field} rows={pairsValue(element, field.key)} onChange={(rows) => setField(field.key, rows)} /></div>;
      case 'links':
        return <div key={field.key} className="col-span-2">{label}<LinksField links={linksValue(element)} onChange={(links) => setField('links', links)} /></div>;
    }
  };

  return (
    <PlateElement
      {...props}
      className={cn('my-3', props.className)}
      attributes={{ ...props.attributes, contentEditable: false, 'data-entry-kind': kind } as typeof props.attributes}
    >
      <div contentEditable={false} className="select-none">
        {editing ? (
          <div
            ref={cardRef}
            role="group"
            aria-label={`Edit ${definition.name.toLowerCase()}`}
            data-underleaf-ui
            data-plate-prevent-deselect
            className="rounded-lg border border-border bg-card p-3 shadow-sm"
            onKeyDown={(event) => {
              stopEditorKeys(event);
              if (event.key === 'Escape') { event.preventDefault(); close(); }
            }}
            onPaste={(event) => event.stopPropagation()}
            onCopy={(event) => event.stopPropagation()}
            onCut={(event) => event.stopPropagation()}
          >
            <div className="mb-3 flex items-center gap-2">
              <span className="text-sm font-semibold">{definition.name}</span>
              <div className="ml-auto flex items-center gap-2">
                <VariantSwitch variants={definition.variants} value={variant} onChange={(next) => setField('variant', next === definition.variants[0] ? '' : next)} />
                <button type="button" className="inline-flex items-center gap-1 rounded-md bg-foreground px-2 py-1 text-xs font-medium text-background hover:opacity-90" onClick={close}>
                  <Check className="size-3.5" /> Done
                </button>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-x-3 gap-y-2.5">
              {definition.fields.map(renderField)}
            </div>
          </div>
        ) : (
          <div className="group/entry relative">
            {!readOnly && (
              <div className="pointer-events-none absolute -top-7 right-0 z-10 flex items-center gap-1.5 rounded-md border border-border bg-popover px-1.5 py-0.5 opacity-0 shadow-sm transition-opacity group-hover/entry:pointer-events-auto group-hover/entry:opacity-100" data-underleaf-ui>
                <span className="px-0.5 text-2xs font-medium text-muted-foreground">{definition.name}</span>
                <VariantSwitch variants={definition.variants} value={variant} onChange={(next) => setField('variant', next === definition.variants[0] ? '' : next)} />
                <button type="button" aria-label={`Edit ${definition.name.toLowerCase()}`} className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground" onClick={open}>
                  <PencilSimpleIcon className="size-3.5" />
                </button>
              </div>
            )}
            <div
              role={readOnly ? undefined : 'button'}
              tabIndex={readOnly ? undefined : 0}
              aria-label={readOnly ? undefined : `${definition.name}. Click to edit`}
              className={cn('rounded-md px-2 py-1.5 -mx-2 transition-colors', !readOnly && 'cursor-pointer hover:bg-fill-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30')}
              onClick={open}
              onKeyDown={(event) => {
                if (event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); open(); }
              }}
            >
              <EntryPreview entry={element} problemNumber={problemNumber} />
            </div>
          </div>
        )}
      </div>
      {props.children}
    </PlateElement>
  );
}
