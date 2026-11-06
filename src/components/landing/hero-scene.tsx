import { ArrowCounterClockwiseIcon, CheckIcon } from "@phosphor-icons/react"
import { cn } from "@/lib/utils"
import { Caret, LineChartArt, TextLines, WindowFrame } from "@/components/landing/landing-art"

const OUTLINE = [
  { label: "Front matter", depth: 0 },
  { label: "1  Introduction", depth: 0 },
  { label: "2  Method", depth: 0, active: true },
  { label: "2.1  Setup", depth: 1 },
  { label: "Theorem 1", depth: 1 },
  { label: "Figure 2", depth: 1 },
  { label: "3  Results", depth: 0 },
  { label: "References", depth: 0 },
]

function EditorWindow() {
  return (
    <WindowFrame title="Sorting under noise · Underleaf" className="relative z-10">
      <div className="grid grid-cols-[150px_1fr] lg:grid-cols-[170px_1fr] min-h-[380px] lg:min-h-[440px]">
        <aside className="hidden sm:block border-r border-border/60 bg-muted/30 p-3 text-[11px]">
          <p className="px-2 pb-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground/70">Outline</p>
          <ul className="space-y-0.5">
            {OUTLINE.map((item) => (
              <li
                key={item.label}
                className={cn(
                  "rounded-md px-2 py-1 text-muted-foreground",
                  item.depth === 1 && "pl-5",
                  item.active && "bg-background text-foreground shadow-sm ring-1 ring-border/60",
                )}
              >
                {item.label}
              </li>
            ))}
          </ul>
        </aside>

        <div className="relative col-span-2 sm:col-span-1 px-5 py-5 sm:px-8 sm:py-7 text-left">
          <div className="flex items-center justify-between gap-3">
            <p className="font-display text-xl sm:text-2xl text-foreground">2&ensp;Method</p>
            <div className="flex items-center gap-1.5">
              <div className="flex -space-x-1.5">
                <span className="grid size-5 place-items-center rounded-full bg-sky-500 text-[9px] font-semibold text-white ring-2 ring-background">M</span>
                <span className="grid size-5 place-items-center rounded-full bg-[oklch(0.62_0.15_45)] text-[9px] font-semibold text-white ring-2 ring-background">C</span>
              </div>
              <span className="hidden md:inline text-[10px] font-medium text-muted-foreground">2 editing</span>
            </div>
          </div>

          <p className="mt-4 text-[12px] sm:text-[13px] leading-[2.1] text-foreground/80">
            We sort <span className="font-serif italic">n</span> keys whose comparisons fail with probability{" "}
            <span className="font-serif italic">p</span>, following the model of{" "}
            <span className="rounded bg-muted px-1 py-px text-[11px] font-medium text-foreground">[3]</span>. The
            expected cost is bounded in{" "}
            <span className="rounded bg-muted px-1 py-px text-[11px] font-medium text-foreground">Theorem 1</span>
            <Caret name="Claude" className="ml-0.5" colorClassName="bg-[oklch(0.62_0.15_45)]" />
          </p>

          <div className="mt-4 rounded-lg border-l-2 border-foreground/50 bg-muted/40 px-3 py-2.5 text-[12px] leading-relaxed">
            <span className="font-semibold">Theorem 1.</span>{" "}
            <span className="italic text-foreground/80">For every </span>
            <span className="font-serif italic">p &lt; ½</span>
            <span className="italic text-foreground/80">, the expected number of comparisons is</span>
            <p className="mt-1.5 text-center font-serif text-[14px] text-foreground">
              𝔼[<span className="italic">C</span>] = <span className="italic">O</span>(<span className="italic">n</span> log <span className="italic">n</span> / (1 − 2<span className="italic">p</span>)²)
            </p>
          </div>

          <div className="mt-4 grid grid-cols-1 md:grid-cols-[1.3fr_1fr] gap-4 items-end">
            <figure className="rounded-lg border border-border/60 bg-background/80 p-3">
              <LineChartArt className="h-28 w-full" />
              <figcaption className="mt-1.5 text-[10px] text-muted-foreground">
                <span className="font-semibold text-foreground/80">Figure 2.</span> Comparisons per key as noise grows.
              </figcaption>
            </figure>
            <div className="hidden md:block space-y-2 pb-2">
              <TextLines widths={[100, 92, 96, 70]} />
              <p className="flex items-center gap-1 pt-4 text-[11px] text-foreground/80">
                <span className="rounded bg-muted px-1 py-px text-[10px] font-medium">Figure 2</span> shows the gap
                <Caret name="Maya" className="ml-0.5" colorClassName="bg-sky-500" />
              </p>
            </div>
          </div>
        </div>
      </div>
    </WindowFrame>
  )
}

function TerminalWindow({ className }: { className?: string }) {
  return (
    <div className={cn("w-[300px] lg:w-[340px] rounded-xl border border-white/10 bg-[oklch(0.17_0_0)] text-left font-mono text-[10.5px] leading-[1.7] text-white/70 shadow-2xl shadow-black/30", className)}>
      <div className="flex items-center gap-1.5 border-b border-white/10 px-3 py-2">
        <span className="size-2 rounded-full bg-white/20" />
        <span className="size-2 rounded-full bg-white/20" />
        <span className="size-2 rounded-full bg-white/20" />
        <span className="ml-2 text-[10px] text-white/40">~/papers</span>
      </div>
      <div className="px-3.5 py-3">
        <p><span className="text-white/40">$</span> <span className="text-white">underleaf connect claude</span></p>
        <p className="text-emerald-300/90">✓ MCP server and skill installed</p>
        <p className="mt-1.5"><span className="text-white/40">$</span> <span className="text-white">underleaf render --watch</span></p>
        <p>  watching <span className="text-white">noisy-sort.underleaf</span></p>
        <p className="text-emerald-300/90">✓ noisy-sort.pdf · 6 pages · 0.8s</p>
        <p className="text-white/40">  0 broken refs · 0 unknown citations</p>
      </div>
    </div>
  )
}

function PdfPage({ className }: { className?: string }) {
  return (
    <div className={cn("w-[220px] lg:w-[250px] aspect-[1/1.32] rounded-sm bg-white p-5 text-left shadow-2xl shadow-black/20 ring-1 ring-black/5 dark:bg-[oklch(0.96_0_0)]", className)}>
      <p className="text-center font-display text-[13px] leading-tight text-neutral-900">Sorting under noise</p>
      <p className="mt-1 text-center text-[6.5px] text-neutral-500">M. Okafor · J. Lindqvist</p>
      <div className="mt-3 space-y-1">
        <p className="text-[6px] font-semibold uppercase tracking-wider text-neutral-700">Abstract</p>
        <TextLines widths={[100, 96, 88]} tone="paper" />
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2.5">
        <div className="space-y-1">
          <p className="text-[6.5px] font-semibold text-neutral-800">1 Introduction</p>
          <TextLines widths={[100, 94, 98, 80, 100, 90]} tone="paper" />
        </div>
        <div className="space-y-1">
          <p className="text-[6.5px] font-semibold text-neutral-800">2 Method</p>
          <TextLines widths={[100, 92, 60]} tone="paper" />
          <p className="py-0.5 text-center font-serif text-[7px] text-neutral-800">𝔼[C] = O(n log n)</p>
          <TextLines widths={[96, 100]} tone="paper" />
        </div>
      </div>
      <div className="mt-2.5 rounded-sm border border-neutral-200 p-1.5">
        <LineChartArt className="h-12 w-full text-neutral-800" />
      </div>
      <div className="mt-1.5">
        <TextLines widths={[100, 85]} tone="paper" />
      </div>
    </div>
  )
}

const HIGHLIGHTS = [
  "Visual canvas",
  "Agent-native CLI & MCP",
  "Live typeset preview",
  "Live co-editing",
  "Version history",
]

export function HeroScene() {
  return (
    <div className="relative w-full max-w-6xl -mt-28 md:-mt-48 z-10 px-4 sm:px-6 pb-10 md:pb-16" aria-label="Underleaf editor, terminal and PDF preview working on the same paper" role="img">
      <div className="relative mx-auto max-w-4xl pt-4 md:pb-20">
        <EditorWindow />

        <TerminalWindow className="hidden md:block absolute -left-16 lg:-left-28 bottom-0 z-20 -rotate-[1.5deg]" />
        <PdfPage className="hidden md:block absolute -right-16 lg:-right-40 top-14 z-0 rotate-[3deg]" />

        <div className="hidden md:flex absolute right-10 lg:right-4 bottom-6 z-20 items-center gap-2 rounded-full border border-border/70 bg-background/95 px-3 py-1.5 text-[11px] font-medium text-foreground shadow-lg backdrop-blur">
          <ArrowCounterClockwiseIcon className="size-3.5 text-muted-foreground" />
          Restored version from 2:14 pm
          <CheckIcon className="size-3.5 text-emerald-600" weight="bold" />
        </div>
      </div>

      <div className="relative mt-6 md:mt-2 flex flex-wrap items-center justify-center gap-2 px-4">
        {HIGHLIGHTS.map((label) => (
          <span key={label} className="rounded-full border border-border/70 bg-background/90 px-3 py-1.5 text-[11px] font-medium text-muted-foreground shadow-sm backdrop-blur">
            {label}
          </span>
        ))}
      </div>
    </div>
  )
}
