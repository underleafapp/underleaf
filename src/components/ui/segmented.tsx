import type { ReactNode } from "react"

import { cn } from "@/lib/utils"

/** The recessed track compact controls sit in: a faint ink tint, no border. */
export const CONTROL_TRACK = "rounded-md bg-secondary"
/** A raised key inside a track, for the selected segment. */
export const CONTROL_KEY = "rounded-key bg-card text-foreground shadow-xs ring-1 ring-line dark:bg-fill-pressed"

export interface SegmentOption<T extends string> {
  value: T;
  label: ReactNode;
  title?: string;
}

/** A row of mutually exclusive choices, the selected one raised like a key. 28px tall. */
export function Segmented<T extends string>({ label, value, options, onChange, className }: {
  label: string;
  value: T | undefined;
  options: readonly SegmentOption<T>[];
  onChange: (value: T) => void;
  className?: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className={cn("flex h-7 w-full gap-px p-[2px]", CONTROL_TRACK, className)}>
      {options.map((option, index) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={selected}
            title={option.title}
            tabIndex={selected || (index === 0 && !options.some(item => item.value === value)) ? 0 : -1}
            onKeyDown={(event) => {
              const next = event.key === 'Home' ? 0 : event.key === 'End' ? options.length - 1
                : ['ArrowRight', 'ArrowDown'].includes(event.key) ? (index + 1) % options.length
                : ['ArrowLeft', 'ArrowUp'].includes(event.key) ? (index + options.length - 1) % options.length : -1
              if (next < 0) return
              event.preventDefault()
              event.currentTarget.parentElement?.querySelectorAll('button')[next]?.focus()
              onChange(options[next].value)
            }}
            onClick={() => onChange(option.value)}
            className={cn(
              "min-w-0 flex-1 cursor-default truncate rounded-key px-1.5 text-xs transition-[color,background-color,box-shadow] duration-150 ui-focus motion-reduce:transition-none",
              selected ? cn(CONTROL_KEY, "font-medium") : "text-muted-foreground hover:text-foreground",
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

