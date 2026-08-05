import { useState } from "react"
import { WarningCircleIcon, WarningIcon, InfoIcon, CopyIcon, CheckIcon, CaretDownIcon, CaretRightIcon } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { toast } from "sonner"
import { useCopyToClipboard } from "usehooks-ts"
import { cn } from "@/lib/utils"
import { useCompileStore } from "@/lib/compile-store"

const severityConfig: Record<string, { icon: typeof WarningCircleIcon; class: string; label: string }> = {
  error: { icon: WarningCircleIcon, class: "text-destructive bg-destructive/10 border-destructive/20", label: "Error" },
  warning: { icon: WarningIcon, class: "text-amber-500 bg-amber-500/10 border-amber-500/20", label: "Warning" },
  info: { icon: InfoIcon, class: "text-sky-500 bg-sky-500/10 border-sky-500/20", label: "Info" },
}

const UNKNOWN_SEVERITY_CONFIG = { icon: InfoIcon, class: "text-muted-foreground bg-muted/50 border-muted", label: "Unknown" }

export function CompileLogs() {
  const diagnostics = useCompileStore((s) => s.compileDiagnostics)
  const elapsedMs = useCompileStore((s) => s.compileElapsedMs)
  const [filter, setFilter] = useState<"all" | "error" | "warning" | "info">("all")
  const [expanded, setExpanded] = useState<Set<number>>(new Set())
  const [copied, setCopied] = useState(false)
  const [, copy] = useCopyToClipboard()

  const filtered = (() => {
    if (filter === "all") return diagnostics
    return diagnostics.filter((d) => d.severity === filter)
  })()

  const toggleExpand = (idx: number) => {
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(idx)) next.delete(idx)
      else next.add(idx)
      return next
    })
  }

  const handleCopyAll = async () => {
    const text = diagnostics
      .map((d) => `[${d.severity.toUpperCase()}] ${d.message}${d.range ? ` (${d.range})` : ""}${d.package && d.package !== "none" ? ` [${d.package}]` : ""}`)
      .join("\n")
    const ok = await copy(text)
    if (!ok) {
      toast.error("Failed to copy logs")
      return
    }
    setCopied(true)
    toast.success("Copied compilation logs")
    setTimeout(() => setCopied(false), 2000)
  }

  const counts = (() => {
    const errors = diagnostics.filter((d) => d.severity === "error").length
    const warnings = diagnostics.filter((d) => d.severity === "warning").length
    const info = diagnostics.filter((d) => d.severity === "info").length
    return { errors, warnings, info }
  })()

  if (diagnostics.length === 0) {
    return (
      <div className="flex-1 flex items-center justify-center text-muted-foreground p-6">
        <div className="flex flex-col items-center gap-2 text-center">
          <InfoIcon className="size-6 opacity-40" />
          <p className="text-sm">No compilation logs</p>
          <p className="text-xs text-muted-foreground/60">Compiled in {elapsedMs}ms</p>
        </div>
      </div>
    )
  }

  return (
    <div className="flex-1 flex flex-col min-h-0">
      <div className="flex items-center gap-1.5 px-3 py-2 border-b shrink-0">
        {(["all", "error", "warning", "info"] as const).map((f) => {
          const count = f === "all" ? diagnostics.length : counts[f as keyof typeof counts]
          return (
            <button type="button"
              key={f}
              onClick={() => setFilter(f)}
              className={cn(
                "text-xs px-2 py-0.5 rounded-md transition-colors",
                filter === f
                  ? "bg-muted text-foreground font-medium"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {f === "all" ? "All" : f.charAt(0).toUpperCase() + f.slice(1)}
              {" "}
              <span className="opacity-60">{count}</span>
            </button>
          )
        })}
        <div className="flex-1" />
        <span className="text-xs text-muted-foreground/60 mr-2">{elapsedMs}ms</span>
        <Button variant="ghost" size="icon-xs" onClick={handleCopyAll} title="Copy all logs">
          {copied ? <CheckIcon className="size-3 text-emerald-500" /> : <CopyIcon className="size-3" />}
        </Button>
      </div>

      <div className="flex-1 overflow-y-auto p-2 space-y-1">
        {filtered.map((d, idx) => {
          const cfg = severityConfig[d.severity] ?? UNKNOWN_SEVERITY_CONFIG
          const Icon = cfg.icon
          const isExpanded = expanded.has(idx)
          const isLong = d.message.length > 120

          return (
            <div
              key={idx}
              className={cn(
                "rounded-md border text-xs",
                cfg.class,
              )}
            >
              <button type="button"
                onClick={() => isLong && toggleExpand(idx)}
                className={cn(
                  "flex items-start gap-2 w-full text-left p-2.5",
                  isLong && "cursor-pointer",
                )}
              >
                {isLong && (
                  <span className="mt-0.5 shrink-0 text-muted-foreground">
                    {isExpanded ? <CaretDownIcon className="size-3" /> : <CaretRightIcon className="size-3" />}
                  </span>
                )}
                <Icon className="size-4 shrink-0 mt-0.5" />
                <div className="flex-1 min-w-0">
                  <span className="font-semibold">{cfg.label}</span>
                  {d.package && d.package !== "none" && (
                    <span className="ml-1.5 opacity-70">[{d.package}]</span>
                  )}
                  <span className={cn("block mt-0.5 leading-relaxed", !isLong && "whitespace-pre-wrap")}>
                    {isLong && !isExpanded ? d.message.slice(0, 120) + "..." : d.message}
                  </span>
                  {d.range && (
                    <span className="block mt-1 opacity-60 font-mono text-[10px]">{d.range}</span>
                  )}
                </div>
              </button>
            </div>
          )
        })}
      </div>
    </div>
  )
}
