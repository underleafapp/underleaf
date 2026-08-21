import { lazy, Suspense, useEffect, useRef, useState } from "react"
import { renderMermaid } from "@/lib/mermaid"
import { compileEquationPreview } from "@/lib/typst"
import type { BarChartBlockData, MermaidTheme, TableBlockData } from "@/types/block"
import { cn } from "@/lib/utils"

const EquationPdfPreview = lazy(() => import("@/components/equation-pdf-preview").then((m) => ({ default: m.EquationPdfPreview })))

const MERMAID_PREVIEW_DEBOUNCE_MS = 400
const MATH_PREVIEW_DEBOUNCE_MS = 600
const CHART_DEFAULT_COLORS = ["#3B82F6", "#EF4444", "#22C55E", "#EAB308", "#A855F7"]
const TABLE_PREVIEW_MAX_ROWS = 8
const CODE_PREVIEW_COLLAPSED_LINES = 12

export function MermaidBlockPreview({ source, theme }: { source: string; theme?: MermaidTheme }) {
  const [svg, setSvg] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const seqRef = useRef(0)

  useEffect(() => {
    const seq = ++seqRef.current
    if (!source.trim()) {
      setSvg(null)
      setFailed(false)
      return
    }
    const timer = setTimeout(() => {
      renderMermaid(source, theme)
        .then((result) => {
          if (seqRef.current !== seq) return
          setSvg(result.svg)
          setFailed(false)
        })
        .catch(() => {
          if (seqRef.current !== seq) return
          setFailed(true)
        })
    }, MERMAID_PREVIEW_DEBOUNCE_MS)
    return () => clearTimeout(timer)
  }, [source, theme])

  if (svg) return <div className="svg-fit flex justify-center py-1" dangerouslySetInnerHTML={{ __html: svg }} />
  if (failed) {
    return <pre className="overflow-x-auto rounded-lg bg-muted/60 p-3 font-mono text-xs text-foreground/70"><code>{source}</code></pre>
  }
  return <div className="flex h-16 items-center justify-center rounded-lg bg-muted/30 text-[11px] text-muted-foreground">Rendering diagram…</div>
}

export function MathBlockPreview({ equation, isBlock }: { equation: string; isBlock?: boolean }) {
  const [pdfBytes, setPdfBytes] = useState<Uint8Array<ArrayBuffer> | null>(null)
  const [failed, setFailed] = useState(false)
  const seqRef = useRef(0)

  useEffect(() => {
    const seq = ++seqRef.current
    if (!equation.trim()) {
      setPdfBytes(null)
      setFailed(false)
      return
    }
    const timer = setTimeout(() => {
      compileEquationPreview(equation, isBlock ?? true)
        .then((bytes) => {
          if (seqRef.current !== seq) return
          setPdfBytes(bytes)
          setFailed(false)
        })
        .catch(() => {
          if (seqRef.current !== seq) return
          setFailed(true)
        })
    }, MATH_PREVIEW_DEBOUNCE_MS)
    return () => clearTimeout(timer)
  }, [equation, isBlock])

  if (failed || !pdfBytes) {
    return <p className="whitespace-pre-wrap font-mono text-sm text-foreground/75">{equation}</p>
  }
  return (
    <Suspense fallback={<p className="font-mono text-sm text-foreground/75">{equation}</p>}>
      <EquationPdfPreview pdfBytes={pdfBytes} width={480} />
    </Suspense>
  )
}

export function BarChartBlockPreview({ data }: { data: BarChartBlockData }) {
  const labels = Array.isArray(data.labels) ? data.labels : []
  const datasets = Array.isArray(data.datasets) ? data.datasets : []
  const colors = data.colors?.length ? data.colors : CHART_DEFAULT_COLORS
  const values = datasets.flatMap((dataset) => (Array.isArray(dataset.data) ? dataset.data : []))
  if (!labels.length && !values.length) return null
  const max = Math.max(...values, 1)
  const visibleLabels = labels.slice(0, 8)
  const hiddenLabels = labels.length - visibleLabels.length

  return (
    <div className="space-y-2">
      {data.title && <p className="text-sm font-semibold">{data.title}</p>}
      <div className="flex h-28 items-end gap-3">
        {visibleLabels.map((label, labelIndex) => (
          <div key={`${label}-${labelIndex}`} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1">
            <div className="flex h-full w-full items-end justify-center gap-0.5">
              {datasets.map((dataset, datasetIndex) => {
                const value = dataset.data[labelIndex]
                if (typeof value !== "number") return null
                return (
                  <span
                    key={dataset.label + datasetIndex}
                    className="w-2.5 max-w-full rounded-t-sm"
                    style={{ height: `${Math.max((value / max) * 100, 2)}%`, backgroundColor: colors[datasetIndex % colors.length] }}
                  />
                )
              })}
            </div>
            <span className="w-full truncate text-center text-[10px] text-muted-foreground">{label}</span>
          </div>
        ))}
      </div>
      {hiddenLabels > 0 && <p className="text-[10px] text-muted-foreground">+{hiddenLabels} more categories</p>}
    </div>
  )
}

export function TableBlockPreview({ data }: { data: TableBlockData }) {
  const headers = Array.isArray(data.headers) ? data.headers : []
  const rows = Array.isArray(data.rows) ? data.rows : []
  if (!headers.length && !rows.length) return null

  return (
    <div className="space-y-1.5 overflow-x-auto">
      <table className="w-full border-collapse text-xs">
        {data.showHeader !== false && headers.length > 0 && (
          <thead>
            <tr>
              {headers.map((header, index) => (
                <th key={index} className="border border-border bg-muted/50 px-2 py-1.5 text-left font-semibold">{header}</th>
              ))}
            </tr>
          </thead>
        )}
        <tbody>
          {rows.slice(0, TABLE_PREVIEW_MAX_ROWS).map((row, rowIndex) => (
            <tr key={rowIndex}>
              {(Array.isArray(row) ? row : []).map((cell, cellIndex) => (
                <td key={cellIndex} className="border border-border px-2 py-1.5 text-foreground/80">{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length > TABLE_PREVIEW_MAX_ROWS && (
        <p className="text-[10px] text-muted-foreground">+{rows.length - TABLE_PREVIEW_MAX_ROWS} more rows</p>
      )}
    </div>
  )
}

export function CodeBlockPreview({ code }: { code: string }) {
  const [expanded, setExpanded] = useState(false)
  const lineCount = code.split("\n").length
  const isTall = lineCount > CODE_PREVIEW_COLLAPSED_LINES

  return (
    <div className="relative">
      <pre className={cn(
        "overflow-hidden rounded-lg bg-muted/60 p-3 font-mono text-xs leading-relaxed text-foreground/85",
        !expanded && "max-h-64",
      )}>
        <code>{code}</code>
      </pre>
      {isTall && !expanded && (
        <div className="absolute inset-x-0 bottom-0 flex justify-end rounded-b-lg bg-gradient-to-t from-background via-background/90 to-transparent pt-8">
          <button
            type="button"
            className="mr-2 mb-1.5 rounded-md border bg-background/95 px-2 py-0.5 text-[10px] font-medium text-muted-foreground hover:text-foreground"
            onClick={(event) => {
              event.stopPropagation()
              setExpanded(true)
            }}
          >
            Show all {lineCount} lines
          </button>
        </div>
      )}
      {isTall && expanded && (
        <div className="mt-1 flex justify-end">
          <button
            type="button"
            className="rounded-md border px-2 py-0.5 text-[10px] font-medium text-muted-foreground hover:text-foreground"
            onClick={(event) => {
              event.stopPropagation()
              setExpanded(false)
            }}
          >
            Collapse
          </button>
        </div>
      )}
    </div>
  )
}
