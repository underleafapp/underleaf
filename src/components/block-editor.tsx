import { useState, useRef, useEffect, useCallback } from "react"
import { compileEquationPreview } from "@/lib/typst"
import { Plus, X, AlertCircle, AlignLeft, AlignCenter, AlignRight } from "lucide-react"
import { MarkdownEditor } from "@/components/markdown-editor"
import { Field, FieldGroup, FieldLabel, FieldContent } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Button } from "@/components/ui/button"
import { Slider } from "@/components/ui/slider"
import { Card, CardHeader, CardTitle } from "@/components/ui/card"
import { cn } from "@/lib/utils"
import { validateImageFile, validateChartData } from "@/lib/validation"
import type { Block, CoverBlockData, SectionBlockData, CodeBlockData, ImageBlockData, ProblemBlockData, TableBlockData, TocBlockData, AppendixBlockData, HrBlockData, MathBlockData, BarChartBlockData, GroupBlockData, BlockType, Alignment } from "@/types/block"
import { getDefaultBlockName } from "@/types/block"
import { Document as PdfDocument, Page as PdfPage } from "react-pdf"
import "react-pdf/dist/Page/AnnotationLayer.css"
import "react-pdf/dist/Page/TextLayer.css"
import { ColorPicker } from "@/components/ui/color-picker"

import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  BarController,
  BarElement,
  Title,
  Tooltip,
  Legend,
} from "chart.js"

ChartJS.register(BarController, CategoryScale, LinearScale, BarElement, Title, Tooltip, Legend)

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
  onNameChange?: (id: string, name: string) => void
  enforceMandatory?: boolean
}

export function BlockEditor({ block, onUpdate, onNameChange, enforceMandatory }: BlockEditorProps) {
  return (
    <BlockEditorInner block={block} onUpdate={onUpdate} onNameChange={onNameChange} enforceMandatory={enforceMandatory} />
  )
}

function BlockEditorInner(props: BlockEditorProps) {
  switch (props.block.type) {
    case "cover": return <CoverEditor {...props} />
    case "section": return <SectionEditor {...props} />
    case "code": return <CodeEditor {...props} />
    case "image": return <ImageEditor {...props} />
    case "problem": return <ProblemEditor {...props} />
    case "table": return <TableEditor {...props} />
    case "toc": return <TocEditor {...props} />
    case "appendix": return <AppendixEditor {...props} />
    case "hr": return <HrEditor {...props} />
    case "pagebreak": return <PageBreakEditor />
    case "math": return <MathEditor {...props} />
    case "barchart": return <BarChartEditor {...props} />
    case "group": return <GroupEditor {...props} />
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

function VariantPicker({ options, value, onChange }: { options: { value: string; label: string; preview: React.ReactNode }[]; value: string; onChange: (v: string) => void }) {
  return (
    <div className="overflow-x-auto flex gap-2 py-1 -mx-1 px-1">
      {options.map((opt) => (
        <button
          key={opt.value}
          onClick={() => onChange(opt.value)}
          className={cn(
            "flex flex-col items-stretch shrink-0 w-24 rounded-lg border cursor-pointer transition-all overflow-hidden",
            value === opt.value
              ? "border-primary ring-1 ring-primary bg-primary/5"
              : "border-border hover:border-muted-foreground/30"
          )}
        >
          <div className="h-11 flex items-center justify-center p-2 bg-muted/20 border-b border-border/50">
            {opt.preview}
          </div>
          <div className="px-2 py-1.5 text-xs font-medium text-center leading-tight">
            {opt.label}
          </div>
        </button>
      ))}
    </div>
  )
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
      <Field>
        <FieldLabel>Style</FieldLabel>
        <FieldContent>
          <VariantPicker
            value={d.variant || "centered"}
            onChange={(v) => onUpdate(block.id, { variant: v })}
            options={[
              { value: "centered", label: "Centered", preview: <div className="flex flex-col items-center justify-center h-full text-center"><div className="text-[10px] font-bold leading-tight">Title</div><div className="text-[8px] text-muted-foreground leading-tight">Author</div></div> },
              { value: "minimal", label: "Minimal", preview: <div className="flex flex-col items-start justify-center h-full w-full"><div className="text-[10px] font-bold leading-tight">Title</div><div className="w-full border-t border-border my-0.5"></div><div className="text-[8px] text-muted-foreground leading-tight">Author</div></div> },
              { value: "academic", label: "Academic", preview: <div className="flex flex-col items-center justify-center h-full w-full"><div className="text-[8px] text-muted-foreground leading-tight">College</div><div className="w-3/4 border-t border-border my-0.5"></div><div className="text-[10px] font-bold leading-tight">Title</div></div> },
            ]}
          />
        </FieldContent>
      </Field>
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
      <Field>
        <FieldLabel>Style</FieldLabel>
        <FieldContent>
          <VariantPicker
            value={d.variant || "plain"}
            onChange={(v) => onUpdate(block.id, { variant: v })}
            options={[
              { value: "plain", label: "Plain", preview: <div className="flex items-center justify-center h-full"><span className="text-xs font-bold">Heading</span></div> },
              { value: "decorative", label: "Decorative", preview: <div className="flex items-center justify-center h-full gap-1"><div className="w-[3px] h-4 bg-indigo-500 rounded-full shrink-0"></div><span className="text-xs font-bold">Heading</span></div> },
              { value: "numbered", label: "Numbered", preview: <div className="flex items-center justify-center h-full"><span className="text-xs font-bold"><span className="text-muted-foreground">1.</span> Heading</span></div> },
            ]}
          />
        </FieldContent>
      </Field>
      <Field orientation="horizontal">
        <FieldLabel>Heading</FieldLabel>
        <FieldContent><Input value={d.heading} onChange={(e) => onUpdate(block.id, { heading: e.target.value })} placeholder="Section heading" /></FieldContent>
      </Field>
      <Field>
        <FieldLabel>Content (Markdown)</FieldLabel>
        <FieldContent>
          <MarkdownEditor
            value={d.content}
            onChange={(v) => onUpdate(block.id, { content: v })}
            placeholder="Write in Markdown..."
          />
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

function AlignmentPicker({ value, onChange }: { value?: Alignment; onChange: (v: Alignment) => void }) {
  const options: { value: Alignment; icon: typeof AlignLeft; label: string }[] = [
    { value: "left", icon: AlignLeft, label: "Left" },
    { value: "center", icon: AlignCenter, label: "Center" },
    { value: "right", icon: AlignRight, label: "Right" },
  ]
  return (
    <div className="flex gap-1">
      {options.map((opt) => (
        <button
          key={opt.value}
          onClick={() => onChange(opt.value)}
          className={cn(
            "flex items-center justify-center w-8 h-8 rounded-md border transition-all cursor-pointer",
            (value || "center") === opt.value
              ? "border-primary bg-primary/5 ring-1 ring-primary"
              : "border-border hover:border-muted-foreground/30"
          )}
        >
          <opt.icon className="size-4" />
        </button>
      ))}
    </div>
  )
}

function ImageEditor({ block, onUpdate, onNameChange }: BlockEditorProps) {
  const d = block.data as ImageBlockData
  const [fileError, setFileError] = useState<string | null>(null)
  const [isDragOver, setIsDragOver] = useState(false)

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
    if (onNameChange && (!block.name || block.name === getDefaultBlockName("image"))) {
      const name = f.name.replace(/\.[^.]+$/, "")
      onNameChange(block.id, name)
    }
  }

  const handleDragOver = (e: React.DragEvent) => {
    if (e.dataTransfer.types.includes("Files")) {
      e.preventDefault()
      e.dataTransfer.dropEffect = "copy"
      setIsDragOver(true)
    }
  }

  const handleDragLeave = (e: React.DragEvent) => {
    if (e.currentTarget.contains(e.relatedTarget as Node)) return
    setIsDragOver(false)
  }

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault()
    setIsDragOver(false)
    const f = e.dataTransfer.files?.[0]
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
          <div
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
          >
            {d.preview ? (
              <div className={cn("relative", isDragOver && "opacity-70")}>
                <img src={d.preview} alt="preview" className="max-h-48 rounded-lg object-contain border" />
                <Button variant="ghost" size="icon-xs" className="absolute top-1 right-1" onClick={() => onUpdate(block.id, { file: null, preview: "" })}><X /></Button>
                {isDragOver && (
                  <div className="absolute inset-0 flex items-center justify-center rounded-lg bg-background/60">
                    <span className="text-sm font-medium">Drop to replace</span>
                  </div>
                )}
              </div>
            ) : (
              <>
                <label className={cn(
                  "flex flex-col items-center justify-center h-32 rounded-lg border border-dashed cursor-pointer hover:bg-muted/50 transition-colors",
                  fileError && "border-destructive",
                  isDragOver && "border-primary bg-muted/50"
                )}>
                  <span className="text-sm text-muted-foreground">Click or drag to upload</span>
                  <input type="file" accept="image/*" className="hidden" onChange={handleFileSelect} />
                </label>
                <FieldError message={fileError} />
              </>
            )}
          </div>
        </FieldContent>
      </Field>
      <Field orientation="horizontal">
        <FieldLabel>Caption</FieldLabel>
        <FieldContent><Input value={d.caption} onChange={(e) => onUpdate(block.id, { caption: e.target.value })} placeholder="Image caption" /></FieldContent>
      </Field>
      <Field orientation="horizontal">
        <FieldLabel>Alignment</FieldLabel>
        <FieldContent><AlignmentPicker value={d.alignment} onChange={(v) => onUpdate(block.id, { alignment: v })} /></FieldContent>
      </Field>
      <Field orientation="horizontal">
        <FieldLabel>Width</FieldLabel>
        <FieldContent><Slider value={parseInt(d.width || "100")} onValueChange={(v) => onUpdate(block.id, { width: `${v}%` })} /></FieldContent>
      </Field>
      <Field orientation="horizontal">
        <FieldLabel>Rounded</FieldLabel>
        <FieldContent>
          <Slider
            value={d.borderRadius ?? 0}
            onValueChange={(v) => onUpdate(block.id, { borderRadius: v })}
            min={0}
            max={20}
            step={1}
            suffix=" pt"
          />
        </FieldContent>
      </Field>
    </FieldGroup>
  )
}

function ProblemEditor({ block, onUpdate }: BlockEditorProps) {
  const d = block.data as ProblemBlockData
  const [numError, setNumError] = useState<string | null>(null)
  return (
    <FieldGroup>
      <Field>
        <FieldLabel>Style</FieldLabel>
        <FieldContent>
          <VariantPicker
            value={d.variant || "standard"}
            onChange={(v) => onUpdate(block.id, { variant: v })}
            options={[
              { value: "standard", label: "Standard", preview: <div className="flex flex-col gap-px w-full text-left"><div className="text-[10px] font-bold leading-tight">Problem 1</div><div className="text-[8px] text-muted-foreground leading-tight">question</div><div className="text-[8px] text-muted-foreground italic leading-tight">solution</div></div> },
              { value: "compact", label: "Compact", preview: <div className="flex flex-col w-full text-left"><div className="text-[8px] leading-tight"><span className="font-bold">Problem 1</span><span className="text-muted-foreground"> question</span></div><div className="text-[7px] text-muted-foreground italic leading-tight">solution</div></div> },
              { value: "boxed", label: "Boxed", preview: <div className="flex flex-col border border-border rounded-sm w-full text-left"><div className="px-1.5 py-1"><div className="flex flex-col gap-px"><div className="text-[10px] font-bold leading-tight">Problem 1</div><div className="text-[8px] text-muted-foreground leading-tight">question</div></div></div></div> },
            ]}
          />
        </FieldContent>
      </Field>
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
          <MarkdownEditor
            value={d.content}
            onChange={(v) => onUpdate(block.id, { content: v })}
            placeholder="Appendix content..."
          />
        </FieldContent>
      </Field>
    </FieldGroup>
  )
}

function TableEditor({ block, onUpdate }: BlockEditorProps) {
  const d = block.data as TableBlockData
  const headers = d.headers || []
  const rows = d.rows || []
  const numCols = Math.max(headers.length, 1)

  const setCell = (ri: number, ci: number, value: string) => {
    if (ri === 0) {
      const h = [...headers]
      h[ci] = value
      onUpdate(block.id, { headers: h })
    } else {
      const r = rows.map((row) => [...row])
      r[ri - 1][ci] = value
      onUpdate(block.id, { rows: r })
    }
  }

  const addCol = () => {
    onUpdate(block.id, { headers: [...headers, ""] })
  }

  const removeCol = (ci: number) => {
    onUpdate(block.id, {
      headers: headers.filter((_, i) => i !== ci),
      rows: rows.map((r) => r.filter((_, i) => i !== ci)),
    })
  }

  const addRow = () => {
    onUpdate(block.id, { rows: [...rows, Array.from({ length: numCols }, () => "")] })
  }

  const removeRow = (ri: number) => {
    onUpdate(block.id, { rows: rows.filter((_, i) => i !== ri) })
  }

  return (
    <FieldGroup>
      <Field>
        <FieldLabel>Style</FieldLabel>
        <FieldContent>
          <VariantPicker
            value={d.variant || "default"}
            onChange={(v) => onUpdate(block.id, { variant: v })}
            options={[
              { value: "default", label: "Default", preview: <div className="grid grid-cols-2 gap-0 w-full border border-border rounded-sm overflow-hidden"><div className="border-r border-b border-border bg-muted/30 h-2"></div><div className="border-b border-border bg-muted/30 h-2"></div><div className="border-r border-border bg-background h-2"></div><div className="bg-background h-2"></div></div> },
              { value: "striped", label: "Striped", preview: <div className="grid grid-cols-2 gap-0 w-full border border-border rounded-sm overflow-hidden"><div className="border-r border-b border-border bg-muted/30 h-2"></div><div className="border-b border-border bg-muted/30 h-2"></div><div className="border-r border-border bg-muted/15 h-2"></div><div className="bg-muted/15 h-2"></div></div> },
              { value: "bordered", label: "Bordered", preview: <div className="grid grid-cols-2 gap-0 w-full border-2 border-foreground/40 rounded-sm overflow-hidden"><div className="border-r border-b border-foreground/40 bg-muted/30 h-2"></div><div className="border-b border-foreground/40 bg-muted/30 h-2"></div><div className="border-r border-foreground/40 bg-background h-2"></div><div className="bg-background h-2"></div></div> },
              { value: "minimal", label: "Minimal", preview: <div className="grid grid-cols-2 gap-1 w-full"><div className="bg-muted/30 h-2 rounded-sm"></div><div className="bg-muted/30 h-2 rounded-sm"></div><div className="bg-muted/30 h-2 rounded-sm"></div><div className="bg-muted/30 h-2 rounded-sm"></div></div> },
            ]}
          />
        </FieldContent>
      </Field>
      <Field orientation="horizontal">
        <FieldLabel>Caption</FieldLabel>
        <FieldContent><Input value={d.caption} onChange={(e) => onUpdate(block.id, { caption: e.target.value })} placeholder="Table caption" /></FieldContent>
      </Field>
      <Field>
        <FieldLabel>
          <div className="flex items-center gap-2 mb-1">
            <span>Table</span>
            <label className="flex items-center gap-1.5 text-xs font-normal text-muted-foreground cursor-pointer ml-auto">
              <input
                type="checkbox"
                checked={d.showHeader !== false}
                onChange={(e) => onUpdate(block.id, { showHeader: e.target.checked })}
                className="size-3.5"
              />
              Header row
            </label>
          </div>
        </FieldLabel>
        <FieldContent>
          <div className="overflow-x-auto">
            <div className="flex gap-1 items-start">
              <div className="border rounded-lg flex-1 min-w-0">
                <table className="w-full border-collapse">
                  <thead>
                    <tr className="bg-muted/50">
                      <th className="w-6 p-0 border-r border-b" />
                      {Array.from({ length: numCols }).map((_, ci) => (
                        <th key={ci} className="border-r border-b p-1 font-normal relative pt-4">
                          <button
                            onClick={() => removeCol(ci)}
                            className="absolute top-0 left-1/2 -translate-x-1/2 text-xs text-muted-foreground hover:text-destructive leading-none"
                          >
                            ×
                          </button>
                          <Input
                            value={headers[ci] || ""}
                            onChange={(e) => setCell(0, ci, e.target.value)}
                            placeholder={`Col ${ci + 1}`}
                            className="h-7 text-xs font-medium border-0 bg-transparent shadow-none focus-visible:ring-0 px-1"
                          />
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row, ri) => (
                      <tr key={ri} className="border-b last:border-b-0">
                        <td className="w-6 p-0 border-r relative">
                          <button
                            onClick={() => removeRow(ri)}
                            className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 text-xs text-muted-foreground hover:text-destructive leading-none"
                          >
                            ×
                          </button>
                        </td>
                        {Array.from({ length: numCols }).map((_, ci) => (
                          <td key={ci} className="border-r p-1">
                            <Input
                              value={row[ci] || ""}
                              onChange={(e) => setCell(ri + 1, ci, e.target.value)}
                              placeholder=""
                              className="h-7 text-xs border-0 bg-transparent shadow-none focus-visible:ring-0 px-1"
                            />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <button
                onClick={addCol}
                className="mt-5 shrink-0 w-6 h-6 flex items-center justify-center text-xs text-muted-foreground hover:text-primary hover:bg-muted/50 rounded-full border border-border transition-colors"
              >
                +
              </button>
            </div>
            <div className="flex justify-center mt-1">
              <button
                onClick={addRow}
                className="w-6 h-6 flex items-center justify-center text-xs text-muted-foreground hover:text-primary hover:bg-muted/50 rounded-full border border-border transition-colors"
              >
                +
              </button>
            </div>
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
    const next = [...childBlocks, { id, type, data: getDefaultData(type), name: getDefaultBlockName(type) }]
    onUpdate(block.id, { blocks: next })
  }, [childBlocks, block.id, onUpdate])

  const removeChild = useCallback((id: string) => {
    const next = childBlocks.filter((b) => b.id !== id)
    onUpdate(block.id, { blocks: next })
  }, [childBlocks, block.id, onUpdate])

  return (
    <FieldGroup>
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
        {(["section", "code", "image", "problem", "table", "toc", "math", "barchart"] as const).map((type) => (
          <Button key={type} variant="outline" size="xs" onClick={() => addChild(type)}>
            <Plus /> {type}
          </Button>
        ))}
      </div>
    </FieldGroup>
  )
}

function HrEditor({ block, onUpdate }: BlockEditorProps) {
  const d = block.data as HrBlockData
  return (
    <FieldGroup>
      <Field>
        <FieldLabel>Style</FieldLabel>
        <FieldContent>
          <VariantPicker
            value={d.variant || "line"}
            onChange={(v) => onUpdate(block.id, { variant: v })}
            options={[
              { value: "line", label: "Line", preview: <div className="w-full flex items-center justify-center"><div className="w-4/5 border-t border-muted-foreground/40"></div></div> },
              { value: "dashed", label: "Dashed", preview: <div className="w-full flex items-center justify-center"><div className="w-4/5 border-t-2 border-dashed border-muted-foreground/40"></div></div> },
              { value: "dotted", label: "Dotted", preview: <div className="w-full flex items-center justify-center"><div className="w-4/5 border-t-2 border-dotted border-muted-foreground/40"></div></div> },
              { value: "thick", label: "Thick", preview: <div className="w-full flex items-center justify-center"><div className="w-4/5 border-t-4 border-foreground/30"></div></div> },
              { value: "spacer", label: "Spacer", preview: <div className="flex flex-col items-center justify-center gap-1 w-full"><div className="w-3/5 border-t border-muted-foreground/20"></div><div className="w-3/5 border-t border-muted-foreground/20"></div></div> },
            ]}
          />
        </FieldContent>
      </Field>
    </FieldGroup>
  )
}

function PageBreakEditor() {
  return <p className="text-sm text-muted-foreground py-2">Page break — no configuration needed.</p>
}

function MathEditor({ block, onUpdate }: BlockEditorProps) {
  const d = block.data as MathBlockData
  const previewTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [pdfUrl, setPdfUrl] = useState<string | null>(null)
  const docKeyRef = useRef(0)

  useEffect(() => {
    if (previewTimerRef.current) clearTimeout(previewTimerRef.current)
    if (pdfUrl) { URL.revokeObjectURL(pdfUrl); setPdfUrl(null) }
    previewTimerRef.current = setTimeout(async () => {
      if (!d.equation.trim()) return
      try {
        const pdfBytes = await compileEquationPreview(d.equation, d.isBlock)
        const blob = new Blob([pdfBytes], { type: "application/pdf" })
        const url = URL.createObjectURL(blob)
        docKeyRef.current += 1
        setPdfUrl(url)
      } catch {
        // silent — equation may be incomplete
      }
    }, 600)
    return () => { if (previewTimerRef.current) clearTimeout(previewTimerRef.current) }
  }, [d.equation, d.isBlock])

  useEffect(() => {
    return () => { if (pdfUrl) URL.revokeObjectURL(pdfUrl) }
  }, [])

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
            <div className="w-full min-h-[60px] rounded-lg border bg-white overflow-hidden">
              {pdfUrl ? (
                <PdfDocument file={pdfUrl} key={docKeyRef.current}>
                  <PdfPage pageNumber={1} width={500} />
                </PdfDocument>
              ) : (
                <div className="flex items-center justify-center h-[60px] text-xs text-muted-foreground">Compiling preview...</div>
              )}
            </div>
          </FieldContent>
        </Field>
      )}
    </FieldGroup>
  )
}

const defaultChartColors = [
  "#3B82F6",
  "#EF4444",
  "#22C55E",
  "#EAB308",
  "#A855F7",
  "#F97316",
  "#EC4899",
  "#14B8A6",
]

function BarChartEditor({ block, onUpdate }: BlockEditorProps) {
  const d = block.data as BarChartBlockData
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const renderTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const chartRef = useRef<ChartJS | null>(null)
  const [chartValidationError, setChartValidationError] = useState<string | null>(null)

  const colors = d.colors?.length ? d.colors : defaultChartColors

  const renderChart = useCallback(() => {
    const canvas = canvasRef.current
    if (!canvas) return

    const validationError = validateChartData(d.labels, d.datasets)
    setChartValidationError(validationError)
    if (validationError) {
      if (chartRef.current) {
        chartRef.current.destroy()
        chartRef.current = null
      }
      return
    }

    try {
      const ns = d.datasets.length
      const chartDatasets = d.datasets.map((ds, i) => ({
        label: ds.label,
        data: ds.data,
        backgroundColor: (colors[i] || defaultChartColors[i]) + "80",
        borderColor: (colors[i] || defaultChartColors[i]) + "FF",
        borderWidth: 1,
        borderRadius: d.barBorderRadius ?? 1,
        borderSkipped: false,
      }))

      if (chartRef.current) {
        const c = chartRef.current
        c.data.labels = d.labels
        c.data.datasets = chartDatasets
        c.options.plugins = {
          legend: ns > 1 ? { position: "bottom" as const, labels: { boxWidth: 10, padding: 8, font: { size: 9 } } } : { display: false },
          title: d.title ? { display: true, text: d.title, font: { size: 11 }, padding: { bottom: 8 } } : undefined,
          tooltip: { enabled: false },
        }
        c.update()
      } else {
        const ctx = canvas.getContext("2d")
        if (!ctx) return
        chartRef.current = new ChartJS(ctx, {
          type: "bar",
          data: { labels: d.labels, datasets: chartDatasets },
          options: {
            responsive: true,
            maintainAspectRatio: true,
            animation: false,
            scales: {
              x: {
                grid: { display: false },
                ticks: { font: { size: 9 }, color: "#6b7280" },
              },
              y: {
                beginAtZero: true,
                border: { display: true, color: "#374151" },
                grid: { color: "#e5e7eb", drawTicks: false },
                ticks: { font: { size: 8 }, color: "#9ca3af", padding: 4 },
              },
            },
            plugins: {
              legend: ns > 1 ? { position: "bottom" as const, labels: { boxWidth: 10, padding: 8, font: { size: 9 } } } : { display: false },
              title: d.title ? { display: true, text: d.title, font: { size: 11 }, padding: { bottom: 8 } } : undefined,
              tooltip: { enabled: false },
            },
          },
        })
      }
    } catch (e: any) {
      console.error("Chart render error:", e)
      setChartValidationError(e?.message || "Failed to render preview")
    }
  }, [d.labels, d.datasets, d.title, d.barBorderRadius, d.showValues, colors])

  useEffect(() => {
    renderChart()
    return () => {
      if (chartRef.current) {
        chartRef.current.destroy()
        chartRef.current = null
      }
    }
  }, [renderChart])

  const updateLabel = (i: number, val: string) => {
    const next = d.labels.map((l, j) => j === i ? val : l)
    onUpdate(block.id, { labels: next })
  }

  const addLabel = () => {
    const next = [...d.labels, `Item ${d.labels.length + 1}`]
    const updatedSeries = d.datasets.map((ds) => ({ ...ds, data: [...ds.data, 0] }))
    onUpdate(block.id, { labels: next, datasets: updatedSeries })
  }

  const removeLabel = (i: number) => {
    if (d.labels.length <= 1) return
    const next = d.labels.filter((_, j) => j !== i)
    const updatedSeries = d.datasets.map((ds) => ({ ...ds, data: ds.data.filter((_, j) => j !== i) }))
    onUpdate(block.id, { labels: next, datasets: updatedSeries })
  }

  const updateDatasetLabel = (i: number, val: string) => {
    const next = d.datasets.map((ds, j) => j === i ? { ...ds, label: val } : ds)
    onUpdate(block.id, { datasets: next })
  }

  const updateDataValue = (seriesIdx: number, labelIdx: number, val: string) => {
    const num = parseFloat(val)
    if (isNaN(num)) return
    const next = d.datasets.map((ds, j) => {
      if (j !== seriesIdx) return ds
      const newData = [...ds.data]
      newData[labelIdx] = num
      return { ...ds, data: newData }
    })
    onUpdate(block.id, { datasets: next })
  }

  const addDataset = () => {
    const newColors = [...colors, defaultChartColors[d.datasets.length % defaultChartColors.length]]
    const next = [...d.datasets, { label: `Series ${d.datasets.length + 1}`, data: d.labels.map(() => 0) }]
    onUpdate(block.id, { datasets: next, colors: newColors.slice(0, next.length) })
  }

  const removeDataset = (i: number) => {
    const newColors = colors.filter((_, j) => j !== i)
    onUpdate(block.id, { datasets: d.datasets.filter((_, j) => j !== i), colors: newColors })
  }

  const updateColor = (i: number, color: string) => {
    const newColors = colors.map((c, j) => j === i ? color : c)
    onUpdate(block.id, { colors: newColors })
  }

  return (
    <FieldGroup>
      <Field orientation="horizontal">
        <FieldLabel>Title</FieldLabel>
        <FieldContent>
          <div className="flex items-center gap-2">
            <Input
              value={d.title}
              onChange={(e) => onUpdate(block.id, { title: e.target.value })}
              placeholder="Chart title"
              className="flex-1"
            />
            <Button variant="outline" size="xs" onClick={() => {
              onUpdate(block.id, {
                labels: ["Jan", "Feb", "Mar", "Apr"],
                datasets: [{ label: "Sales", data: [30, 45, 25, 60] }],
                colors: defaultChartColors.slice(0, 1),
                title: "",
                caption: "",
                barBorderRadius: 1,
                showValues: false,
              })
            }}><Plus className="size-3" /> Sample</Button>
          </div>
        </FieldContent>
      </Field>
      <Field>
        <FieldLabel>
          <div className="flex items-center justify-between mb-1">
            <span>Data Table</span>
            <div className="flex items-center gap-1">
              <Button variant="outline" size="xs" onClick={addLabel}>
                <Plus className="size-3" /> Label
              </Button>
              <Button variant="outline" size="xs" onClick={addDataset}>
                <Plus className="size-3" /> Series
              </Button>
            </div>
          </div>
        </FieldLabel>
        <FieldContent>
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr>
                  <th className="p-1 text-left font-medium text-muted-foreground w-[140px]">Series</th>
                  {d.labels.map((label, i) => (
                    <th key={i} className="p-1 align-top">
                      <div className="relative">
                        <Input
                          value={label}
                          onChange={(e) => updateLabel(i, e.target.value)}
                          className="h-7 text-xs font-mono pr-6"
                          placeholder="Label"
                        />
                        {d.labels.length > 1 && (
                          <button
                            type="button"
                            onClick={() => removeLabel(i)}
                            className="absolute right-1 top-1/2 -translate-y-1/2 size-4 flex items-center justify-center rounded hover:bg-muted text-muted-foreground hover:text-foreground transition-colors"
                          >
                            <X className="size-3" />
                          </button>
                        )}
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {d.datasets.map((ds, i) => (
                  <tr key={i}>
                    <td className="p-1">
                      <div className="flex items-center gap-1.5">
                        <ColorPicker
                          value={colors[i] || defaultChartColors[i]}
                          onChange={(color) => updateColor(i, color)}
                        />
                        <div className="relative flex-1 min-w-0">
                          <Input
                            value={ds.label}
                            onChange={(e) => updateDatasetLabel(i, e.target.value)}
                            placeholder="Series name"
                            className="h-7 text-xs pr-6"
                          />
                          {d.datasets.length > 1 && (
                            <button
                              type="button"
                              onClick={() => removeDataset(i)}
                              className="absolute right-1 top-1/2 -translate-y-1/2 size-4 flex items-center justify-center rounded hover:bg-muted text-muted-foreground hover:text-foreground transition-colors"
                            >
                              <X className="size-3" />
                            </button>
                          )}
                        </div>
                      </div>
                    </td>
                    {d.labels.map((_, j) => (
                      <td key={j} className="p-1">
                        <Input
                          type="number"
                          value={ds.data[j] ?? 0}
                          onChange={(e) => updateDataValue(i, j, e.target.value)}
                          className="h-7 text-xs font-mono text-center"
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </FieldContent>
      </Field>
      <Field orientation="horizontal">
        <FieldLabel>Caption</FieldLabel>
        <FieldContent><Input value={d.caption} onChange={(e) => onUpdate(block.id, { caption: e.target.value })} placeholder="Figure caption (optional)" /></FieldContent>
      </Field>
      <Field orientation="horizontal">
        <FieldLabel>Design</FieldLabel>
        <FieldContent>
          <div className="flex items-center gap-4">
            <label className="flex items-center gap-2 text-xs text-muted-foreground">
              <span>Corner radius</span>
              <Input
                type="number"
                min={0}
                max={10}
                value={d.barBorderRadius ?? 1}
                onChange={(e) => onUpdate(block.id, { barBorderRadius: parseFloat(e.target.value) || 0 })}
                className="h-7 w-16 text-xs font-mono text-center"
              />
              <span className="text-[10px]">pt</span>
            </label>
            <label className="flex items-center gap-1.5 text-xs text-muted-foreground cursor-pointer">
              <input
                type="checkbox"
                checked={d.showValues ?? false}
                onChange={(e) => onUpdate(block.id, { showValues: e.target.checked })}
                className="rounded border-input"
              />
              Show values on bars
            </label>
          </div>
        </FieldContent>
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
            <canvas ref={canvasRef} className="w-full max-h-48 border rounded-lg bg-white dark:bg-neutral-900" />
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
    case "barchart": return { title: "", labels: ["A", "B", "C"], datasets: [{ label: "Dataset", data: [1, 2, 3] }], caption: "", colors: ["#3B82F6", "#EF4444", "#22C55E", "#EAB308", "#A855F7", "#F97316", "#EC4899", "#14B8A6"], barBorderRadius: 1, showValues: false }
    case "group": return { title: "", blocks: [] }
  }
}
