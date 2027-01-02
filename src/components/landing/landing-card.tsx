import type { ReactNode } from "react"
import { Reveal } from "@/components/landing/motion"
import { cn } from "@/lib/utils"

/** The label colors: one per part of the app, used for the pill on each card and the words in the headline. */
export const TONES = {
  orange: { pill: "bg-[#fdebdc] text-[#b4531c]", ink: "text-[#d96a2b]", tile: "bg-[#e8772f]" },
  violet: { pill: "bg-[#ece8fb] text-[#5b48c2]", ink: "text-[#6b58d3]", tile: "bg-[#7b68e0]" },
  sky: { pill: "bg-[#e0f0fb] text-[#1f6fa8]", ink: "text-[#2f86c4]", tile: "bg-[#3b95d6]" },
  green: { pill: "bg-[#e1f4e8] text-[#23784a]", ink: "text-[#2f8f5b]", tile: "bg-[#35a066]" },
  amber: { pill: "bg-[#fbf0d4] text-[#8a6210]", ink: "text-[#b07d12]", tile: "bg-[#e0a524]" },
  rose: { pill: "bg-[#fbe4ec] text-[#b03565]", ink: "text-[#c9457a]", tile: "bg-[#d9578a]" },
  teal: { pill: "bg-[#ddf3f1] text-[#16756c]", ink: "text-[#1f8a80]", tile: "bg-[#27a196]" },
} as const

export type Tone = keyof typeof TONES

/** A small tinted label, in sentence case. */
export function Label({ tone, children }: { tone: Tone; children: ReactNode }) {
  return <span className={cn("inline-flex h-6 items-center rounded-md px-2 text-xs font-medium", TONES[tone].pill)}>{children}</span>
}

interface CardProps {
  label: string
  tone: Tone
  title: ReactNode
  children: ReactNode
  /** The picture, set in a soft tray at the foot or side of the card. */
  art?: ReactNode
  layout?: "stack" | "row"
  className?: string
  artClassName?: string
}

/** One card of the feature grid: label, title and a line of text, then its picture. */
export function LandingCard({ label, tone, title, children, art, layout = "stack", className, artClassName }: CardProps) {
  const row = layout === "row"
  return (
    <Reveal
      className={cn(
        "flex min-w-0 flex-col overflow-hidden rounded-[24px] bg-white shadow-[0_0_0_1px_rgb(15_15_25/0.06),0_1px_2px_rgb(15_15_25/0.04)]",
        row && "md:grid md:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] md:items-center",
        className,
      )}
    >
      <div className={cn("px-6 pt-6 md:px-8 md:pt-8", row && "md:py-10 md:pr-6 md:pl-10")}>
        <Label tone={tone}>{label}</Label>
        <h3 className="mt-3 font-display text-[1.65rem] leading-tight font-normal tracking-[-0.01em] text-foreground text-balance md:text-[1.85rem]">{title}</h3>
        <p className="mt-2 max-w-lg text-[15px] leading-relaxed text-muted-foreground text-pretty">{children}</p>
      </div>
      {art && (
        <div
          className={cn(
            "mx-2.5 mt-6 mb-2.5 flex flex-1 items-center justify-center overflow-hidden rounded-[18px] bg-[oklch(0.972_0.004_80)] p-6 md:p-10",
            row && "md:my-2.5 md:mr-2.5 md:ml-0 md:self-stretch",
            artClassName,
          )}
        >
          {art}
        </div>
      )}
    </Reveal>
  )
}

/** A section heading set left, like the first line of a chapter. */
export function SectionTitle({ title, children, id }: { title: ReactNode; children?: ReactNode; id?: string }) {
  return (
    <Reveal className="w-full">
      <h2 id={id} className="max-w-4xl font-display text-[clamp(2.25rem,4.6vw,3.75rem)] leading-[1.06] font-normal tracking-[-0.02em] text-foreground text-balance">
        {title}
      </h2>
      {children && (
        <p className="mt-4 max-w-2xl text-lg leading-relaxed text-muted-foreground text-balance">
          {children}
        </p>
      )}
    </Reveal>
  )
}
