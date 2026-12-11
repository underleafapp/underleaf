import type { ReactNode } from "react"

import { cn } from "@/lib/utils"

/** The recessed track compact controls sit in: a faint ink tint, no border. */
export const CONTROL_TRACK = "rounded-full bg-secondary"
/** A raised key inside a track, for the selected segment. */
const CONTROL_KEY = "bg-background text-foreground shadow-xs ring-1 ring-line dark:bg-white/12"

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
              "min-w-0 flex-1 cursor-pointer truncate rounded-full px-1.5 text-xs transition-[color,background-color,box-shadow] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40",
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

