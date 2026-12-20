import { useEffect, useState, type ReactNode } from 'react';
import { MinusIcon, PlusIcon } from '@underleaf/document-export/product-icons';

import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import type { PublishingSettings } from '@/editor/document/schema';
import { cn } from '@/lib/utils';

import { CONTROL_TRACK } from '@/components/ui/segmented';

export type SetPublishing = (update: (previous: PublishingSettings) => PublishingSettings) => void;

/** Set one field, or remove it when `value` is undefined. */
export function patch(setPublishing: SetPublishing, changes: Partial<Record<keyof PublishingSettings, unknown>>) {
  setPublishing((previous) => {
    const next: Record<string, unknown> = { ...previous, ...changes };
    for (const [key, value] of Object.entries(next)) if (value === undefined) delete next[key];
    return next as PublishingSettings;
  });
}

/** Selects and text fields in the panel: the same recessed track as the segmented controls. */
export const FIELD = 'h-7 w-[8.5rem] border-0 px-2.5 text-xs shadow-none md:text-xs data-placeholder:text-foreground [&_svg]:size-3';

/** A titled group in the panel; groups after the first sit under a hairline. */
export function PanelSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="relative px-3 pt-3 pb-3.5 before:absolute before:inset-x-4 before:top-0 before:h-px before:bg-border/50 first:before:hidden">
      <h3 className="mb-2 px-1 font-medium text-2xs text-ink-faint">{title}</h3>
      <div className="flex flex-col gap-1">{children}</div>
    </section>
  );
}

/** A label on the left and its control on the right. `nested` marks a setting that belongs to the row above. */
export function PanelRow({ label, htmlFor, nested, children }: { label: string; htmlFor?: string; nested?: boolean; children: ReactNode }) {
  return (
    <div className="flex min-h-8 items-center justify-between gap-3 px-1">
      <label htmlFor={htmlFor} className={cn('shrink-0 text-ui', nested ? 'pl-3 text-muted-foreground' : 'text-foreground/85')}>{label}</label>
      {children}
    </div>
  );
}

/** A label above a control that needs the full width. */
export function PanelField({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5 px-1 pt-1 pb-1.5">
      <span className="text-ui text-foreground/85">{label}</span>
      {children}
    </div>
  );
}

/** A number with − and + beside it, stepping through a fixed list. */
export function Stepper({ label, value, steps, format, onChange }: {
  label: string;
  value: number;
  steps: readonly number[];
  format: (value: number) => string;
  onChange: (value: number) => void;
}) {
  // A stored value off the list steps to its nearest neighbour.
  const lower = [...steps].reverse().find((step) => step < value);
  const higher = steps.find((step) => step > value);
  const button = 'flex h-full w-6 cursor-pointer items-center justify-center rounded-[6px] text-muted-foreground transition-colors hover:bg-background hover:text-foreground disabled:cursor-default disabled:opacity-30 disabled:hover:bg-transparent dark:hover:bg-fill-pressed';
  return (
    <div role="group" aria-label={label} className={cn('flex h-7 items-center p-[2px]', CONTROL_TRACK)}>
      <button type="button" aria-label={`Decrease ${label.toLowerCase()}`} className={button} disabled={lower === undefined} onClick={() => lower !== undefined && onChange(lower)}>
        <MinusIcon className="size-3" />
      </button>
      <span className="min-w-11 text-center text-xs tabular-nums" aria-live="polite">{format(value)}</span>
      <button type="button" aria-label={`Increase ${label.toLowerCase()}`} className={button} disabled={higher === undefined} onClick={() => higher !== undefined && onChange(higher)}>
        <PlusIcon className="size-3" />
      </button>
    </div>
  );
}

export function SwitchRow({ id, label, checked, nested, onChange }: { id: string; label: string; checked: boolean; nested?: boolean; onChange: (checked: boolean) => void }) {
  return (
    <PanelRow label={label} htmlFor={id} nested={nested}>
      <Switch id={id} aria-label={label} checked={checked} onCheckedChange={onChange} />
    </PanelRow>
  );
}

/** A short text setting, written when the field loses focus or on Enter so typing is one undo step. */
export function TextSetting({ id, label, placeholder, maxLength, value, nested, onCommit }: {
  id: string;
  label: string;
  placeholder: string;
  maxLength: number;
  value: string | undefined;
  nested?: boolean;
  onCommit: (value: string | undefined) => void;
}) {
  const [draft, setDraft] = useState(value ?? '');
  // Follow outside changes, but not our own commits: they are trimmed, and
  // replacing the draft with them would eat a space as it is typed.
  useEffect(() => setDraft((current) => (current.trim() || undefined) === value ? current : value ?? ''), [value]);
  const commit = () => {
    const next = draft.trim() || undefined;
    if (next !== value) onCommit(next);
  };
  // The page follows as you type, a moment after each pause.
  useEffect(() => {
    const next = draft.trim() || undefined;
    if (next === value) return;
    const timer = window.setTimeout(() => onCommit(next), 300);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a new draft schedules a commit
  }, [draft]);
  return (
    <PanelRow label={label} htmlFor={id} nested={nested}>
      <Input
        id={id}
        value={draft}
        placeholder={placeholder}
        maxLength={maxLength}
        title={draft || undefined}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); commit(); } }}
        className={cn(FIELD, 'min-w-0 flex-1 max-w-[13rem] placeholder:text-muted-foreground/60')}
      />
    </PanelRow>
  );
}

/** A square tile with an icon over a label, for the Insert grid. Keeps the editor's selection when pressed. */
export function PanelTile({ icon, label, pressed, onSelect, onPointerDown }: { icon: ReactNode; label: string; pressed?: boolean; onSelect: () => void; onPointerDown?: (event: React.PointerEvent<HTMLButtonElement>) => void }) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onMouseDown={(event) => event.preventDefault()}
      onClick={onSelect}
      onPointerDown={onPointerDown}
      className={cn(
        'flex min-w-0 cursor-pointer select-none items-center gap-2 rounded-md px-2 py-1.5 text-left text-ui text-foreground/85 transition-colors hover:bg-fill-hover hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted-foreground',
        pressed && 'bg-fill-selected text-foreground [&_svg]:text-foreground',
      )}
    >
      {icon}
      <span className="truncate">{label}</span>
    </button>
  );
}
