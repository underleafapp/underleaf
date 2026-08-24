import { useState, type CSSProperties } from "react"
import { CodeIcon, TextAaIcon } from "@phosphor-icons/react"
import { RichTextEditor } from "@/components/rich-text-editor"
import { TextareaBorderless } from "@/components/ui/textarea-borderless"
import { cn } from "@/lib/utils"

import { useActiveBlockActions, type ActiveBlockActions } from "@/components/active-block-actions"

interface MarkdownEditorProps {
  value: string
  onChange: (value: string) => void
  placeholder?: string
  /** Optional font stack mirroring the block's PDF font in the editor. */
  style?: CSSProperties
  /** Enter pressed with the caret at the end (source mode). Return true if handled. */
  onSubmitAtEnd?: () => boolean
  /** Backspace pressed on an empty value. Return true if handled. */
  onDeleteEmpty?: () => boolean
  /** Inline renders no resting chrome: the mode toggle is hover-revealed and the surface hugs the document flow. */
  variant?: "default" | "inline"
  minHeight?: string
}

function handleFocusSubmitKeys(
  event: React.KeyboardEvent<HTMLTextAreaElement>,
  activeActions?: ActiveBlockActions | null,
  onSubmitAtEnd?: () => boolean,
  onDeleteEmpty?: () => boolean,
): boolean {
  if (event.nativeEvent.isComposing || event.metaKey || event.ctrlKey) return false
  const ta = event.currentTarget
  const start = ta.selectionStart
  const end = ta.selectionEnd
  const val = ta.value

  if (event.key === "Enter" && !event.shiftKey) {
    if (activeActions?.splitCurrentBlock) {
      const before = val.slice(0, start)
      const after = val.slice(end)
      activeActions.splitCurrentBlock(before, after, "paragraph")
      event.preventDefault()
      return true
    }
    if (onSubmitAtEnd && start === end && end === val.length) {
      if (onSubmitAtEnd()) {
        event.preventDefault()
        return true
      }
    }
  }

  if (event.key === "Backspace") {
    if (start === 0 && end === 0) {
      if (val.length === 0) {
        if (onDeleteEmpty && onDeleteEmpty()) {
          event.preventDefault()
          return true
        }
        if (activeActions) {
          activeActions.removeCurrentBlock()
          event.preventDefault()
          return true
        }
      } else if (activeActions?.mergeWithPreviousBlock) {
        activeActions.mergeWithPreviousBlock(val)
        event.preventDefault()
        return true
      }
    }
  }

  return false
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

export function MarkdownEditor({ value, onChange, placeholder, style, onSubmitAtEnd, onDeleteEmpty, variant = "default", minHeight }: MarkdownEditorProps) {
  const activeActions = useActiveBlockActions()
  const [mode, setMode] = useState<"rich" | "source">("rich")
  const inline = variant === "inline"

  return (
    <div className={cn("relative w-full min-w-0", inline && "group/md")}>
      {!inline && (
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
      )}
      {inline && (
        <div className="absolute right-1.5 top-1.5 z-10 flex items-center gap-0.5 opacity-0 transition-opacity focus-within:opacity-100 group-hover/md:opacity-100">
          <button
            type="button"
            onClick={() => setMode("rich")}
            aria-label="Rich text mode"
            aria-pressed={mode === "rich"}
            title="Rich text"
            className={cn(
              "flex size-6 items-center justify-center rounded-md bg-background/80 backdrop-blur transition-colors",
              mode === "rich" ? "text-foreground" : "text-muted-foreground hover:text-foreground",
            )}
          >
            <TextAaIcon className="size-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setMode("source")}
            aria-label="Markdown source mode"
            aria-pressed={mode === "source"}
            title="Markdown source"
            className={cn(
              "flex size-6 items-center justify-center rounded-md bg-background/80 backdrop-blur transition-colors",
              mode === "source" ? "text-foreground" : "text-muted-foreground hover:text-foreground",
            )}
          >
            <CodeIcon className="size-3.5" />
          </button>
        </div>
      )}
      {mode === "rich" ? (
        <RichTextEditor
          value={value}
          onChange={onChange}
          placeholder={placeholder}
          style={style}
          minHeight={inline ? (minHeight ?? "72px") : minHeight}
          onSubmitAtEnd={onSubmitAtEnd}
          onDeleteEmpty={onDeleteEmpty}
          hideMenuBar={inline}
        />
      ) : (
        <TextareaBorderless
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className="min-h-[100px] w-full"
          onKeyDown={(event) => {
            handleTabKey(event)
            if (event.defaultPrevented) return
            handleFocusSubmitKeys(
              event,
              activeActions,
              onSubmitAtEnd,
              onDeleteEmpty,
            )
          }}
          style={style}
        />
      )}
    </div>
  )
}
