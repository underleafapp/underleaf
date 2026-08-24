import { useCallback, useEffect, useMemo, useState } from "react"
import { createPortal } from "react-dom"
import type { Editor } from "@tiptap/react"
import {
  TextBIcon,
  TextItalicIcon,
  TextStrikethroughIcon,
  TextUnderlineIcon,
  CodeIcon,
  LinkIcon,
  LinkBreakIcon,
  SparkleIcon,
  ArrowsClockwiseIcon,
  CheckCircleIcon,
  ListDashesIcon,
  GraduationCapIcon,
  SpinnerGapIcon,
  NotePencilIcon,
} from "@phosphor-icons/react"
import { InlineAiDiffReview, useInlineAiRun } from "@/components/inline-ai"
import { cn } from "@/lib/utils"

interface BubbleRect {
  left: number
  top: number
  bottom: number
}

const TOOLBAR_WIDTH = 312
const TOOLBAR_HEIGHT = 36

const AI_PRESETS = [
  { id: "rewrite", label: "Rewrite", icon: ArrowsClockwiseIcon },
  { id: "grammar", label: "Fix Grammar", icon: CheckCircleIcon },
  { id: "summarize", label: "Summarize", icon: ListDashesIcon },
  { id: "formal", label: "Make Formal", icon: GraduationCapIcon },
] as const

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max)
}

export function SelectionToolbar({ editor }: { editor: Editor | null }) {
  const [state, setState] = useState<{ rect: BubbleRect | null }>({ rect: null })
  const [marks, setMarks] = useState<Record<string, boolean>>({})
  const [aiOpen, setAiOpen] = useState(false)
  const [aiRange, setAiRange] = useState<{ from: number; to: number; text: string } | null>(null)
  const [proposal, setProposal] = useState<{ original: string; proposed: string } | null>(null)
  const [customPrompt, setCustomPrompt] = useState("")
  const { loading, run } = useInlineAiRun()

  const closeAiPanel = useCallback(() => {
    setAiOpen(false)
    setProposal(null)
    setCustomPrompt("")
  }, [])

  useEffect(() => {
    if (!state.rect && aiOpen) closeAiPanel()
  }, [state.rect, aiOpen, closeAiPanel])

  const sync = useCallback(() => {
    if (!editor || editor.isDestroyed) return
    if (!editor.isFocused) {
      setState((prev) => (prev.rect === null ? prev : { rect: null }))
      return
    }
    const { selection } = editor.state
    if (selection.empty) {
      setState((prev) => (prev.rect === null ? prev : { rect: null }))
      setMarks({})
      return
    }
    try {
      const from = Math.min(selection.from, selection.to)
      const to = Math.max(selection.from, selection.to)
      const start = editor.view.coordsAtPos(from)
      const end = editor.view.coordsAtPos(to)
      setState({
        rect: {
          left: Math.min(start.left, end.left),
          top: Math.min(start.top, end.top),
          bottom: Math.max(start.bottom, end.bottom),
        },
      })
      setMarks({
        bold: editor.isActive("bold"),
        italic: editor.isActive("italic"),
        underline: editor.isActive("underline"),
        strike: editor.isActive("strike"),
        code: editor.isActive("code"),
        highlight: editor.isActive("highlight"),
        link: editor.isActive("link"),
      })
    } catch {
      setState({ rect: null })
    }
  }, [editor])

  useEffect(() => {
    if (!editor || editor.isDestroyed) return
    sync()
    const handler = () => sync()
    editor.on("selectionUpdate", handler)
    editor.on("focus", handler)
    editor.on("blur", handler)
    return () => {
      editor.off("selectionUpdate", handler)
      editor.off("focus", handler)
      editor.off("blur", handler)
    }
  }, [editor, sync])

  useEffect(() => {
    if (!state.rect) return
    let frame: number | null = null
    const reposition = () => {
      if (frame !== null) return
      frame = requestAnimationFrame(() => {
        frame = null
        sync()
      })
    }
    window.addEventListener("resize", reposition)
    window.addEventListener("scroll", reposition, true)
    return () => {
      window.removeEventListener("resize", reposition)
      window.removeEventListener("scroll", reposition, true)
      if (frame !== null) cancelAnimationFrame(frame)
    }
  }, [state.rect, sync])

  const position = useMemo(() => {
    if (!state.rect) return null
    const width = typeof window === "undefined" ? TOOLBAR_WIDTH : window.innerWidth
    const left = clamp(state.rect.left, 8, Math.max(8, width - TOOLBAR_WIDTH - 8))
    let top = state.rect.top - TOOLBAR_HEIGHT - 6
    if (top < 8) top = state.rect.bottom + 6
    return { left, top }
  }, [state.rect])

  const openAi = () => {
    if (!editor || editor.isDestroyed) return
    const { from, to } = editor.state.selection
    const start = Math.min(from, to)
    const end = Math.max(from, to)
    setProposal(null)
    setCustomPrompt("")
    setAiRange({
      from: start,
      to: end,
      text: editor.state.doc.textBetween(start, end, "\n"),
    })
    setAiOpen(true)
  }

  const handleAiAction = async (action: string, prompt?: string) => {
    if (!aiRange || loading) return
    const data = await run(action, { text: aiRange.text, prompt })
    const result = data?.result
    if (typeof result === "string" && result && result !== aiRange.text) {
      setProposal({ original: aiRange.text, proposed: result })
    }
  }

  const acceptProposal = () => {
    if (!proposal || !aiRange || !editor || editor.isDestroyed) return
    editor
      .chain()
      .focus()
      .insertContentAt({ from: aiRange.from, to: aiRange.to }, proposal.proposed)
      .run()
    closeAiPanel()
  }

  if (!editor || editor.isDestroyed || !position || !state.rect) return null

  const runCommand = (fn: () => void) => fn()

  const toggleLink = () => {
    if (editor.isActive("link")) {
      editor.chain().focus().unsetLink().run()
      return
    }
    const url = window.prompt("Enter URL:")
    if (url) editor.chain().focus().setLink({ href: url }).run()
  }

  const buttonClass = (active?: boolean) =>
    cn(
      "flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground cursor-pointer",
      active && "bg-muted text-foreground font-semibold",
    )

  return createPortal(
    <div
      className="fixed z-[70]"
      style={{ left: position.left, top: position.top }}
    >
      <div
        role="toolbar"
        aria-label="Text formatting"
        className="relative flex items-center gap-0.5 rounded-xl border border-border/80 bg-popover/95 p-1 text-popover-foreground shadow-2xl backdrop-blur-md animate-in fade-in zoom-in-95"
        onMouseDown={(event) => event.preventDefault()}
        onPointerDown={(event) => event.preventDefault()}
      >
        <button type="button" className={buttonClass(marks.bold)} title="Bold" aria-label="Bold" aria-pressed={marks.bold} onClick={() => runCommand(() => editor.chain().focus().toggleBold().run())}><TextBIcon className="size-3.5" /></button>
        <button type="button" className={buttonClass(marks.italic)} title="Italic" aria-label="Italic" aria-pressed={marks.italic} onClick={() => runCommand(() => editor.chain().focus().toggleItalic().run())}><TextItalicIcon className="size-3.5" /></button>
        <button type="button" className={buttonClass(marks.underline)} title="Underline" aria-label="Underline" aria-pressed={marks.underline} onClick={() => runCommand(() => editor.chain().focus().toggleUnderline().run())}><TextUnderlineIcon className="size-3.5" /></button>
        <button type="button" className={buttonClass(marks.strike)} title="Strikethrough" aria-label="Strikethrough" aria-pressed={marks.strike} onClick={() => runCommand(() => editor.chain().focus().toggleStrike().run())}><TextStrikethroughIcon className="size-3.5" /></button>
        <button type="button" className={buttonClass(marks.code)} title="Inline code" aria-label="Inline code" aria-pressed={marks.code} onClick={() => runCommand(() => editor.chain().focus().toggleCode().run())}><CodeIcon className="size-3.5" /></button>
        <button type="button" className={buttonClass(marks.highlight)} title="Highlight" aria-label="Highlight" aria-pressed={marks.highlight} onClick={() => runCommand(() => editor.chain().focus().toggleHighlight().run())}><NotePencilIcon className="size-3.5" /></button>
        <span className="mx-0.5 h-5 w-px bg-border" />
        <button type="button" className={buttonClass(marks.link)} title={marks.link ? "Remove link" : "Add link"} aria-label={marks.link ? "Remove link" : "Add link"} aria-pressed={marks.link} onClick={() => runCommand(toggleLink)}>
          {marks.link ? <LinkBreakIcon className="size-3.5" /> : <LinkIcon className="size-3.5" />}
        </button>
        <span className="mx-0.5 h-5 w-px bg-border" />
        <button
          type="button"
          className={buttonClass(aiOpen)}
          title="AI actions"
          aria-label="AI actions"
          aria-expanded={aiOpen}
          onClick={() => (aiOpen ? closeAiPanel() : openAi())}
        >
          <SparkleIcon className="size-3.5" />
        </button>
      </div>
      {aiOpen && (
        <div
          data-testid="selection-ai-panel"
          className="absolute left-0 top-full mt-1 w-64 max-w-[calc(100vw-16px)] space-y-2 rounded-lg border bg-popover p-2 text-popover-foreground shadow-xl"
          onMouseDown={(event) => event.preventDefault()}
        >
          {proposal ? (
            <>
              <InlineAiDiffReview
                original={proposal.original}
                proposed={proposal.proposed}
                onAccept={acceptProposal}
                onReject={() => setProposal(null)}
              />
            </>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-1">
                {AI_PRESETS.map(({ id, label, icon: Icon }) => (
                  <button
                    key={id}
                    type="button"
                    disabled={!!loading}
                    onClick={() => handleAiAction(id)}
                    className="flex items-center gap-1.5 rounded-md border px-2 py-1.5 text-xs font-medium transition-colors hover:bg-muted disabled:opacity-50"
                  >
                    {loading === id ? <SpinnerGapIcon className="size-3 animate-spin" /> : <Icon className="size-3" />}
                    {label}
                  </button>
                ))}
              </div>
              <form
                className="flex items-center gap-1"
                onSubmit={(event) => {
                  event.preventDefault()
                  if (customPrompt.trim()) handleAiAction("custom", customPrompt.trim())
                }}
              >
                <input
                  value={customPrompt}
                  onChange={(event) => setCustomPrompt(event.target.value)}
                  placeholder="Ask AI to edit selection…"
                  aria-label="Custom AI prompt"
                  className="h-7 min-w-0 flex-1 rounded-md border bg-transparent px-2 text-xs outline-none placeholder:text-muted-foreground/60 focus-visible:ring-2 focus-visible:ring-ring/40"
                />
                <button
                  type="submit"
                  disabled={!!loading}
                  aria-label="Run custom AI prompt"
                  className="flex size-7 shrink-0 items-center justify-center rounded-md border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50"
                >
                  {loading === "custom" ? <SpinnerGapIcon className="size-3 animate-spin" /> : <SparkleIcon className="size-3" />}
                </button>
              </form>
            </>
          )}
        </div>
      )}
    </div>,
    document.body,
  )
}
