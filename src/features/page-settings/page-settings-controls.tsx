import { useEffect, useState, type ReactNode } from 'react';
import { FIELD, PanelRow } from '@/components/ui/inspector';

import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import type { PublishingSettings } from '@underleaf/document-core/schema';
import { cn } from '@/lib/utils';


export type SetPublishing = (update: (previous: PublishingSettings) => PublishingSettings) => void;

/** Set one field, or remove it when `value` is undefined. */
export function patch(setPublishing: SetPublishing, changes: Partial<Record<keyof PublishingSettings, unknown>>) {
  setPublishing((previous) => {
    const next: Record<string, unknown> = { ...previous, ...changes };
    for (const [key, value] of Object.entries(next)) if (value === undefined) delete next[key];
    return next as PublishingSettings;
  });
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
        className={cn(FIELD, 'min-w-0 flex-1 max-w-[13rem] placeholder:text-muted-foreground')}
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
        'flex min-w-0 cursor-default select-none items-center gap-2 rounded-md px-2 py-1.5 text-left text-ui text-foreground/85 transition-colors hover:bg-fill-hover hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted-foreground',
        pressed && 'bg-fill-selected text-foreground [&_svg]:text-foreground',
      )}
    >
      {icon}
      <span className="truncate">{label}</span>
    </button>
  );
}
