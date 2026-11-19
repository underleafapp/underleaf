import type { ReactNode } from 'react';
import { MinusIcon, PlusIcon } from '@phosphor-icons/react';

import { cn } from '@/lib/utils';

/** The recessed track every compact control sits in: a faint tint, no border. */
export const CONTROL_TRACK = 'rounded-lg bg-foreground/[0.045] dark:bg-white/[0.06]';
/** A raised key inside a track, for the selected segment. */
const CONTROL_KEY = 'bg-background text-foreground shadow-xs ring-1 ring-black/[0.04] dark:bg-white/[0.12] dark:ring-white/[0.06]';

/** A titled group in the page panel; groups after the first sit under a hairline. */
export function PanelSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="relative px-3 pt-3 pb-3.5 before:absolute before:inset-x-4 before:top-0 before:h-px before:bg-border/50 first:before:hidden">
      <h3 className="mb-2 px-1 font-medium text-[11.5px] text-muted-foreground">{title}</h3>
      <div className="flex flex-col gap-1">{children}</div>
    </section>
  );
}

/** A label on the left and its control on the right. `nested` marks a setting that belongs to the row above. */
export function PanelRow({ label, htmlFor, nested, children }: { label: string; htmlFor?: string; nested?: boolean; children: ReactNode }) {
  return (
    <div className="flex min-h-8 items-center justify-between gap-3 px-1">
      <label htmlFor={htmlFor} className={cn('shrink-0 text-[12.5px]', nested ? 'pl-3 text-muted-foreground' : 'text-foreground/85')}>{label}</label>
      {children}
    </div>
  );
}

/** A label above a control that needs the full width. */
export function PanelField({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5 px-1 pt-1 pb-1.5">
      <span className="text-[12.5px] text-foreground/85">{label}</span>
      {children}
    </div>
  );
}

export interface SegmentOption<T extends string> {
  value: T;
  label: ReactNode;
  title?: string;
}

/** A row of mutually exclusive choices, the selected one raised like a key. */
export function Segmented<T extends string>({ label, value, options, onChange, className }: {
  label: string;
  value: T | undefined;
  options: readonly SegmentOption<T>[];
  onChange: (value: T) => void;
  className?: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className={cn('flex h-7 w-full gap-px p-[2px]', CONTROL_TRACK, className)}>
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={selected}
            title={option.title}
            onClick={() => onChange(option.value)}
            className={cn(
              'min-w-0 flex-1 cursor-pointer truncate rounded-[6px] px-1.5 text-[11.5px] transition-[color,background-color,box-shadow] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40',
              selected ? cn(CONTROL_KEY, 'font-medium') : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {option.label}
          </button>
        );
      })}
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
  const button = 'flex h-full w-6 cursor-pointer items-center justify-center rounded-[6px] text-muted-foreground transition-colors hover:bg-background hover:text-foreground disabled:cursor-default disabled:opacity-30 disabled:hover:bg-transparent dark:hover:bg-white/10';
  return (
    <div role="group" aria-label={label} className={cn('flex h-7 items-center p-[2px]', CONTROL_TRACK)}>
      <button type="button" aria-label={`Decrease ${label.toLowerCase()}`} className={button} disabled={lower === undefined} onClick={() => lower !== undefined && onChange(lower)}>
        <MinusIcon className="size-3" />
      </button>
      <span className="min-w-11 text-center text-[11.5px] tabular-nums" aria-live="polite">{format(value)}</span>
      <button type="button" aria-label={`Increase ${label.toLowerCase()}`} className={button} disabled={higher === undefined} onClick={() => higher !== undefined && onChange(higher)}>
        <PlusIcon className="size-3" />
      </button>
    </div>
  );
}

/** A compact on/off switch sized to the panel's 28px controls. */
export function PanelSwitch({ id, checked, onCheckedChange }: { id?: string; checked: boolean; onCheckedChange: (checked: boolean) => void }) {
  return (
    <button
      type="button"
      id={id}
      role="switch"
      aria-checked={checked}
      onClick={() => onCheckedChange(!checked)}
      className={cn(
        'relative inline-flex h-[18px] w-[30px] shrink-0 cursor-pointer items-center rounded-full p-[2px] transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40',
        checked ? 'bg-foreground' : 'bg-foreground/[0.12] dark:bg-white/[0.14]',
      )}
    >
      <span
        className={cn(
          'block size-[14px] rounded-full bg-background shadow-[0_1px_2px_rgb(0_0_0/0.18)] transition-transform duration-200 ease-[cubic-bezier(0.2,0,0,1)] dark:bg-white',
          checked ? 'translate-x-3' : 'translate-x-0',
          checked && 'dark:bg-neutral-900',
        )}
      />
    </button>
  );
}
