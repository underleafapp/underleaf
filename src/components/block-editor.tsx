import { useState, useRef, useEffect, useCallback } from "react"
import { compileEquationPreview } from "@/lib/typst"
import ReactMarkdown from "react-markdown"
import remarkGfm from "remark-gfm"
import { Plus, X, AlertCircle } from "lucide-react"
import { Field, FieldGroup, FieldLabel, FieldContent } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import {
  Select, SelectTrigger, SelectValue, SelectContent, SelectItem,
} from "@/components/ui/select"
import { Button } from "@/components/ui/button"
import { Slider } from "@/components/ui/slider"
import { Card, CardHeader, CardTitle } from "@/components/ui/card"
import { cn } from "@/lib/utils"
import { validateImageFile, validateChartData } from "@/lib/validation"
import type { Block, CoverBlockData, SectionBlockData, CodeBlockData, ImageBlockData, ProblemBlockData, TableBlockData, TocBlockData, AppendixBlockData, MathBlockData, MermaidBlockData, ChartBlockData, GroupBlockData, BlockType, ChartType } from "@/types/block"

import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  BarElement,
  ArcElement,
  RadialLinearScale,
  Title,
  Tooltip,
  Legend,
  Filler,
} from "chart.js"

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, BarElement, ArcElement, RadialLinearScale, Title, Tooltip, Legend, Filler)

function FieldError({ message }: { message?: string | null }) {
  if (!message) return null
  return (
    <p className="flex items-center gap-1 mt-1 text-xs text-destructive">
      <AlertCircle className="size-3 shrink-0" />
      {message}
    </p>
  )
}

interface BlockEditorProps {
  block: Block
  onUpdate: (id: string, data: Partial<Block["data"]>) => void
  enforceMandatory?: boolean
}

export function BlockEditor({ block, onUpdate, enforceMandatory }: BlockEditorProps) {
  switch (block.type) {
    case "cover": return <CoverEditor block={block} onUpdate={onUpdate} enforceMandatory={enforceMandatory} />
    case "section": return <SectionEditor block={block} onUpdate={onUpdate} />
    case "code": return <CodeEditor block={block} onUpdate={onUpdate} />
    case "image": return <ImageEditor block={block} onUpdate={onUpdate} />
    case "problem": return <ProblemEditor block={block} onUpdate={onUpdate} />
    case "table": return <TableEditor block={block} onUpdate={onUpdate} />
    case "toc": return <TocEditor block={block} onUpdate={onUpdate} />
    case "appendix": return <AppendixEditor block={block} onUpdate={onUpdate} />
    case "hr": return <HrEditor />
    case "pagebreak": return <PageBreakEditor />
    case "math": return <MathEditor block={block} onUpdate={onUpdate} />
    case "mermaid": return <MermaidEditor block={block} onUpdate={onUpdate} />
    case "chart": return <ChartEditor block={block} onUpdate={onUpdate} />
    case "group": return <GroupEditor block={block} onUpdate={onUpdate} />
    default: return <div className="p-4 text-sm text-muted-foreground">Unknown block type</div>
  }
}

function handleTabKey(e: React.KeyboardEvent<HTMLTextAreaElement>) {
  if (e.key === "Tab") {
    e.preventDefault()
    const ta = e.currentTarget
    const start = ta.selectionStart
    const end = ta.selectionEnd
    const val = ta.value
    const newVal = val.substring(0, start) + "  " + val.substring(end)
    ta.value = newVal
    ta.selectionStart = ta.selectionEnd = start + 2
    ta.dispatchEvent(new Event("input", { bubbles: true }))
  }
}

function CoverEditor({ block, onUpdate, enforceMandatory }: BlockEditorProps) {
  const d = block.data as CoverBlockData
  const [lines, setLines] = useState(d.lines || [])
  useEffect(() => { setLines(d.lines || []) }, [d.lines])

  const updateLine = (i: number, field: "label" | "value", val: string) => {
    const next = lines.map((l, j) => j === i ? { ...l, [field]: val } : l)
    setLines(next)
    onUpdate(block.id, { lines: next })
  }

  const addLine = () => {
    const next = [...lines, { label: "", value: "" }]
    setLines(next)
    onUpdate(block.id, { lines: next })
  }

  const removeLine = (i: number) => {
    const next = lines.filter((_, j) => j !== i)
    setLines(next)
    onUpdate(block.id, { lines: next })
  }

  return (
    <FieldGroup>
      <Field orientation="horizontal">
        <FieldLabel>{enforceMandatory ? <span className="text-destructive">Title *</span> : "Title"}</FieldLabel>
        <FieldContent><Input value={d.title} onChange={(e) => onUpdate(block.id, { title: e.target.value })} placeholder="Assignment Title" /></FieldContent>
      </Field>
      <Field orientation="horizontal">
        <FieldLabel>{enforceMandatory ? <span className="text-destructive">Author *</span> : "Author"}</FieldLabel>
        <FieldContent><Input value={d.author} onChange={(e) => onUpdate(block.id, { author: e.target.value })} placeholder="Author Name" /></FieldContent>
      </Field>
      <Field orientation="horizontal">
        <FieldLabel>Subject</FieldLabel>
        <FieldContent><Input value={d.subject} onChange={(e) => onUpdate(block.id, { subject: e.target.value })} placeholder="Subject" /></FieldContent>
      </Field>
      <Field orientation="horizontal">
        <FieldLabel>Date</FieldLabel>
        <FieldContent><Input value={d.date} onChange={(e) => onUpdate(block.id, { date: e.target.value })} placeholder="2025-01-01" /></FieldContent>
      </Field>
      <Field orientation="horizontal">
        <FieldLabel>College</FieldLabel>
        <FieldContent><Input value={d.college} onChange={(e) => onUpdate(block.id, { college: e.target.value })} placeholder="University Name" /></FieldContent>
      </Field>
      <Field orientation="horizontal">
        <FieldLabel>Reg. No.</FieldLabel>
        <FieldContent><Input value={d.registrationNumber} onChange={(e) => onUpdate(block.id, { registrationNumber: e.target.value })} placeholder="Registration Number" /></FieldContent>
      </Field>
      <Field>
        <FieldLabel>Custom Lines</FieldLabel>
        <FieldContent>
          {lines.map((l, i) => (
            <div key={i} className="flex gap-2 items-center mb-1">
              <Input className="flex-[2]" value={l.label} onChange={(e) => updateLine(i, "label", e.target.value)} placeholder="Label" />
              <Input className="flex-[3]" value={l.value} onChange={(e) => updateLine(i, "value", e.target.value)} placeholder="Value" />
              <Button variant="ghost" size="icon-xs" onClick={() => removeLine(i)}><X /></Button>
            </div>
          ))}
          <Button variant="outline" size="xs" onClick={addLine} className="mt-1"><Plus /> Add line</Button>
        </FieldContent>
      </Field>
    </FieldGroup>
  )
}

function SectionEditor({ block, onUpdate }: BlockEditorProps) {
  const d = block.data as SectionBlockData
  return (
    <FieldGroup>
      <Field orientation="horizontal">
        <FieldLabel>Heading</FieldLabel>
        <FieldContent><Input value={d.heading} onChange={(e) => onUpdate(block.id, { heading: e.target.value })} placeholder="Section heading" /></FieldContent>
      </Field>
      <Field>
        <FieldLabel>Content (Markdown)</FieldLabel>
        <FieldContent>
          <Textarea
            value={d.content}
            onChange={(e) => onUpdate(block.id, { content: e.target.value })}
            placeholder="Write in Markdown..."
            className="min-h-[100px]"
            onKeyDown={handleTabKey}
          />
          {d.content && (
            <div className="mt-2 p-3 rounded-lg border bg-muted/30 text-sm prose prose-sm dark:prose-invert max-w-none">
              <ReactMarkdown remarkPlugins={[remarkGfm]}>{d.content}</ReactMarkdown>
            </div>
          )}
        </FieldContent>
      </Field>
    </FieldGroup>
  )
}

function CodeEditor({ block, onUpdate }: BlockEditorProps) {
  const d = block.data as CodeBlockData
  return (
    <FieldGroup>
      <Field orientation="horizontal">
        <FieldLabel>Language</FieldLabel>
        <FieldContent><Input value={d.language} onChange={(e) => onUpdate(block.id, { language: e.target.value })} placeholder="python" /></FieldContent>
      </Field>
      <Field>
        <FieldLabel>Code</FieldLabel>
        <FieldContent>
          <Textarea
            value={d.code}
            onChange={(e) => onUpdate(block.id, { code: e.target.value })}
            placeholder="Write your code here..."
            className="min-h-[120px] font-mono text-sm"
            onKeyDown={handleTabKey}
          />
        </FieldContent>
      </Field>
      <Field orientation="horizontal">
        <FieldLabel>Caption</FieldLabel>
        <FieldContent><Input value={d.caption} onChange={(e) => onUpdate(block.id, { caption: e.target.value })} placeholder="Listing caption (optional)" /></FieldContent>
      </Field>
    </FieldGroup>
  )
}

function ImageEditor({ block, onUpdate }: BlockEditorProps) {
  const d = block.data as ImageBlockData
  const [fileError, setFileError] = useState<string | null>(null)

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]
    if (!f) return
    const error = validateImageFile(f)
    if (error) {
      setFileError(error)
      return
    }
    setFileError(null)
    onUpdate(block.id, { file: f, preview: URL.createObjectURL(f) })
  }

  return (
    <FieldGroup>
      <Field>
        <FieldLabel>Image</FieldLabel>
        <FieldContent>
          {d.preview ? (
            <div className="relative">
              <img src={d.preview} alt="preview" className="max-h-48 rounded-lg object-contain border" />
              <Button variant="ghost" size="icon-xs" className="absolute top-1 right-1" onClick={() => onUpdate(block.id, { file: null, preview: "" })}><X /></Button>
            </div>
          ) : (
            <>
              <label className={cn(
                "flex flex-col items-center justify-center h-32 rounded-lg border border-dashed cursor-pointer hover:bg-muted/50 transition-colors",
                fileError && "border-destructive"
              )}>
                <span className="text-sm text-muted-foreground">Click to upload</span>
                <input type="file" accept="image/*" className="hidden" onChange={handleFileSelect} />
              </label>
              <FieldError message={fileError} />
            </>
          )}
        </FieldContent>
      </Field>
      <Field orientation="horizontal">
        <FieldLabel>Caption</FieldLabel>
        <FieldContent><Input value={d.caption} onChange={(e) => onUpdate(block.id, { caption: e.target.value })} placeholder="Image caption" /></FieldContent>
      </Field>
      <Field orientation="horizontal">
        <FieldLabel>Width</FieldLabel>
        <FieldContent><Slider value={parseInt(d.width || "100")} onValueChange={(v) => onUpdate(block.id, { width: `${v}%` })} /></FieldContent>
      </Field>
    </FieldGroup>
  )
}

function ProblemEditor({ block, onUpdate }: BlockEditorProps) {
  const d = block.data as ProblemBlockData
  const [numError, setNumError] = useState<string | null>(null)
  return (
    <FieldGroup>
      <Field orientation="horizontal">
        <FieldLabel>Number</FieldLabel>
        <FieldContent>
          <Input
            type="number"
            min={1}
            value={d.number}
            onChange={(e) => {
              const v = parseInt(e.target.value)
              if (isNaN(v) || v < 1) setNumError("Must be a positive number")
              else setNumError(null)
              onUpdate(block.id, { number: v || 1 })
            }}
            className={cn(numError && "border-destructive")}
          />
          <FieldError message={numError} />
        </FieldContent>
      </Field>
      <Field>
        <FieldLabel>Question</FieldLabel>
        <FieldContent><Textarea value={d.question} onChange={(e) => onUpdate(block.id, { question: e.target.value })} placeholder="Question" onKeyDown={handleTabKey} /></FieldContent>
      </Field>
      <Field>
        <FieldLabel>Solution</FieldLabel>
        <FieldContent><Textarea value={d.solution} onChange={(e) => onUpdate(block.id, { solution: e.target.value })} placeholder="Solution" onKeyDown={handleTabKey} /></FieldContent>
      </Field>
    </FieldGroup>
  )
}

function TocEditor({ block, onUpdate }: BlockEditorProps) {
  const d = block.data as TocBlockData
  return (
    <FieldGroup>
      <Field orientation="horizontal">
        <FieldLabel>Title</FieldLabel>
        <FieldContent><Input value={d.title} onChange={(e) => onUpdate(block.id, { title: e.target.value })} placeholder="Table of Contents" /></FieldContent>
      </Field>
      <p className="text-xs text-muted-foreground">The table of contents is auto-generated from section headings.</p>
    </FieldGroup>
  )
}

function AppendixEditor({ block, onUpdate }: BlockEditorProps) {
  const d = block.data as AppendixBlockData
  return (
    <FieldGroup>
      <Field orientation="horizontal">
        <FieldLabel>Title</FieldLabel>
        <FieldContent><Input value={d.title} onChange={(e) => onUpdate(block.id, { title: e.target.value })} placeholder="Appendix title" /></FieldContent>
      </Field>
      <Field>
        <FieldLabel>Content (Markdown)</FieldLabel>
        <FieldContent>
          <Textarea
            value={d.content}
            onChange={(e) => onUpdate(block.id, { content: e.target.value })}
            placeholder="Appendix content..."
            className="min-h-[100px]"
            onKeyDown={handleTabKey}
          />
        </FieldContent>
      </Field>
    </FieldGroup>
  )
}

function TableEditor({ block, onUpdate }: BlockEditorProps) {
  const d = block.data as TableBlockData
  const cols = Math.max(1, d.headers?.length || 1, ...(d.rows || []).map((r) => r.length))

  const updateHeader = (i: number, val: string) => {
    const h = [...(d.headers || [])]; h[i] = val; onUpdate(block.id, { headers: h })
  }
  const updateCell = (ri: number, ci: number, val: string) => {
    const r = (d.rows || []).map((row) => [...row])
    if (!r[ri]) r[ri] = Array(cols).fill("")
    r[ri][ci] = val
    onUpdate(block.id, { rows: r })
  }
  const addRow = () => {
    const r = (d.rows || []).map((row) => [...row])
    r.push(Array(cols).fill(""))
    onUpdate(block.id, { rows: r })
  }
  const removeRow = (i: number) => {
    onUpdate(block.id, { rows: (d.rows || []).filter((_, j) => j !== i) })
  }
  const addCol = () => {
    onUpdate(block.id, { headers: [...(d.headers || []), ""], rows: (d.rows || []).map((row) => [...row, ""]) })
  }
  const removeCol = (ci: number) => {
    onUpdate(block.id, {
      headers: (d.headers || []).filter((_, j) => j !== ci),
      rows: (d.rows || []).map((row) => row.filter((_, j) => j !== ci)),
    })
  }

  return (
    <FieldGroup>
      <Field orientation="horizontal">
        <FieldLabel>Caption</FieldLabel>
        <FieldContent><Input value={d.caption} onChange={(e) => onUpdate(block.id, { caption: e.target.value })} placeholder="Table caption" /></FieldContent>
      </Field>
      <Field>
        <FieldLabel>
          <div className="flex items-center gap-2 mb-1">
            <span>Table</span>
            <Button variant="outline" size="xs" onClick={addCol}>+ Column</Button>
            <Button variant="outline" size="xs" onClick={addRow}>+ Row</Button>
          </div>
        </FieldLabel>
        <FieldContent>
          <div className="overflow-x-auto">
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr>
                  {(d.headers || Array(cols).fill("")).map((h, ci) => (
                    <th key={ci} className="border p-1">
                      <div className="flex items-center gap-1">
                        <Input className="h-7 text-xs" value={h} onChange={(e) => updateHeader(ci, e.target.value)} placeholder={`Col ${ci + 1}`} />
                        <Button variant="ghost" size="icon-xs" onClick={() => removeCol(ci)}><X /></Button>
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {(d.rows || []).length === 0 ? (
                  <tr><td colSpan={cols} className="text-center text-muted-foreground text-xs p-4 border">No rows</td></tr>
                ) : (
                  (d.rows || []).map((row, ri) => (
                    <tr key={ri}>
                      {Array.from({ length: cols }).map((_, ci) => (
                        <td key={ci} className="border p-1">
                          <Input className="h-7 text-xs" value={row[ci] || ""} onChange={(e) => updateCell(ri, ci, e.target.value)} />
                        </td>
                      ))}
                      <td className="border p-1 w-8"><Button variant="ghost" size="icon-xs" onClick={() => removeRow(ri)}><X /></Button></td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </FieldContent>
      </Field>
    </FieldGroup>
  )
}

function GroupEditor({ block, onUpdate }: BlockEditorProps) {
  const d = block.data as GroupBlockData
  const childBlocks = d.blocks || []

  const updateChild = useCallback((id: string, data: Partial<Block["data"]>) => {
    const next = childBlocks.map((b) => b.id === id ? { ...b, data: { ...b.data, ...data } as Block["data"] } : b)
    onUpdate(block.id, { blocks: next })
  }, [childBlocks, block.id, onUpdate])

  const addChild = useCallback((type: BlockType) => {
    const id = crypto.randomUUID()
    const next = [...childBlocks, { id, type, data: getDefaultData(type) }]
    onUpdate(block.id, { blocks: next })
  }, [childBlocks, block.id, onUpdate])

  const removeChild = useCallback((id: string) => {
    const next = childBlocks.filter((b) => b.id !== id)
    onUpdate(block.id, { blocks: next })
  }, [childBlocks, block.id, onUpdate])

  return (
    <FieldGroup>
      <Field orientation="horizontal">
        <FieldLabel>Title</FieldLabel>
        <FieldContent><Input value={d.title} onChange={(e) => onUpdate(block.id, { title: e.target.value })} placeholder="Group title" /></FieldContent>
      </Field>
      {childBlocks.map((child) => (
        <Card key={child.id} size="sm">
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="text-xs font-medium">{child.type}</CardTitle>
            <Button variant="ghost" size="icon-xs" onClick={() => removeChild(child.id)}><X /></Button>
          </CardHeader>
          <div className="p-3 pt-0">
            <BlockEditor block={child} onUpdate={updateChild} />
          </div>
        </Card>
      ))}
      <div className="flex gap-2 flex-wrap">
        {(["section", "code", "image", "problem", "table", "toc", "math", "mermaid", "chart"] as const).map((type) => (
          <Button key={type} variant="outline" size="xs" onClick={() => addChild(type)}>
            <Plus /> {type}
          </Button>
        ))}
      </div>
    </FieldGroup>
  )
}

function HrEditor() {
  return <p className="text-sm text-muted-foreground py-2">Horizontal rule — no configuration needed.</p>
}

function PageBreakEditor() {
  return <p className="text-sm text-muted-foreground py-2">Page break — no configuration needed.</p>
}

function MathEditor({ block, onUpdate }: BlockEditorProps) {
  const d = block.data as MathBlockData
  const previewRef = useRef<HTMLIFrameElement>(null)
  const previewTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    if (previewTimerRef.current) clearTimeout(previewTimerRef.current)
    previewTimerRef.current = setTimeout(async () => {
      if (!d.equation.trim()) {
        if (previewRef.current) previewRef.current.srcdoc = ""
        return
      }
      try {
        const pdfBytes = await compileEquationPreview(d.equation, d.isBlock)
        const blob = new Blob([pdfBytes], { type: "application/pdf" })
        const url = URL.createObjectURL(blob)
        if (previewRef.current) previewRef.current.src = url
      } catch {
        // silent — equation may be incomplete
      }
    }, 600)
    return () => { if (previewTimerRef.current) clearTimeout(previewTimerRef.current) }
  }, [d.equation, d.isBlock])

  return (
    <FieldGroup>
      <Field>
        <FieldLabel>Equation (Typst math)</FieldLabel>
        <FieldContent>
          <Textarea
            value={d.equation}
            onChange={(e) => onUpdate(block.id, { equation: e.target.value })}
            placeholder="x^2 + y^2 = z^2"
            className="min-h-[60px] font-mono text-sm"
            onKeyDown={handleTabKey}
          />
        </FieldContent>
      </Field>
      <Field orientation="horizontal">
        <FieldLabel>Display</FieldLabel>
        <FieldContent>
          <select
            value={d.isBlock ? "block" : "inline"}
            onChange={(e) => onUpdate(block.id, { isBlock: e.target.value === "block" })}
            className="h-8 rounded-lg border border-input bg-transparent px-2 text-sm"
          >
            <option value="block">Block (centered, numbered)</option>
            <option value="inline">Inline</option>
          </select>
        </FieldContent>
      </Field>
      <Field orientation="horizontal">
        <FieldLabel>Caption</FieldLabel>
        <FieldContent><Input value={d.caption} onChange={(e) => onUpdate(block.id, { caption: e.target.value })} placeholder="Equation caption (optional)" /></FieldContent>
      </Field>
      {d.equation.trim() && (
        <Field>
          <FieldLabel>Preview</FieldLabel>
          <FieldContent>
            <iframe ref={previewRef} className="w-full h-20 rounded-lg border bg-white" title="Equation preview" />
          </FieldContent>
        </Field>
      )}
    </FieldGroup>
  )
}

function MermaidEditor({ block, onUpdate }: BlockEditorProps) {
  const d = block.data as MermaidBlockData
  const svgContainerRef = useRef<HTMLDivElement>(null)
  const renderTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    if (renderTimerRef.current) clearTimeout(renderTimerRef.current)
    renderTimerRef.current = setTimeout(async () => {
      if (!d.code.trim()) {
        if (svgContainerRef.current) svgContainerRef.current.innerHTML = ""
        return
      }
      try {
        const mermaid = (await import("mermaid")).default
        mermaid.initialize({ startOnLoad: false, theme: "default" })
        const id = "mermaid-" + block.id.replace(/-/g, "")
        const { svg } = await mermaid.render(id, d.code)
        if (svgContainerRef.current) {
          svgContainerRef.current.innerHTML = svg
          const svgEl = svgContainerRef.current.querySelector("svg")
          if (svgEl) { svgEl.style.maxWidth = "100%"; svgEl.style.height = "auto" }
        }
        onUpdate(block.id, { svg })
      } catch {
        if (svgContainerRef.current) {
          svgContainerRef.current.innerHTML = `<p class="text-destructive text-xs">Invalid mermaid syntax</p>`
        }
      }
    }, 600)
    return () => { if (renderTimerRef.current) clearTimeout(renderTimerRef.current) }
  }, [d.code])

  return (
    <FieldGroup>
      <Field>
        <FieldLabel>Diagram Code (Mermaid)</FieldLabel>
        <FieldContent>
          <Textarea
            value={d.code}
            onChange={(e) => onUpdate(block.id, { code: e.target.value })}
            placeholder={`graph TD\n  A-->B\n  B-->C`}
            className="min-h-[100px] font-mono text-sm"
            onKeyDown={handleTabKey}
          />
        </FieldContent>
      </Field>
      <Field orientation="horizontal">
        <FieldLabel>Caption</FieldLabel>
        <FieldContent><Input value={d.caption} onChange={(e) => onUpdate(block.id, { caption: e.target.value })} placeholder="Diagram caption (optional)" /></FieldContent>
      </Field>
      <Field orientation="horizontal">
        <FieldLabel>Width</FieldLabel>
        <FieldContent><Slider value={parseInt(d.width || "100")} onValueChange={(v) => onUpdate(block.id, { width: `${v}%` })} /></FieldContent>
      </Field>
      <Field>
        <FieldLabel>Preview</FieldLabel>
        <FieldContent>
          <div ref={svgContainerRef} className="w-full min-h-[60px] rounded-lg border bg-white p-3 flex items-center justify-center overflow-x-auto" />
        </FieldContent>
      </Field>
    </FieldGroup>
  )
}

const chartTypes: { id: ChartType; label: string }[] = [
  { id: "bar", label: "Bar" },
  { id: "line", label: "Line" },
  { id: "pie", label: "Pie" },
  { id: "doughnut", label: "Doughnut" },
  { id: "polarArea", label: "Polar Area" },
  { id: "radar", label: "Radar" },
]

const chartColors = [
  "rgba(59, 130, 246, 0.8)",
  "rgba(239, 68, 68, 0.8)",
  "rgba(34, 197, 94, 0.8)",
  "rgba(234, 179, 8, 0.8)",
  "rgba(168, 85, 247, 0.8)",
  "rgba(249, 115, 22, 0.8)",
  "rgba(236, 72, 153, 0.8)",
  "rgba(20, 184, 166, 0.8)",
]

function ChartEditor({ block, onUpdate }: BlockEditorProps) {
  const d = block.data as ChartBlockData
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const renderTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const chartRef = useRef<ChartJS | null>(null)
  const [chartValidationError, setChartValidationError] = useState<string | null>(null)

  const renderChart = useCallback(() => {
    if (!canvasRef.current) return
    const ctx = canvasRef.current.getContext("2d")
    if (!ctx) return
    if (chartRef.current) { chartRef.current.destroy(); chartRef.current = null }

    const validationError = validateChartData(d.labels, d.datasets)
    setChartValidationError(validationError)
    if (validationError) return

    const datasets = d.datasets.map((ds) => ({
      label: ds.label,
      data: ds.data,
      backgroundColor: d.chartType === "pie" || d.chartType === "doughnut" || d.chartType === "polarArea"
        ? chartColors.slice(0, d.labels.length)
        : chartColors.slice(0, d.datasets.length).map((c) => c.replace("0.8", "0.5")),
      borderColor: d.chartType === "pie" || d.chartType === "doughnut" || d.chartType === "polarArea"
        ? chartColors.slice(0, d.labels.length).map((c) => c.replace("0.8", "1"))
        : chartColors.slice(0, d.datasets.length).map((c) => c.replace("0.8", "1")),
      borderWidth: 1,
    }))

    chartRef.current = new ChartJS(ctx, {
      type: d.chartType as any,
      data: { labels: d.labels, datasets },
      options: {
        responsive: true,
        maintainAspectRatio: true,
        animation: false,
        plugins: {
          legend: { position: "bottom" as const },
          title: d.title ? { display: true, text: d.title } : undefined,
        },
      },
    })

    setTimeout(() => {
      if (!canvasRef.current) return
      const dataUrl = canvasRef.current.toDataURL("image/png")
      onUpdate(block.id, { chartImage: dataUrl })
    }, 200)
  }, [d.chartType, d.labels, d.datasets, d.title, block.id, onUpdate])

  useEffect(() => {
    if (renderTimerRef.current) clearTimeout(renderTimerRef.current)
    renderTimerRef.current = setTimeout(() => { renderChart() }, 400)
    return () => { if (renderTimerRef.current) clearTimeout(renderTimerRef.current) }
  }, [d.chartType, d.labels, d.datasets, d.title])

  useEffect(() => {
    return () => { if (chartRef.current) chartRef.current.destroy() }
  }, [])

  const updateLabels = (val: string) => {
    onUpdate(block.id, { labels: val.split(",").map((s) => s.trim()).filter(Boolean) })
  }

  const updateDatasetLabel = (i: number, val: string) => {
    const next = d.datasets.map((ds, j) => j === i ? { ...ds, label: val } : ds)
    onUpdate(block.id, { datasets: next })
  }

  const updateDatasetData = (i: number, val: string) => {
    const next = d.datasets.map((ds, j) => {
      if (j !== i) return ds
      return { ...ds, data: val.split(",").map((s) => parseFloat(s.trim())).filter((n) => !isNaN(n)) }
    })
    onUpdate(block.id, { datasets: next })
  }

  const addDataset = () => {
    const next = [...d.datasets, { label: `Series ${d.datasets.length + 1}`, data: d.labels.map(() => 0) }]
    onUpdate(block.id, { datasets: next })
  }

  const removeDataset = (i: number) => {
    onUpdate(block.id, { datasets: d.datasets.filter((_, j) => j !== i) })
  }

  return (
    <FieldGroup>
      <Field>
        <FieldLabel>Chart Type</FieldLabel>
        <FieldContent>
          <Select value={d.chartType} onValueChange={(v) => onUpdate(block.id, { chartType: v as ChartType })}>
            <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>
              {chartTypes.map((v) => (
                <SelectItem key={v.id} value={v.id}>
                  <span className="font-medium">{v.label}</span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FieldContent>
      </Field>
      <Field orientation="horizontal">
        <FieldLabel>Title</FieldLabel>
        <FieldContent><Input value={d.title} onChange={(e) => onUpdate(block.id, { title: e.target.value })} placeholder="Chart title" /></FieldContent>
      </Field>
      <Field orientation="horizontal">
        <FieldLabel>Labels</FieldLabel>
        <FieldContent><Input value={d.labels.join(", ")} onChange={(e) => updateLabels(e.target.value)} placeholder="A, B, C" /></FieldContent>
      </Field>
      <Field>
        <FieldLabel>
          <div className="flex items-center gap-2 mb-1">
            <span>Datasets</span>
            <Button variant="outline" size="xs" onClick={addDataset}><Plus /> Add</Button>
          </div>
        </FieldLabel>
        <FieldContent>
          {d.datasets.map((ds, i) => (
            <div key={i} className="border rounded-lg p-2 mb-2 space-y-2">
              <div className="flex items-center gap-2">
                <Input value={ds.label} onChange={(e) => updateDatasetLabel(i, e.target.value)} placeholder="Label" className="flex-1 h-7 text-xs" />
                {d.datasets.length > 1 && <Button variant="ghost" size="icon-xs" onClick={() => removeDataset(i)}><X /></Button>}
              </div>
              <Input value={ds.data.join(", ")} onChange={(e) => updateDatasetData(i, e.target.value)} placeholder="1, 2, 3" className="h-7 text-xs font-mono" />
            </div>
          ))}
        </FieldContent>
      </Field>
      <Field orientation="horizontal">
        <FieldLabel>Caption</FieldLabel>
        <FieldContent><Input value={d.caption} onChange={(e) => onUpdate(block.id, { caption: e.target.value })} placeholder="Figure caption (optional)" /></FieldContent>
      </Field>
      <Field>
        <FieldLabel>Preview</FieldLabel>
        <FieldContent>
          {chartValidationError ? (
            <p className="flex items-center gap-1 text-xs text-destructive p-3 border rounded-lg bg-muted/20">
              <AlertCircle className="size-3 shrink-0" />
              {chartValidationError}
            </p>
          ) : (
            <canvas ref={canvasRef} className="w-full max-h-48 border rounded-lg bg-white" />
          )}
        </FieldContent>
      </Field>
    </FieldGroup>
  )
}

function getDefaultData(type: BlockType): Block["data"] {
  switch (type) {
    case "cover": return { title: "", author: "", subject: "", date: "", college: "", registrationNumber: "", lines: [] }
    case "section": return { heading: "", content: "" }
    case "code": return { language: "python", code: "", caption: "" }
    case "image": return { file: null, preview: "", caption: "", width: "100%" }
    case "problem": return { number: 1, question: "", solution: "" }
    case "table": return { caption: "", headers: [""], rows: [[""]], showHeader: true }
    case "toc": return { title: "Table of Contents" }
    case "appendix": return { title: "", content: "" }
    case "hr": return {}
    case "pagebreak": return {}
    case "math": return { equation: "", isBlock: true, caption: "" }
    case "mermaid": return { code: "", caption: "", svg: "", width: "100%" }
    case "chart": return { chartType: "bar", title: "", labels: ["A", "B", "C"], datasets: [{ label: "Dataset", data: [1, 2, 3] }], caption: "" }
    case "group": return { title: "", blocks: [] }
  }
}
