import { createContext, useContext, type ReactNode } from 'react';
import { CaretDownIcon, MinusIcon, PlusIcon } from '@underleaf/document-export/product-icons';
import { IconButton } from './icon-button';
import { CONTROL_TRACK } from './segmented';
import { cn } from '@/lib/utils';

/** Selects and text fields in the panel: the same recessed track as the segmented controls. */
export const FIELD = 'h-7 w-[8.5rem] border-0 px-2.5 text-xs shadow-none md:text-xs data-placeholder:text-foreground [&_svg]:size-3';

/** Which sections are folded, and how to fold one: set around sections that fold. */
export const FoldingSections = createContext<{ folded: (title: string) => boolean; toggle: (title: string) => void } | null>(null);

/** A section's heading as a button that folds what is under it. */
export function FoldHeading({ title, open, onToggle, className }: { title: string; open: boolean; onToggle: () => void; className?: string }) {
  return (
    <h3 className={cn('text-ui font-semibold', className)}>
      <button type="button" aria-expanded={open} onClick={onToggle} className="ui-focus flex w-full items-center justify-between rounded-md px-1 py-0.5 text-left">
        {title}
        <CaretDownIcon className={cn('size-3 text-muted-foreground transition-transform motion-reduce:transition-none', open && 'rotate-180')} />
      </button>
    </h3>
  );
}

/** A titled group in the panel; the heading stays outside its group. */
export function PanelSection({ title, children }: { title: string; children: ReactNode }) {
  const folding = useContext(FoldingSections);
  if (folding) {
    const open = !folding.folded(title);
    return (
      <section className="mx-3 my-3">
        <FoldHeading title={title} open={open} onToggle={() => folding.toggle(title)} className={open ? 'mb-1' : undefined} />
        {open && <div className="surface-group @container flex flex-col gap-1 px-3 py-2">{children}</div>}
      </section>
    );
  }
  return (
    <section className="mx-3 my-3">
      <h3 className="mb-1.5 px-1 text-ui font-semibold">{title}</h3>
      <div className="surface-group @container flex flex-col gap-1 px-3 py-2">{children}</div>
    </section>
  );
}

/** A label on the left and its control on the right. `nested` marks a setting that belongs to the row above. */
export function PanelRow({ label, htmlFor, nested, children }: { label: string; htmlFor?: string; nested?: boolean; children: ReactNode }) {
  return (
    <div className="flex min-h-8 items-center justify-between gap-3">
      <label htmlFor={htmlFor} className={cn('min-w-min text-ui', nested ? 'pl-3 text-muted-foreground' : 'text-foreground')}>{label}</label>
      {children}
    </div>
  );
}

/** A label above a control that needs the full width. */
export function PanelField({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2 py-1.5">
      <span className="text-ui text-foreground">{label}</span>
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
  return (
    <div role="group" aria-label={label} className={cn('flex h-7 items-center p-[2px]', CONTROL_TRACK)}>
      <IconButton size="xs" aria-label={`Decrease ${label.toLowerCase()}`} disabled={lower === undefined} onClick={() => lower !== undefined && onChange(lower)}>
        <MinusIcon className="size-3" />
      </IconButton>
      <span className="min-w-11 text-center text-xs tabular-nums" aria-live="polite">{format(value)}</span>
      <IconButton size="xs" aria-label={`Increase ${label.toLowerCase()}`} disabled={higher === undefined} onClick={() => higher !== undefined && onChange(higher)}>
        <PlusIcon className="size-3" />
      </IconButton>
    </div>
  );
}

export function SettingGroup({ children }: { children: ReactNode }) {
  return <div className="surface-group px-3">{children}</div>
}

export function SettingRow({ title, hint, children, wide = false }: { title: string; hint?: string; children: ReactNode; wide?: boolean }) {
  return (
    <div className="flex min-h-8 flex-wrap items-center justify-between gap-x-3 gap-y-1 py-1">
      <div className="min-w-32 flex-1">
        <p className="text-ui">{title}</p>
        {hint ? <p className="mt-0.5 text-xs leading-snug text-muted-foreground" aria-live="polite">{hint}</p> : null}
      </div>
      <div className={cn("ml-auto max-w-full", wide ? "w-auto" : "w-44 flex justify-end")}>{children}</div>
    </div>
  )
}
