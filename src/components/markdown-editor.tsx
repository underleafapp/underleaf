import { useState } from "react"
import { RichTextEditor } from "@/components/rich-text-editor"
import { Textarea } from "@/components/ui/textarea"
import { cn } from "@/lib/utils"

interface MarkdownEditorProps {
  value: string
  onChange: (value: string) => void
  placeholder?: string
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

export function MarkdownEditor({ value, onChange, placeholder }: MarkdownEditorProps) {
  const [mode, setMode] = useState<"rich" | "source">("rich")

  return (
    <div>
      <div className="text-[10px] text-muted-foreground mb-3 leading-relaxed flex flex-wrap gap-x-2 gap-y-0.5 items-center">
        <span className="font-semibold text-foreground shrink-0">Supported:</span>
        <span>Headings</span>
        <span className="text-border/60">•</span>
        <span>Bold / Italic</span>
        <span className="text-border/60">•</span>
        <span>Lists</span>
        <span className="text-border/60">•</span>
        <span>Blockquotes</span>
        <span className="text-border/60">•</span>
        <span>Code Blocks</span>
        <span className="text-border/60">•</span>
        <span>Math</span>
        <span className="text-border/60">•</span>
        <span>Links</span>
      </div>
      <div className="flex items-center gap-1 mb-2">
        <button
          type="button"
          onClick={() => setMode("rich")}
          className={cn(
            "px-2.5 py-1 text-xs font-medium rounded-md transition-colors",
            mode === "rich"
              ? "bg-primary text-primary-foreground shadow-xs"
              : "text-muted-foreground hover:text-foreground hover:bg-muted"
          )}
        >
          Rich Text
        </button>
        <button
          type="button"
          onClick={() => setMode("source")}
          className={cn(
            "px-2.5 py-1 text-xs font-medium rounded-md transition-colors",
            mode === "source"
              ? "bg-primary text-primary-foreground shadow-xs"
              : "text-muted-foreground hover:text-foreground hover:bg-muted"
          )}
        >
          Source
        </button>
      </div>
      {mode === "rich" ? (
        <RichTextEditor
          value={value}
          onChange={onChange}
          placeholder={placeholder}
        />
      ) : (
        <Textarea
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className="min-h-[100px]"
          onKeyDown={handleTabKey}
        />
      )}
    </div>
  )
}
