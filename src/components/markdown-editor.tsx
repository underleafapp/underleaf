import { useState, type CSSProperties } from "react"
import { RichTextEditor } from "@/components/rich-text-editor"
import { TextareaBorderless } from "@/components/ui/textarea-borderless"
import { cn } from "@/lib/utils"

interface MarkdownEditorProps {
  value: string
  onChange: (value: string) => void
  placeholder?: string
  /** Optional font stack mirroring the block's PDF font in the editor. */
  style?: CSSProperties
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

export function MarkdownEditor({ value, onChange, placeholder, style }: MarkdownEditorProps) {
  const [mode, setMode] = useState<"rich" | "source">("rich")

  return (
    <div>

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
          style={style}
        />
      ) : (
        <TextareaBorderless
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className="min-h-[100px]"
          onKeyDown={handleTabKey}
          style={style}
        />
      )}
    </div>
  )
}
