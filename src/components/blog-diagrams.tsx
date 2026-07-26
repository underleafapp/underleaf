import {
  CubeIcon,
  FileTextIcon,
  CodeSimpleIcon,
  ImageIcon,
  CalculatorIcon,
  ChartBarHorizontalIcon,
  TableIcon,
  StackSimpleIcon,
  ArrowRightIcon,
  DatabaseIcon,
  GlobeIcon,
} from "@phosphor-icons/react"
import { cn } from "@/lib/utils"
import { Badge } from "@/components/ui/badge"

const BLOCKS = [
  { icon: CubeIcon, label: "Cover", color: "text-amber-500" },
  { icon: FileTextIcon, label: "Section", color: "text-blue-500" },
  { icon: CodeSimpleIcon, label: "Code", color: "text-green-500" },
  { icon: ImageIcon, label: "Image", color: "text-purple-500" },
  { icon: CalculatorIcon, label: "Math", color: "text-red-500" },
  { icon: ChartBarHorizontalIcon, label: "Chart", color: "text-cyan-500" },
  { icon: TableIcon, label: "Table", color: "text-orange-500" },
  { icon: StackSimpleIcon, label: "TOC", color: "text-pink-500" },
]

export function BlockModelDiagram() {
  return (
    <div className="my-8 rounded-xl border bg-muted/20 p-6">
      <div className="flex items-center gap-4 md:gap-8 flex-col md:flex-row">
        <div className="flex-1 space-y-2">
          <p className="text-xs text-muted-foreground font-medium mb-3 text-center md:text-left">
            Blocks
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {BLOCKS.map((block) => {
              const Icon = block.icon
              return (
                <div
                  key={block.label}
                  className="flex items-center gap-1.5 rounded-lg border bg-card px-2.5 py-2 text-xs"
                >
                  <Icon className={cn("size-3.5 shrink-0", block.color)} />
                  <span className="text-foreground/80">{block.label}</span>
                </div>
              )
            })}
          </div>
        </div>

        <div className="hidden md:flex items-center shrink-0">
          <ArrowRightIcon className="size-5 text-muted-foreground/40" />
        </div>

        <div className="flex-1">
          <p className="text-xs text-muted-foreground font-medium mb-3 text-center md:text-left">
            Compiled Document
          </p>
          <div className="rounded-lg border bg-card p-4 space-y-2 shadow-xs">
            <div className="h-1.5 w-16 rounded bg-foreground/60" />
            <div className="h-2.5 w-40 rounded bg-foreground/40" />
            <div className="h-px w-full bg-border/60" />
            <div className="space-y-1">
              <div className="h-2 w-full rounded bg-foreground/15" />
              <div className="h-2 w-3/4 rounded bg-foreground/10" />
              <div className="h-2 w-5/6 rounded bg-foreground/15" />
            </div>
            <div className="flex gap-1">
              <Badge variant="secondary" className="text-[0.55rem] px-1.5 py-0">
                PDF
              </Badge>
              <Badge variant="outline" className="text-[0.55rem] px-1.5 py-0">
                Typst
              </Badge>
            </div>
          </div>
        </div>
      </div>
      <p className="text-xs text-muted-foreground/60 text-center mt-4">
        Blocks are independent units that compose into a structured PDF document
      </p>
    </div>
  )
}

export function CompilePipelineDiagram() {
  return (
    <div className="my-8 rounded-xl border bg-muted/20 p-6">
      <div className="grid grid-cols-1 md:grid-cols-5 gap-3 items-center">
        <div className="md:col-span-2">
          <p className="text-xs text-muted-foreground font-medium mb-2 text-center">
            Your Blocks
          </p>
          <div className="rounded-lg border bg-card p-3 space-y-1.5 shadow-xs">
            <div className="h-2 w-24 rounded bg-foreground/30" />
            <div className="h-2 w-full rounded bg-foreground/15" />
            <div className="h-2 w-4/5 rounded bg-foreground/10" />
            <div className="h-px bg-border/40" />
            <div className="flex items-center gap-1 text-[0.6rem] text-muted-foreground font-mono">
              <FileTextIcon className="size-2.5" />
              <span>render.ts</span>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-center">
          <ArrowRightIcon className="size-4 text-muted-foreground/30" />
        </div>

        <div className="md:col-span-2">
          <p className="text-xs text-muted-foreground font-medium mb-2 text-center">
            Typst Source
          </p>
          <div className="rounded-lg border bg-card p-3 space-y-1 shadow-xs font-mono text-[0.6rem]">
            <div className="text-purple-500">#let</div>
            <div className="text-blue-500">= Introduction</div>
            <div className="text-foreground/70">This is a paragraph</div>
            <div className="text-green-500">```python</div>
            <div className="text-foreground/50">print("hello")</div>
          </div>
        </div>
      </div>

      <div className="flex items-center justify-center my-3">
        <ArrowRightIcon className="size-4 text-muted-foreground/30" />
      </div>

      <div className="rounded-lg border-2 border-primary/20 bg-primary/[0.03] p-4">
        <p className="text-xs text-muted-foreground font-medium mb-2 text-center">
          Typst WASM Compiler (in-browser)
        </p>
        <div className="flex items-center justify-center gap-4 text-xs text-muted-foreground">
          <span className="flex items-center gap-1">
            <span className="size-2 rounded-full bg-green-500" />
            Compiles in ~300ms
          </span>
          <span className="flex items-center gap-1">
            <span className="size-2 rounded-full bg-amber-500" />
            30s timeout
          </span>
          <span className="flex items-center gap-1">
            <span className="size-2 rounded-full bg-blue-500" />
            No server needed
          </span>
        </div>
        <div className="mt-3 flex justify-center">
          <Badge className="text-xs gap-1">
            <span className="size-1.5 rounded-full bg-green-400" />
            PDF Output
          </Badge>
        </div>
      </div>
      <p className="text-xs text-muted-foreground/60 text-center mt-4">
        Blocks are rendered to Typst source, then compiled to PDF entirely in your browser via WebAssembly
      </p>
    </div>
  )
}

export function LocalFirstDiagram() {
  return (
    <div className="my-8 rounded-xl border bg-muted/20 p-6">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div>
          <p className="text-xs text-muted-foreground font-medium mb-3 text-center">
            Browser (IndexedDB)
          </p>
          <div className="rounded-lg border bg-card p-3 space-y-2 shadow-xs">
            <div className="flex items-center gap-2 rounded-md bg-primary/5 p-2 border border-primary/10">
              <DatabaseIcon className="size-3.5 text-primary shrink-0" />
              <div className="text-xs">
                <p className="font-medium text-foreground/80">drafts</p>
                <p className="text-[0.6rem] text-muted-foreground">Document data</p>
              </div>
            </div>
            <div className="flex items-center gap-2 rounded-md bg-amber-500/5 p-2 border border-amber-500/10">
              <DatabaseIcon className="size-3.5 text-amber-500 shrink-0" />
              <div className="text-xs">
                <p className="font-medium text-foreground/80">images</p>
                <p className="text-[0.6rem] text-muted-foreground">Uploaded files</p>
              </div>
            </div>
            <div className="flex items-center gap-2 rounded-md bg-blue-500/5 p-2 border border-blue-500/10">
              <DatabaseIcon className="size-3.5 text-blue-500 shrink-0" />
              <div className="text-xs">
                <p className="font-medium text-foreground/80">versions</p>
                <p className="text-[0.6rem] text-muted-foreground">Snapshot history</p>
              </div>
            </div>
          </div>
        </div>

        <div>
          <p className="text-xs text-muted-foreground font-medium mb-3 text-center">
            What Never Leaves
          </p>
          <div className="rounded-lg border bg-card p-3 space-y-2 shadow-xs">
            <div className="flex items-center gap-2 p-2 text-xs">
              <GlobeIcon className="size-3.5 text-muted-foreground/50 shrink-0" />
              <span className="text-muted-foreground/70 line-through">Cloud sync</span>
            </div>
            <div className="flex items-center gap-2 p-2 text-xs">
              <GlobeIcon className="size-3.5 text-muted-foreground/50 shrink-0" />
              <span className="text-muted-foreground/70 line-through">Telemetry</span>
            </div>
            <div className="flex items-center gap-2 p-2 text-xs">
              <GlobeIcon className="size-3.5 text-muted-foreground/50 shrink-0" />
              <span className="text-muted-foreground/70 line-through">Server uploads</span>
            </div>
            <div className="flex items-center gap-2 p-2 text-xs border-t border-border/40 pt-2 mt-1">
              <span className="size-1.5 rounded-full bg-green-500" />
              <span className="text-foreground/80 text-xs font-medium">100% offline by default</span>
            </div>
          </div>
        </div>
      </div>
      <p className="text-xs text-muted-foreground/60 text-center mt-4">
        Everything stays in your browser. Export only when you choose.
      </p>
    </div>
  )
}
