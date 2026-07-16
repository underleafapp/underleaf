import { useState, useRef } from "react"
import ReactMarkdown from "react-markdown"
import remarkGfm from "remark-gfm"
import { format } from "date-fns"
import { CalendarIcon } from "lucide-react"
import { Field, FieldGroup, FieldLabel, FieldContent } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import {
  Select, SelectTrigger, SelectValue, SelectContent, SelectGroup, SelectItem,
} from "@/components/ui/select"
import { Button } from "@/components/ui/button"
import { Slider } from "@/components/ui/slider"
import { Calendar } from "@/components/ui/calendar"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { cn } from "@/lib/utils"
import type { Block, CoverBlockData, SectionBlockData, CodeBlockData, ImageBlockData, ProblemBlockData, TableBlockData } from "@/types/block"

interface BlockEditorProps {
  block: Block
  onUpdate: (id: string, data: Partial<Block["data"]>) => void
}

export function BlockEditor({ block, onUpdate }: BlockEditorProps) {
  switch (block.type) {
    case "cover":
      return <CoverEditor block={block} onUpdate={onUpdate} />
    case "section":
      return <SectionEditor block={block} onUpdate={onUpdate} />
    case "code":
      return <CodeEditor block={block} onUpdate={onUpdate} />
    case "image":
      return <ImageEditor block={block} onUpdate={onUpdate} />
    case "problem":
      return <ProblemEditor block={block} onUpdate={onUpdate} />
    case "table":
      return <TableEditor block={block} onUpdate={onUpdate} />
  }
}

function CoverEditor({ block, onUpdate }: BlockEditorProps) {
  const d = block.data as CoverBlockData
  const date = d.date ? new Date(d.date + "T00:00:00") : undefined
  return (
    <div className="max-w-xl">
      <FieldGroup>
        <Field><FieldLabel>Title</FieldLabel><FieldContent><Input value={d.title} onChange={(e) => onUpdate(block.id, { title: e.target.value })} placeholder="Assignment title" /></FieldContent></Field>
        <Field><FieldLabel>Author</FieldLabel><FieldContent><Input value={d.author} onChange={(e) => onUpdate(block.id, { author: e.target.value })} placeholder="Your name" /></FieldContent></Field>
        <Field><FieldLabel>Registration Number (optional)</FieldLabel><FieldContent><Input value={d.registrationNumber} onChange={(e) => onUpdate(block.id, { registrationNumber: e.target.value })} placeholder="e.g. 2021CSBXXXX" /></FieldContent></Field>
        <Field><FieldLabel>Subject</FieldLabel><FieldContent><Input value={d.subject} onChange={(e) => onUpdate(block.id, { subject: e.target.value })} placeholder="e.g. Data Structures" /></FieldContent></Field>
        <Field><FieldLabel>College</FieldLabel><FieldContent><Input value={d.college} onChange={(e) => onUpdate(block.id, { college: e.target.value })} placeholder="College name" /></FieldContent></Field>
        <Field><FieldLabel>Date</FieldLabel><FieldContent>
          <Popover>
            <PopoverTrigger asChild>
              <Button
                variant="outline"
                className={cn(
                  "w-full justify-start text-left font-normal",
                  !date && "text-muted-foreground"
                )}
              >
                <CalendarIcon className="mr-2 size-4 shrink-0" />
                {date ? format(date, "PPP") : <span>Pick a date</span>}
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-auto p-0">
              <Calendar
                mode="single"
                selected={date}
                onSelect={(d) => onUpdate(block.id, { date: d ? format(d, "yyyy-MM-dd") : "" })}
                initialFocus
              />
            </PopoverContent>
          </Popover>
        </FieldContent></Field>
      </FieldGroup>
    </div>
  )
}

function SectionEditor({ block, onUpdate }: BlockEditorProps) {
  const d = block.data as SectionBlockData
  const [preview, setPreview] = useState(false)
  return (
    <div className="max-w-xl">
      <FieldGroup>
        <Field><FieldLabel>Heading</FieldLabel><FieldContent><Input value={d.heading} onChange={(e) => onUpdate(block.id, { heading: e.target.value })} placeholder="Section heading" /></FieldContent></Field>
        <Field>
          <FieldLabel>
            <div className="flex items-center justify-between w-full">
              <span>Content</span>
              <Button
                variant="outline"
                size="xs"
                onClick={() => setPreview(!preview)}
                className={cn(preview && "bg-accent")}
              >
                {preview ? "Edit" : "Preview"}
              </Button>
            </div>
          </FieldLabel>
          <FieldContent>
            {preview ? (
              <div className="min-h-[200px] rounded-md border border-input bg-transparent px-3 py-2 text-sm prose prose-sm max-w-none prose-pre:bg-muted prose-code:before:content-none prose-code:after:content-none">
                <ReactMarkdown remarkPlugins={[remarkGfm]}>{d.content || "*Nothing to preview*"}</ReactMarkdown>
              </div>
            ) : (
              <Textarea value={d.content} onChange={(e) => onUpdate(block.id, { content: e.target.value })} placeholder="Write content here... (supports markdown)" className="min-h-[200px]" />
            )}
          </FieldContent>
        </Field>
      </FieldGroup>
    </div>
  )
}

const languageItems = [
  { label: "Python", value: "python" },
  { label: "JavaScript", value: "javascript" },
  { label: "TypeScript", value: "typescript" },
  { label: "Java", value: "java" },
  { label: "C++", value: "cpp" },
  { label: "C", value: "c" },
  { label: "Go", value: "go" },
  { label: "Rust", value: "rust" },
  { label: "Bash", value: "bash" },
  { label: "SQL", value: "sql" },
  { label: "HTML", value: "html" },
  { label: "CSS", value: "css" },
]

function CodeEditor({ block, onUpdate }: BlockEditorProps) {
  const d = block.data as CodeBlockData
  return (
    <div className="max-w-xl">
      <FieldGroup>
        <Field><FieldLabel>Language</FieldLabel>
          <FieldContent>
            <Select items={languageItems} value={d.language} onValueChange={(v) => onUpdate(block.id, { language: v ?? "" })}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent><SelectGroup>{languageItems.map((item) => (<SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>))}</SelectGroup></SelectContent>
            </Select>
          </FieldContent>
        </Field>
        <Field><FieldLabel>Code</FieldLabel><FieldContent><Textarea value={d.code} onChange={(e) => onUpdate(block.id, { code: e.target.value })} placeholder="Paste your code here..." className="min-h-[300px] font-mono" spellCheck={false} /></FieldContent></Field>
        <Field><FieldLabel>Caption (optional)</FieldLabel><FieldContent><Input value={d.caption} onChange={(e) => onUpdate(block.id, { caption: e.target.value })} placeholder="e.g. Figure 1: Implementation of binary search" /></FieldContent></Field>
      </FieldGroup>
    </div>
  )
}

function ImageEditor({ block, onUpdate }: BlockEditorProps) {
  const d = block.data as ImageBlockData
  const inputRef = useRef<HTMLInputElement>(null)

  const handleClick = () => {
    inputRef.current?.click()
  }

  const loadFile = (file: File) => {
    if (!file.type.startsWith("image/")) return
    const preview = URL.createObjectURL(file)
    onUpdate(block.id, { file, preview } as any)
  }

  const handleFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    loadFile(file)
    e.target.value = ""
  }

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
  }

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    const file = e.dataTransfer.files?.[0]
    if (file) loadFile(file)
  }

  return (
    <div className="max-w-xl">
      <FieldGroup>
        <Field><FieldLabel>Screenshot</FieldLabel>
          <FieldContent>
            <input
              ref={inputRef}
              type="file"
              accept="image/*"
              onChange={handleFile}
              className="hidden"
            />
            <div
              onClick={handleClick}
              onDragOver={handleDragOver}
              onDrop={handleDrop}
              className="border-2 border-dashed rounded-lg p-8 text-center hover:border-muted-foreground/50 transition-colors cursor-pointer"
            >
              {d.preview ? (
                <img src={d.preview} alt="Upload preview" className="max-h-64 mx-auto rounded" />
              ) : (
                <p className="text-sm text-muted-foreground">Drop a screenshot here or click to upload</p>
              )}
            </div>
          </FieldContent>
        </Field>
        <Field><FieldLabel>Width</FieldLabel><FieldContent>
          <Slider
            value={parseInt(d.width)}
            onValueChange={(v: number) => onUpdate(block.id, { width: `${v}%` })}
          />
        </FieldContent></Field>
        <Field><FieldLabel>Caption (optional)</FieldLabel><FieldContent><Input value={d.caption} onChange={(e) => onUpdate(block.id, { caption: e.target.value })} placeholder="e.g. Screenshot of program output" /></FieldContent></Field>
      </FieldGroup>
    </div>
  )
}

function ProblemEditor({ block, onUpdate }: BlockEditorProps) {
  const d = block.data as ProblemBlockData
  return (
    <div className="max-w-xl">
      <FieldGroup>
        <Field><FieldLabel>Problem Number</FieldLabel><FieldContent><Input type="number" value={d.number} onChange={(e) => onUpdate(block.id, { number: parseInt(e.target.value) || 1 })} className="w-20" /></FieldContent></Field>
        <Field><FieldLabel>Question</FieldLabel><FieldContent><Textarea value={d.question} onChange={(e) => onUpdate(block.id, { question: e.target.value })} placeholder="Problem statement..." className="min-h-[100px]" /></FieldContent></Field>
        <Field><FieldLabel>Solution</FieldLabel><FieldContent><Textarea value={d.solution} onChange={(e) => onUpdate(block.id, { solution: e.target.value })} placeholder="Solution / explanation..." className="min-h-[200px] font-mono" /></FieldContent></Field>
      </FieldGroup>
    </div>
  )
}

function TableEditor({ block, onUpdate }: BlockEditorProps) {
  const d = block.data as TableBlockData
  const headers = d.headers || []
  const rows = d.rows || []
  const numCols = Math.max(headers.length, 1)

  function setCell(ri: number, ci: number, value: string) {
    if (ri === 0) {
      const newHeaders = [...headers]
      newHeaders[ci] = value
      onUpdate(block.id, { headers: newHeaders })
    } else {
      const newRows = rows.map((r) => [...r])
      newRows[ri - 1][ci] = value
      onUpdate(block.id, { rows: newRows })
    }
  }

  function addCol() {
    const newHeaders = [...headers, ""]
    onUpdate(block.id, { headers: newHeaders })
  }

  function removeCol(ci: number) {
    const newHeaders = headers.filter((_, i) => i !== ci)
    const newRows = rows.map((r) => r.filter((_, i) => i !== ci))
    onUpdate(block.id, { headers: newHeaders, rows: newRows })
  }

  function addRow() {
    const newRows = [...rows, Array.from({ length: numCols }, () => "")]
    onUpdate(block.id, { rows: newRows })
  }

  function removeRow(ri: number) {
    const newRows = rows.filter((_, i) => i !== ri)
    onUpdate(block.id, { rows: newRows })
  }

  return (
    <div className="max-w-xl">
      <FieldGroup>
        <Field><FieldLabel>Caption (optional)</FieldLabel><FieldContent><Input value={d.caption} onChange={(e) => onUpdate(block.id, { caption: e.target.value })} placeholder="e.g. Table 1: Student grades" /></FieldContent></Field>
        <Field>
          <FieldLabel>
            <div className="flex items-center justify-between w-full">
              <span>Table</span>
              <label className="flex items-center gap-1.5 text-xs font-normal text-muted-foreground cursor-pointer">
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
            <div className="overflow-x-auto border rounded-lg">
              <table className="w-full border-collapse">
                <thead>
                  <tr className="bg-muted/50">
                    {Array.from({ length: numCols }).map((_, ci) => (
                      <th key={ci} className="border-r border-b p-1 last:border-r-0 font-normal">
                        <div className="flex items-center gap-1">
                          <Input
                            value={headers[ci] || ""}
                            onChange={(e) => setCell(0, ci, e.target.value)}
                            placeholder={`Col ${ci + 1}`}
                            className="h-7 text-xs font-medium border-0 bg-transparent shadow-none focus-visible:ring-0 px-1"
                          />
                          <button
                            onClick={() => removeCol(ci)}
                            className="text-xs text-muted-foreground hover:text-destructive shrink-0"
                          >
                            ×
                          </button>
                        </div>
                      </th>
                    ))}
                    <th className="w-8 p-1 font-normal">
                      <button onClick={addCol} className="text-xs text-primary hover:underline w-full whitespace-nowrap">
                        + Col
                      </button>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row, ri) => (
                    <tr key={ri} className="border-b last:border-b-0">
                      {Array.from({ length: numCols }).map((_, ci) => (
                        <td key={ci} className="border-r p-1 last:border-r-0">
                          <Input
                            value={row[ci] || ""}
                            onChange={(e) => setCell(ri + 1, ci, e.target.value)}
                            placeholder=""
                            className="h-7 text-xs border-0 bg-transparent shadow-none focus-visible:ring-0 px-1"
                          />
                        </td>
                      ))}
                      <td className="w-8 p-1">
                        <button
                          onClick={() => removeRow(ri)}
                          className="text-xs text-muted-foreground hover:text-destructive w-full"
                        >
                          ×
                        </button>
                      </td>
                    </tr>
                  ))}
                  <tr>
                    <td colSpan={numCols + 1} className="p-1">
                      <button onClick={addRow} className="text-xs text-primary hover:underline w-full text-center py-1 whitespace-nowrap">
                        + Row
                      </button>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </FieldContent>
        </Field>
      </FieldGroup>
    </div>
  )
}
