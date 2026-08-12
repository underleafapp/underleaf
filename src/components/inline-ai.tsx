import { useState } from "react"
import { ArrowsClockwiseIcon, CheckCircleIcon, ListDashesIcon, GraduationCapIcon, CursorIcon, SpinnerGapIcon, XIcon, CheckIcon, CaretUpIcon, CaretDownIcon } from "@phosphor-icons/react"
import { toast } from "sonner"
import { Analytics } from "@/lib/analytics"
import { getApiUrl } from "@/lib/api-url"
import { captureSentryException } from "@/lib/sentry"
import { deepEqual } from "@/lib/diff-utils"
import { Button } from "@/components/ui/button"
import { InputBorderless } from "@/components/ui/input-borderless"

const INLINE_AI_ACTIONS = [
  { id: "rewrite", label: "Rewrite", icon: ArrowsClockwiseIcon },
  { id: "grammar", label: "Fix Grammar", icon: CheckCircleIcon },
  { id: "summarize", label: "Summarize", icon: ListDashesIcon },
  { id: "formal", label: "Make Formal", icon: GraduationCapIcon },
] as const

/**
 * Shared fetch/error pipeline for all inline AI variants (text, math,
 * structured). Posts to /api/inline-ai, toasts + reports failures, and
 * returns the parsed response body (or null on any error).
 */
function useInlineAiRun(context?: string, analyticsId?: (action: string) => string) {
  const [loading, setLoading] = useState<string | null>(null)

  const run = async (
    action: string,
    opts: { text: string; prompt?: string },
  ): Promise<Record<string, unknown> | null> => {
    Analytics.inlineAiAction(analyticsId ? analyticsId(action) : action)
    setLoading(action)
    try {
      const body: Record<string, string> = { text: opts.text, action, context: context || "text" }
      if (opts.prompt) body.prompt = opts.prompt
      const res = await fetch(getApiUrl("/api/inline-ai"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      })
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string; detail?: string }
        const msg = err.error || "AI request failed"
        throw new Error(err.detail ? `${msg}: ${err.detail}` : msg)
      }
      return (await res.json()) as Record<string, unknown>
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      toast.error(msg)
      captureSentryException(err instanceof Error ? err : new Error(String(err)), { context: "inlineAi" })
      return null
    } finally {
      setLoading(null)
    }
  }

  return { loading, run }
}

export function InlineAiActions({ text, onResult, context }: { text: string; onResult: (newText: string) => void; context?: string }) {
  const { loading, run } = useInlineAiRun(context)
  const [proposedChange, setProposedChange] = useState<{ original: string; proposed: string } | null>(null)
  const [customPrompt, setCustomPrompt] = useState("")
  const hasText = text.trim().length > 0

  const handleAction = async (action: string, prompt?: string) => {
    if (!hasText && action !== "custom") return
    const data = await run(action, { text, prompt })
    if (!data) return
    const result = data.result
    if (typeof result === "string" && result) {
      if (result !== text) {
        setProposedChange({ original: text, proposed: result })
      } else {
        toast.success("No changes suggested")
      }
    }
  }

  const handleAccept = () => {
    if (proposedChange) {
      onResult(proposedChange.proposed)
      setProposedChange(null)
    }
  }

  const handleReject = () => {
    setProposedChange(null)
  }

  return (
    <div className="space-y-2 mb-2">
      <div className="flex items-center gap-1.5 flex-wrap">
        {hasText && INLINE_AI_ACTIONS.map((action) => {
          const Icon = action.icon
          return (
            <Button
              key={action.id}
              variant="outline"
              size="xs"
              onClick={() => handleAction(action.id)}
              disabled={loading !== null || proposedChange !== null}
              className="text-xs"
            >
              {loading === action.id ? (
                <SpinnerGapIcon className="size-3 animate-spin" data-icon="inline-start" />
              ) : (
                <Icon className="size-3" data-icon="inline-start" />
              )}
              {action.label}
            </Button>
          )
        })}
      </div>
      <div className="flex items-center gap-2">
        <InputBorderless
          value={customPrompt}
          onChange={(e) => setCustomPrompt(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && customPrompt.trim()) {
              handleAction("custom", customPrompt.trim())
              setCustomPrompt("")
            }
          }}
          placeholder="Describe what you want..."
          className="flex-1 h-8 px-2 text-xs font-mono"
        />
        <Button
          variant="default"
          size="sm"
          onClick={() => {
            if (customPrompt.trim()) {
              handleAction("custom", customPrompt.trim())
              setCustomPrompt("")
            }
          }}
          disabled={loading !== null || !customPrompt.trim()}
        >
          {loading === "custom" ? <SpinnerGapIcon className="size-3 animate-spin" /> : <CursorIcon className="size-3" />}
          Go
        </Button>
      </div>
      {proposedChange && (
        <InlineAiDiffReview
          original={proposedChange.original}
          proposed={proposedChange.proposed}
          onAccept={handleAccept}
          onReject={handleReject}
        />
      )}
    </div>
  )
}

export function MathInlineAi({ text, onResult }: { text: string; onResult: (newText: string) => void }) {
  const { loading, run } = useInlineAiRun("math", () => "math-ai")
  const [prompt, setPrompt] = useState("")
  const [proposedChange, setProposedChange] = useState<{ original: string; proposed: string } | null>(null)
  const isEmpty = !text.trim()

  const handleSubmit = async () => {
    const trimmed = prompt.trim()
    if (!trimmed || loading || proposedChange) return
    const data = await run("custom", { text, prompt: trimmed })
    if (!data) return
    const result = data.result
    if (typeof result === "string" && result) {
      if (result !== text) {
        setProposedChange({ original: text, proposed: result })
      } else {
        toast.success("No changes suggested")
      }
    }
  }

  return (
    <div className="space-y-2 mb-2">
      <div className="flex items-center gap-2">
        <InputBorderless
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") handleSubmit()
          }}
          placeholder={isEmpty ? "Describe the equation you want... e.g. quadratic formula" : "Describe how to change the equation..."}
          className="flex-1 h-8 px-2 text-xs font-mono"
        />
        <Button
          variant="default"
          size="sm"
          onClick={handleSubmit}
          disabled={Boolean(loading) || !prompt.trim() || proposedChange !== null}
        >
          {loading ? <SpinnerGapIcon className="size-3 animate-spin" /> : <CursorIcon className="size-3" />}
          {isEmpty ? "Generate" : "Go"}
        </Button>
      </div>
      {proposedChange && (
        <InlineAiDiffReview
          original={proposedChange.original}
          proposed={proposedChange.proposed}
          onAccept={() => {
            onResult(proposedChange.proposed)
            setProposedChange(null)
          }}
          onReject={() => setProposedChange(null)}
        />
      )}
    </div>
  )
}

export function InlineStructuredAi({
  context,
  text,
  display,
  hasData,
  current,
  displayProposed,
  onApply,
}: {
  context: "table" | "chart"
  /** JSON serialization of the current AI-owned fields (may be "" when empty). */
  text: string
  /** Human-readable rendering of the current state, shown as the diff baseline. */
  display: string
  /** Whether the block currently holds meaningful data (controls preset visibility). */
  hasData: boolean
  /** Current AI-owned fields, used to detect no-op results. */
  current: Record<string, unknown>
  /** Renders validated AI output for the diff review. */
  displayProposed: (data: Record<string, unknown>) => string
  /** Applies validated AI data (partial block update). */
  onApply: (data: Record<string, unknown>) => void
}) {
  const { loading, run } = useInlineAiRun(context, () => `${context}-ai`)
  const [proposedChange, setProposedChange] = useState<{ original: string; proposed: string; data: Record<string, unknown> } | null>(null)
  const [customPrompt, setCustomPrompt] = useState("")

  const handleAction = async (action: string, prompt?: string) => {
    if (!hasData && action !== "custom") return
    const data = await run(action, { text, prompt })
    if (!data || typeof data.data !== "object" || data.data === null) return
    const proposed = data.data as Record<string, unknown>
    if (deepEqual(proposed, current)) {
      toast.success("No changes suggested")
      return
    }
    setProposedChange({ original: display, proposed: displayProposed(proposed), data: proposed })
  }

  return (
    <div className="space-y-2 mb-2">
      <div className="flex items-center gap-1.5 flex-wrap">
        {hasData && INLINE_AI_ACTIONS.map((action) => {
          const Icon = action.icon
          return (
            <Button
              key={action.id}
              variant="outline"
              size="xs"
              onClick={() => handleAction(action.id)}
              disabled={loading !== null || proposedChange !== null}
              className="text-xs"
            >
              {loading === action.id ? (
                <SpinnerGapIcon className="size-3 animate-spin" data-icon="inline-start" />
              ) : (
                <Icon className="size-3" data-icon="inline-start" />
              )}
              {action.label}
            </Button>
          )
        })}
      </div>
      <div className="flex items-center gap-2">
        <InputBorderless
          value={customPrompt}
          onChange={(e) => setCustomPrompt(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && customPrompt.trim()) {
              handleAction("custom", customPrompt.trim())
              setCustomPrompt("")
            }
          }}
          placeholder="Describe what you want..."
          className="flex-1 h-8 px-2 text-xs font-mono"
        />
        <Button
          variant="default"
          size="sm"
          onClick={() => {
            if (customPrompt.trim()) {
              handleAction("custom", customPrompt.trim())
              setCustomPrompt("")
            }
          }}
          disabled={loading !== null || !customPrompt.trim()}
        >
          {loading === "custom" ? <SpinnerGapIcon className="size-3 animate-spin" /> : <CursorIcon className="size-3" />}
          Go
        </Button>
      </div>
      {proposedChange && (
        <InlineAiDiffReview
          original={proposedChange.original}
          proposed={proposedChange.proposed}
          onAccept={() => {
            onApply(proposedChange.data)
            setProposedChange(null)
          }}
          onReject={() => setProposedChange(null)}
        />
      )}
    </div>
  )
}

export function InlineAiDiffReview({
  original,
  proposed,
  onAccept,
  onReject,
}: {
  original: string
  proposed: string
  onAccept: () => void
  onReject: () => void
}) {
  const [expanded, setExpanded] = useState(true)

  return (
    <div className="rounded-lg border bg-card text-card-foreground shadow-xs">
      <div className="flex items-center justify-between gap-2 px-3 py-2">
        <button type="button"
          onClick={() => setExpanded(!expanded)}
          className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
        >
          {expanded ? <CaretUpIcon className="size-3" /> : <CaretDownIcon className="size-3" />}
          AI suggested edit
        </button>
        <div className="flex items-center">
          <Button
            variant="outline"
            size="xs"
            onClick={onReject}
            className="rounded-r-none border-r-0"
          >
            <XIcon weight="regular" className="size-3" />
            Undo
          </Button>
          <div className="w-px self-stretch bg-border" />
          <Button
            variant="outline"
            size="xs"
            onClick={onAccept}
            className="rounded-l-none bg-green-500/10 text-green-600 hover:bg-green-500/20 dark:bg-green-500/20 dark:text-green-400 dark:hover:bg-green-500/30 border-green-500/20"
          >
            <CheckIcon weight="regular" className="size-3" />
            Keep
          </Button>
        </div>
      </div>
      {expanded && (original || proposed) && (
        <div className="px-3 pb-2 space-y-1.5">
          {original && (
            <div className="text-xs font-mono bg-red-500/10 rounded-md p-2 border border-red-500/20 text-red-700 dark:text-red-300 line-through whitespace-pre-wrap">
              {original}
            </div>
          )}
          {proposed && (
            <div className="text-xs font-mono bg-green-500/10 rounded-md p-2 border border-green-500/20 text-green-700 dark:text-green-300 whitespace-pre-wrap">
              {proposed}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
