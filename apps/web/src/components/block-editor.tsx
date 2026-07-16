import { Field, FieldGroup, FieldLabel, FieldContent } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import {
  Select, SelectTrigger, SelectValue, SelectContent, SelectGroup, SelectItem,
} from "@/components/ui/select"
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
  return (
    <div className="max-w-xl">
      <FieldGroup>
        <Field><FieldLabel>Title</FieldLabel><FieldContent><Input value={d.title} onChange={(e) => onUpdate(block.id, { title: e.target.value })} placeholder="Assignment title" /></FieldContent></Field>
        <Field><FieldLabel>Author</FieldLabel><FieldContent><Input value={d.author} onChange={(e) => onUpdate(block.id, { author: e.target.value })} placeholder="Your name" /></FieldContent></Field>
        <Field><FieldLabel>Subject</FieldLabel><FieldContent><Input value={d.subject} onChange={(e) => onUpdate(block.id, { subject: e.target.value })} placeholder="e.g. Data Structures" /></FieldContent></Field>
        <Field><FieldLabel>College</FieldLabel><FieldContent><Input value={d.college} onChange={(e) => onUpdate(block.id, { college: e.target.value })} placeholder="College name" /></FieldContent></Field>
        <Field><FieldLabel>Date</FieldLabel><FieldContent><Input type="date" value={d.date} onChange={(e) => onUpdate(block.id, { date: e.target.value })} /></FieldContent></Field>
      </FieldGroup>
    </div>
  )
}

function SectionEditor({ block, onUpdate }: BlockEditorProps) {
  const d = block.data as SectionBlockData
  return (
    <div className="max-w-xl">
      <FieldGroup>
        <Field><FieldLabel>Heading</FieldLabel><FieldContent><Input value={d.heading} onChange={(e) => onUpdate(block.id, { heading: e.target.value })} placeholder="Section heading" /></FieldContent></Field>
        <Field><FieldLabel>Content</FieldLabel><FieldContent><Textarea value={d.content} onChange={(e) => onUpdate(block.id, { content: e.target.value })} placeholder="Write content here... (supports markdown)" className="min-h-[200px]" /></FieldContent></Field>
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
  return (
    <div className="max-w-xl">
      <FieldGroup>
        <Field><FieldLabel>Screenshot</FieldLabel>
          <FieldContent>
            <div className="border-2 border-dashed rounded-lg p-8 text-center hover:border-muted-foreground/50 transition-colors cursor-pointer">
              {d.preview ? (
                <img src={d.preview} alt="Upload preview" className="max-h-64 mx-auto rounded" />
              ) : (
                <p className="text-sm text-muted-foreground">Drop a screenshot here or click to upload</p>
              )}
            </div>
          </FieldContent>
        </Field>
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
  return (
    <div className="max-w-xl">
      <FieldGroup>
        <Field><FieldLabel>Caption (optional)</FieldLabel><FieldContent><Input value={d.caption} onChange={(e) => onUpdate(block.id, { caption: e.target.value })} placeholder="e.g. Table 1: Student grades" /></FieldContent></Field>
        <Field><FieldLabel>Headers</FieldLabel>
          <FieldContent>
            <div className="flex gap-2">
              {d.headers.map((header: string, i: number) => (
                <Input key={i} value={header} onChange={(e) => {
                  const headers = [...d.headers]
                  headers[i] = e.target.value
                  onUpdate(block.id, { headers })
                }} placeholder={`Column ${i + 1}`} />
              ))}
              <button onClick={() => onUpdate(block.id, { headers: [...d.headers, ""] })} className="text-xs text-primary hover:underline shrink-0">+ Add</button>
            </div>
          </FieldContent>
        </Field>
      </FieldGroup>
    </div>
  )
}
