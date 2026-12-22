import {
  BracketsCurlyIcon,
  FileCodeIcon,
  FileTextIcon,
  TextTIcon,
  BooksIcon,
  FilePdfIcon,
  LeafIcon,
  ShieldIcon,
  UploadSimpleIcon,
} from "@underleaf/document-export/product-icons"
import type { CSSProperties, ElementType } from "react"
import { Reveal } from "@/components/landing/motion"
import { cn } from "@/lib/utils"

const INPUTS = [
  { icon: FileCodeIcon, label: "Markdown" },
  { icon: FileTextIcon, label: "Word" },
  { icon: UploadSimpleIcon, label: "Images" },
  { icon: BooksIcon, label: "BibTeX" },
  { icon: LeafIcon, label: "Underleaf file" },
]

const OUTPUTS = [
  { icon: FilePdfIcon, label: "PDF" },
  { icon: FileTextIcon, label: "Word" },
  { icon: FileCodeIcon, label: "Markdown" },
  { icon: BracketsCurlyIcon, label: "HTML" },
  { icon: TextTIcon, label: "Plain text" },
  { icon: LeafIcon, label: "Underleaf file" },
]

const ROW = 40
const ROWS = Math.max(INPUTS.length, OUTPUTS.length)
const HEIGHT = ROW * ROWS

/** Curves from each row into the page in the middle (or out of it). Rows sit at the bottom of the column. */
function Wires({ side, count }: { side: "in" | "out"; count: number }) {
  const middle = HEIGHT / 2
  return (
    <svg viewBox={`0 0 96 ${HEIGHT}`} style={{ height: HEIGHT }} className="hidden w-24 md:block" fill="none" aria-hidden>
      {Array.from({ length: count }, (_, index) => {
        const y = ROW / 2 + (ROWS - count + index) * ROW
        const d = side === "in" ? `M0 ${y} C48 ${y} 48 ${middle} 96 ${middle}` : `M0 ${middle} C48 ${middle} 48 ${y} 96 ${y}`
        return (
          <g key={index}>
            <path d={d} stroke="currentColor" strokeOpacity="0.14" strokeWidth="1.25" />
            <path d={d} pathLength={1} stroke="#d96a2b" strokeWidth="1.5" strokeLinecap="round" className="landing-flow" style={{ "--flow-delay": `${index * 0.35 + (side === "out" ? 0.9 : 0)}s` } as CSSProperties} />
          </g>
        )
      })}
    </svg>
  )
}

function Formats({ items, align }: { items: ReadonlyArray<{ icon: ElementType; label: string }>; align: "left" | "right" }) {
  return (
    <div className={cn("flex flex-col", align === "right" ? "md:items-end" : "md:items-start")}>
      {items.map((item) => (
        <div key={item.label} className={cn("flex h-10 items-center gap-2.5 text-sm text-foreground/85", align === "right" && "md:flex-row-reverse")}>
          <item.icon className="size-4 text-foreground/50" />
          {item.label}
        </div>
      ))}
    </div>
  )
}

/** Files come in on the left, pass through the page, and leave on the right. */
export function ImportExport() {
  return (
    <div className="w-full" aria-label="Import and export in Underleaf">
      <Reveal className="mx-auto grid max-w-3xl grid-cols-2 gap-6 md:grid-cols-[1fr_auto_auto_auto_1fr] md:items-end md:gap-0">
        <div className="md:pr-2">
          <p className="mb-1 text-xs font-semibold text-muted-foreground md:text-right">Bring in</p>
          <Formats items={INPUTS} align="right" />
        </div>
        <Wires side="in" count={INPUTS.length} />
        <div className="hidden items-center md:flex" style={{ height: HEIGHT }}>
          <img src="/underleaf-app-icon.svg?v=2" alt="Underleaf" className="size-16 drop-shadow-[0_8px_16px_rgb(0_0_0/0.10)]" />
        </div>
        <Wires side="out" count={OUTPUTS.length} />
        <div className="md:pl-2">
          <p className="mb-1 text-xs font-semibold text-muted-foreground">Take out</p>
          <Formats items={OUTPUTS} align="left" />
        </div>
      </Reveal>
      <Reveal className="mx-auto mt-8 flex max-w-xl items-start justify-center gap-3 text-center text-sm text-muted-foreground">
        <ShieldIcon className="mt-0.5 size-5 shrink-0 text-foreground/60" />
        <p className="text-left"><span className="font-medium text-foreground">Private where it matters.</span> Imports and exports, PDF included, happen on your own computer, so your writing never has to leave it.</p>
      </Reveal>
    </div>
  )
}
