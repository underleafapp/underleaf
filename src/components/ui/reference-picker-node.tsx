import * as React from 'react';
import type { PlateElementProps } from 'platejs/react';
import { PlateElement, useEditorRef } from 'platejs/react';
import type { TElement } from 'platejs';
import type { ReferenceNumbering } from '@underleaf/document-core/numbering';
import { summarizeEntry } from '@/editor/features/references/bibliography-fields';
import { cancelReferencePicker, insertCite, insertRef } from '@/components/editor/reference-transforms';
import { CheckIcon } from '@/components/ui/icons';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent } from '@/components/ui/popover';
import { Button } from '@/components/ui/button';
import { useDocumentStore } from '@/editor/document/store';
import { numberingFor } from '@/editor/features/references/numbering';
import { cn } from '@/lib/utils';

interface Option {
  value: string;
  primary: string;
  secondary: string;
  search: string;
}

const MAX_VISIBLE = 100;

function refOptions(numbering: ReferenceNumbering): Option[] {
  return numbering.targets.flatMap((target) => target.label === undefined ? [] : [{
    value: target.id,
    primary: target.label,
    secondary: target.detail || (target.type === 'img' ? 'image' : target.type),
    search: `${target.label} ${target.detail} ${target.type}`.toLowerCase(),
  }]);
}

function citeOptions(numbering: ReferenceNumbering): Option[] {
  return [...numbering.entries.values()].map((entry) => {
    const { who, year } = summarizeEntry(entry);
    return {
      value: entry.key,
      primary: entry.key,
      secondary: [who, year && `(${year})`, entry.title].filter(Boolean).join(' '),
      search: `${entry.key} ${entry.authors?.join(' ') ?? ''} ${entry.year ?? ''} ${entry.title}`.toLowerCase(),
    };
  });
}

function matches(option: Option, query: string): boolean {
  return query.toLowerCase().split(/\s+/).filter(Boolean).every((word) => option.search.includes(word));
}

/**
 * Picker for `/` Reference, `/` Cite and `[@`. A void inline node hosts it so
 * the choice becomes one undoable step; it is removed on pick or cancel.
 */
export function ReferencePickerElement(props: PlateElementProps) {
  const editor = useEditorRef();
  const publishing = useDocumentStore((state) => state.publishing);
  const element = props.element as TElement;
  const mode = element.mode === 'cite' ? 'cite' : 'ref';
  const anchorRef = React.useRef<HTMLSpanElement>(null);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const [query, setQuery] = React.useState('');
  const [active, setActive] = React.useState(0);
  const [chosen, setChosen] = React.useState<readonly string[]>([]);
  const [locator, setLocator] = React.useState('');
  const [prose, setProse] = React.useState(false);
  const [numberOnly, setNumberOnly] = React.useState(false);
  const done = React.useRef(false);
  // Computed when the picker opens: it reflects the document the user is looking at.
  const numbering = React.useMemo(() => numberingFor(editor.children, publishing), []); // eslint-disable-line react-hooks/exhaustive-deps
  const options = React.useMemo(() => (mode === 'ref' ? refOptions(numbering) : citeOptions(numbering)), [mode, numbering]);
  const visible = React.useMemo(() => options.filter((option) => matches(option, query)).slice(0, MAX_VISIBLE), [options, query]);
  const current = visible[Math.min(active, visible.length - 1)];

  const finish = (action: () => void) => {
    if (done.current) return;
    done.current = true;
    action();
  };
  const cancel = (restore: boolean) => finish(() => cancelReferencePicker(editor, element, query, restore));
  const pickRef = (option: Option, onlyNumber: boolean) => finish(() => insertRef(editor, element, option.value, onlyNumber));
  const insertChosen = (extra?: Option) => {
    const keys = extra && !chosen.includes(extra.value) ? [...chosen, extra.value] : [...chosen];
    if (keys.length > 0) finish(() => insertCite(editor, element, { keys, locator, prose }));
  };
  const toggle = (value: string) => setChosen((list) => (list.includes(value) ? list.filter((key) => key !== value) : [...list, value]));

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (visible.length > 0) setActive((index) => (index + (event.key === 'ArrowDown' ? 1 : -1) + visible.length) % visible.length);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (mode === 'ref') {
        if (current) pickRef(current, numberOnly || event.shiftKey);
      } else if (event.shiftKey && current) {
        toggle(current.value);
      } else {
        insertChosen(chosen.length === 0 ? current : undefined);
      }
    } else if (event.key === 'Backspace' && query === '') {
      event.preventDefault();
      cancel(false);
    }
  };

  const title = mode === 'ref' ? 'Insert reference' : 'Insert citation';
  return (
    <PlateElement {...props} as="span" attributes={{ ...props.attributes, contentEditable: false }}>
      <span ref={anchorRef} contentEditable={false} className="rounded-sm bg-muted px-1 text-muted-foreground">{mode === 'ref' ? 'ref' : '[@'}</span>
      <Popover open onOpenChange={(open) => { if (!open) cancel(true); }}>
        <PopoverContent
          anchor={anchorRef}
          align="start"
          className="w-80 p-2"
          aria-label={title}
          initialFocus={inputRef}
          onKeyDown={(event) => {
            if (event.target === event.currentTarget) onKeyDown(event);
          }}
        >
          <div className="space-y-2" onKeyDown={(event) => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); cancel(true); } }}>
            <Input
              ref={inputRef}
              autoFocus
              aria-label={mode === 'ref' ? 'Search references' : 'Search bibliography'}
              placeholder={mode === 'ref' ? 'Search figures, tables, equations, sections' : 'Search by key, author, year or title'}
              value={query}
              onChange={(event) => { setQuery(event.target.value); setActive(0); }}
              onKeyDown={onKeyDown}
              role="combobox"
              aria-expanded
              aria-controls="reference-picker-list"
            />
            <ul id="reference-picker-list" role="listbox" aria-label={mode === 'ref' ? 'Referenceable blocks' : 'Bibliography entries'} aria-multiselectable={mode === 'cite'} className="max-h-60 space-y-0.5 overflow-y-auto">
              {visible.map((option, index) => {
                const selected = chosen.includes(option.value);
                return (
                  <li
                    key={option.value}
                    role="option"
                    aria-selected={mode === 'cite' ? selected : index === active}
                    onMouseEnter={() => setActive(index)}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => (mode === 'ref' ? pickRef(option, numberOnly) : toggle(option.value))}
                    className={cn('flex cursor-pointer items-baseline gap-2 rounded-sm px-2 py-1 text-sm', index === active && 'bg-accent text-accent-foreground')}
                  >
                    {mode === 'cite' && <CheckIcon aria-hidden className={cn('size-3 shrink-0', selected ? 'text-primary' : 'invisible')} />}
                    <span className={cn('shrink-0 font-medium', mode === 'cite' && 'font-mono text-xs')}>{option.primary}</span>
                    <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{option.secondary}</span>
                  </li>
                );
              })}
              {visible.length === 0 && (
                <li role="presentation" className="px-2 py-3 text-sm text-muted-foreground">
                  {options.length > 0 ? 'No matches.' : mode === 'ref' ? 'Nothing to reference yet. Add a heading, figure, table or equation.' : 'No bibliography entries yet. Insert a Bibliography block and add entries.'}
                </li>
              )}
            </ul>
            {mode === 'ref' ? (
              <label className="flex items-center gap-2 text-xs text-muted-foreground">
                <Checkbox checked={numberOnly} onCheckedChange={setNumberOnly} ariaLabel="Number only" />
                Number only (Shift+Enter)
              </label>
            ) : (
              <div className="space-y-2">
                <Input aria-label="Locator" placeholder="Locator, e.g. p. 4" value={locator} onChange={(event) => setLocator(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); insertChosen(chosen.length === 0 ? current : undefined); } }} />
                <div className="flex items-center justify-between gap-2">
                  <label className="flex items-center gap-2 text-xs text-muted-foreground">
                    <Checkbox checked={prose} onCheckedChange={setProse} ariaLabel="Prose form" />
                    Author in text
                  </label>
                  <Button type="button" size="sm" disabled={chosen.length === 0 && !current} onClick={() => insertChosen(chosen.length === 0 ? current : undefined)}>
                    {chosen.length > 1 ? `Insert ${chosen.length} citations` : 'Insert'}
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">Enter inserts. Shift+Enter or a click adds another source.</p>
              </div>
            )}
          </div>
        </PopoverContent>
      </Popover>
      {props.children}
    </PlateElement>
  );
}
