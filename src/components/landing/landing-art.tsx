import { cn } from "@/lib/utils"

/** Shared drawing primitives for the landing page artwork. Everything is
 * built from theme tokens so it reads in light and dark mode. */

/** A collaborator's caret with a name flag, as drawn in the live editor. */
export function Caret({ name, className, colorClassName }: { name: string; className?: string; colorClassName: string }) {
  return (
    <span className={cn("relative inline-block h-[1.1em] w-[2px] align-text-bottom", colorClassName, className)} aria-hidden>
      <span className={cn("absolute -top-4 left-0 whitespace-nowrap rounded-[4px] rounded-bl-none px-1.5 py-px font-sans text-[9px] font-semibold not-italic leading-tight text-white", colorClassName)}>
        {name}
      </span>
    </span>
  )
}

/** Placeholder text lines; widths are percentages. */
export function TextLines({ widths, tone = "ui", className }: { widths: number[]; tone?: "ui" | "paper"; className?: string }) {
  return (
    <div className={cn("space-y-[5px]", className)} aria-hidden>
      {widths.map((width, index) => (
        <div
          key={index}
          className={cn("rounded-full", tone === "paper" ? "h-[3px] bg-neutral-300" : "h-1.5 bg-foreground/12")}
          style={{ width: `${width}%` }}
        />
      ))}
    </div>
  )
}
