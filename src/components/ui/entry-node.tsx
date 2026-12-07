'use client';

import * as React from 'react';
import type { PlateElementProps } from 'platejs/react';
import { PlateElement, useEditorSelector, useReadOnly } from 'platejs/react';
import { ENTRY_KIND_DEFINITIONS, entryKindOf, entryText, entryVariantOf } from '@underleaf/document-core/entry';
import { EntryPreview, problemNumberOf } from '@underleaf/document-export/entry-element-static';
import { Check, Plus } from '@/components/ui/icons';
import { createEditKit, focusFieldWhenShown } from '@/components/ui/edit-in-place';
import { cn } from '@/lib/utils';

type NodeRecord = Record<string, unknown>;

/**
 * Record block ("entry"), edited where it prints: click the text and type.
 * A bar floats above the block on hover, so it never moves the page: the
 * block's name, its layout, its switches, and the optional parts it can add
 * (a caption, a problem's title or solution).
 */

const BAR_BUTTON = 'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs text-muted-foreground transition-colors hover:bg-fill-hover hover:text-foreground';

/** Short names for a block's switches in its hover bar. */
const TOGGLE_LABELS: Partial<Record<string, string>> = { dateLine: 'Date line' };

/** What "+ Caption" starts a component's caption with. */
const CAPTION_START: Partial<Record<string, string>> = { stats: 'Key figures', timeline: 'Timeline', signature: 'Agreed and accepted' };

/** Optional parts a kind shows only once asked for, by field and button label. */
const OPTIONAL_FIELDS: Partial<Record<string, ReadonlyArray<readonly [string, string]>>> = {
  problem: [['title', 'Title'], ['solution', 'Solution']],
};

function VariantSwitch({ variants, value, onChange }: { variants: readonly string[]; value: string; onChange: (variant: string) => void }) {
  return (
    <div role="radiogroup" aria-label="Style" className="flex items-center rounded-full bg-muted p-0.5">
      {variants.map((variant) => (
        <button
          key={variant}
          type="button"
          role="radio"
          aria-checked={value === variant}
          className={cn('rounded-full px-2 py-0.5 text-xs capitalize transition-colors', value === variant ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground')}
          onClick={() => onChange(variant)}
        >
          {variant.replace(/-/g, ' ')}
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
  // Optional parts asked for from the hover bar, shown empty until typed into.
  const [revealed, setRevealed] = React.useState<ReadonlySet<string>>(() => new Set());

  const at = () => editor.api.findPath(props.element);
  const write = (key: string, value: unknown) => {
    const path = at();
    if (!path) return;
    const empty = value === undefined || value === '' || value === false || (Array.isArray(value) && value.length === 0);
    if (empty) editor.tf.unsetNodes(key, { at: path });
    else editor.tf.setNodes({ [key]: value } as Partial<NodeRecord>, { at: path });
  };

  const kit = createEditKit({
    id,
    readOnly,
    revealed,
    read: () => {
      const path = at();
      return (path ? editor.api.node(path)?.[0] as NodeRecord | undefined : undefined) ?? element;
    },
    write,
  });

  const reveal = (key: string) => {
    focusFieldWhenShown(`${id}:${key}`);
    setRevealed((current) => new Set(current).add(key));
  };

  const toggles = definition.fields.filter((field) => field.input === 'toggle');
  const captionStart = CAPTION_START[kind];
  const optional = (OPTIONAL_FIELDS[kind] ?? []).filter(([key]) => !entryText(element, key) && !revealed.has(key));
  const hoverBar = readOnly || (definition.page && kind !== 'cover') ? null : (
    <div className="pointer-events-none absolute -top-8 right-0 z-10 flex items-center gap-1 rounded-full bg-popover px-1.5 py-0.5 opacity-0 shadow-sm ring-[0.5px] ring-line-strong transition-opacity group-hover/entry:pointer-events-auto group-hover/entry:opacity-100 group-focus-within/entry:pointer-events-auto group-focus-within/entry:opacity-100 pointer-coarse:pointer-events-auto pointer-coarse:opacity-100" data-underleaf-ui data-plate-prevent-deselect>
      <span className="px-1 text-2xs font-medium text-muted-foreground">{definition.name}</span>
      {definition.variants.length > 1 && <VariantSwitch variants={definition.variants} value={variant} onChange={(next) => write('variant', next === definition.variants[0] ? undefined : next)} />}
      {captionStart && !entryText(element, 'title') && (
        <button type="button" className={BAR_BUTTON} onMouseDown={(event) => event.preventDefault()} onClick={() => write('title', captionStart)}>
          <Plus className="size-3" /> Caption
        </button>
      )}
      {optional.map(([key, label]) => (
        <button key={key} type="button" className={BAR_BUTTON} onMouseDown={(event) => event.preventDefault()} onClick={() => reveal(key)}>
          <Plus className="size-3" /> {label}
        </button>
      ))}
      {toggles.map((field) => (
        <button key={field.key} type="button" role="switch" aria-checked={element[field.key] === true} className={cn(BAR_BUTTON, element[field.key] === true && 'bg-fill-selected text-foreground')} onMouseDown={(event) => event.preventDefault()} onClick={() => write(field.key, element[field.key] !== true)}>
          {element[field.key] === true && <Check className="size-3" />}{TOGGLE_LABELS[field.key] ?? field.label}
        </button>
      ))}
    </div>
  );

  return (
    <PlateElement
      {...props}
      className={cn('group/entry relative', kind === 'cover' ? 'my-0' : 'my-3', props.className)}
      attributes={{ ...props.attributes, contentEditable: false, 'data-entry-kind': kind } as typeof props.attributes}
    >
      <div contentEditable={false}>
        {hoverBar}
        <EntryPreview entry={element} problemNumber={problemNumber} edit={kit} />
      </div>
      {props.children}
    </PlateElement>
  );
}
