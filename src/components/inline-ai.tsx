import { useEffect, useMemo, useReducer, useState } from "react"
import { ArrowsClockwiseIcon, CheckCircleIcon, ListDashesIcon, GraduationCapIcon, LightningIcon, SparkleIcon, ChatCircleTextIcon, EraserIcon, CursorIcon, SpinnerGapIcon, XIcon, CheckIcon, CaretUpIcon, CaretDownIcon } from "@phosphor-icons/react"
import { toast } from "sonner"
import { Analytics } from "@/lib/analytics"
import { captureSentryException } from "@/lib/sentry"
import { normalizeStructuredData } from "@/lib/inline-ai-format"
import { renderMermaid } from "@/lib/mermaid"
import type { MermaidTheme } from "@/lib/mermaid"
import { Button } from "@/components/ui/button"
import { InputBorderless } from "@/components/ui/input-borderless"
import { cn } from "@/lib/utils"
import { diffInlineText } from "@/editor/document/diff"
import { inlineAiService, type InlineAiResponse } from "@/features/inline-ai/inline-ai-service"
import { mermaidProposal, structuredProposal, textProposal, type MermaidProposal, type StructuredProposal, type TextProposal } from "@/features/inline-ai/proposal-adapters"
import { createProposalState, proposalReducer } from "@/features/inline-ai/proposal-state"

const INLINE_AI_ACTIONS = [
  { id: "rewrite", label: "Rewrite", icon: ArrowsClockwiseIcon },
  { id: "grammar", label: "Fix Grammar", icon: CheckCircleIcon },
  { id: "summarize", label: "Summarize", icon: ListDashesIcon },
  { id: "formal", label: "Make Formal", icon: GraduationCapIcon },
] as const

const CODE_AI_ACTIONS = [
  { id: "optimize", label: "Optimize", icon: LightningIcon },
  { id: "simplify", label: "Simplify", icon: SparkleIcon },
  { id: "comment", label: "Add Comments", icon: ChatCircleTextIcon },
  { id: "decomment", label: "Remove Comments", icon: EraserIcon },
] as const

type AiPreset = { id: string; label: string; icon: typeof ArrowsClockwiseIcon }

type InlineAiProposal = TextProposal
type MermaidAiProposal = MermaidProposal

/**
 * Shared fetch/error pipeline for all inline AI variants (text, math,
 * structured). Posts to /api/inline-ai, toasts + reports failures, and
 * returns the parsed response body (or null on any error).
 */
export function useInlineAiRun({ context = "text", analyticsId, sentryContext = "inlineAi" }: {
  context?: string
  analyticsId?: string
  sentryContext?: string
} = {}) {
  const [loading, setLoading] = useState<string | null>(null)

  const run = async (
    action: string,
    opts: { text: string; prompt?: string },
  ): Promise<InlineAiResponse | null> => {
    Analytics.inlineAiAction(analyticsId ?? action)
    setLoading(action)
    try {
      return await inlineAiService.run({ text: opts.text, action, context, prompt: opts.prompt })
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      toast.error(msg)
      captureSentryException(err instanceof Error ? err : new Error(String(err)), { context: sentryContext })
      return null
    } finally {
      setLoading(null)
    }
  }

  return { loading, run }
}

/**
 * Shared preset row + custom prompt + diff review for the text and
 * structured inline AI variants. The variant owns the proposal shape and
 * no-op handling; this component owns the controls UI.
 */
function InlineAiPanel({
  hasData,
  loading,
  proposedChange,
  presets = INLINE_AI_ACTIONS,
  onAction,
  onAccept,
  onReject,
}: {
  /** Whether the block holds meaningful data (controls preset visibility). */
  hasData: boolean
  /** The action currently in flight, or null when idle. */
  loading: string | null
  /** Pending proposal for the diff review, or null. */
  proposedChange: InlineAiProposal | null
  /** Preset actions shown when the block has data. */
  presets?: readonly AiPreset[]
  onAction: (action: string, prompt?: string) => void
  onAccept: () => void
  onReject: () => void
}) {
  const [customPrompt, setCustomPrompt] = useState("")
  const loadingLabel = loading === "custom"
    ? "Working on your request…"
    : `${presets.find((action) => action.id === loading)?.label ?? "Working"}…`

  const submitCustom = () => {
    if (!customPrompt.trim() || loading !== null || proposedChange !== null) return
    onAction("custom", customPrompt.trim())
    setCustomPrompt("")
  }

  return (
    <div className="space-y-1.5" aria-busy={loading !== null}>
      {loading && <InlineAiLoadingState label={loadingLabel} />}
      <div className="flex items-center gap-1.5">
        <InputBorderless
          value={customPrompt}
          onChange={(e) => setCustomPrompt(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") submitCustom()
          }}
          placeholder="Describe what you want..."
          className="flex-1 h-7 px-2 text-xs font-mono rounded-md bg-muted/40"
          disabled={loading !== null || proposedChange !== null}
        />
        <Button
          variant="default"
          size="xs"
          onClick={submitCustom}
          disabled={loading !== null || proposedChange !== null || !customPrompt.trim()}
          className="h-7 px-2 text-xs shrink-0"
        >
          {loading === "custom" ? <SpinnerGapIcon className="size-3 animate-spin" /> : <CursorIcon className="size-3" />}
          Go
        </Button>
      </div>
      {hasData && (
        <div className="flex items-center gap-1 flex-wrap pt-0.5">
          {presets.map((action) => {
            const Icon = action.icon
            return (
              <Button
                key={action.id}
                variant="outline"
                size="xs"
                onClick={() => onAction(action.id)}
                disabled={loading !== null || proposedChange !== null}
                className="h-5 text-[11px] px-1.5 py-0 gap-1 rounded-md font-normal text-muted-foreground hover:text-foreground"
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
      )}
      {proposedChange && (
        <InlineAiDiffReview
          original={proposedChange.original}
          proposed={proposedChange.proposed}
          onAccept={onAccept}
          onReject={onReject}
        />
      )}
    </div>
  )
}

function InlineAiLoadingState({ label }: { label: string }) {
  return (
    <div className="flex items-center gap-1.5 px-1 text-xs text-muted-foreground" role="status" aria-live="polite" data-testid="inline-ai-loading">
      <SpinnerGapIcon className="size-3 animate-spin" aria-hidden="true" />
      <span>{label}</span>
    </div>
  )
}

export function InlineAiActions({ text, onResult, context }: { text: string; onResult: (newText: string) => void; context?: string }) {
  const { loading, run } = useInlineAiRun({ context })
  const [proposalState, dispatchProposal] = useReducer(proposalReducer<InlineAiProposal>, createProposalState())
  const proposedChange = proposalState.proposal
  const hasText = text.trim().length > 0

  const handleAction = async (action: string, prompt?: string) => {
    if (!hasText && action !== "custom") return
    const data = await run(action, { text, prompt })
    if (!data) return
    const proposal = textProposal(text, data.result)
    if (proposal) {
      dispatchProposal({ type: "propose", proposal })
    } else if (typeof data.result === "string" && data.result) {
      toast.success("No changes suggested")
    }
  }

  return (
    <InlineAiPanel
      hasData={hasText}
      loading={loading}
      proposedChange={proposedChange}
      presets={context === "code" ? CODE_AI_ACTIONS : INLINE_AI_ACTIONS}
      onAction={handleAction}
      onAccept={() => {
        if (proposedChange) {
          onResult(proposedChange.proposed)
          dispatchProposal({ type: "clear" })
        }
      }}
      onReject={() => dispatchProposal({ type: "clear" })}
    />
  )
}

export function MathInlineAi({ text, onResult }: { text: string; onResult: (newText: string) => void }) {
  const { loading, run } = useInlineAiRun({ context: "math", analyticsId: "math-ai", sentryContext: "inlineAiMath" })
  const [prompt, setPrompt] = useState("")
  const [proposalState, dispatchProposal] = useReducer(proposalReducer<InlineAiProposal>, createProposalState())
  const proposedChange = proposalState.proposal
  const isEmpty = !text.trim()

  const handleSubmit = async () => {
    const trimmed = prompt.trim()
    if (!trimmed || loading || proposedChange) return
    const data = await run("custom", { text, prompt: trimmed })
    if (!data) return
    const proposal = textProposal(text, data.result)
    if (proposal) {
      dispatchProposal({ type: "propose", proposal })
    } else if (typeof data.result === "string" && data.result) {
      toast.success("No changes suggested")
    }
  }

  return (
    <div className="space-y-1.5" aria-busy={loading !== null}>
      {loading && <InlineAiLoadingState label="Working on your equation…" />}
      <div className="flex items-center gap-1.5">
        <InputBorderless
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") handleSubmit()
          }}
          placeholder={isEmpty ? "Describe the equation you want... e.g. quadratic formula" : "Describe how to change the equation..."}
          className="flex-1 h-7 px-2 text-xs font-mono rounded-md bg-muted/40"
          disabled={Boolean(loading) || proposedChange !== null}
        />
        <Button
          variant="default"
          size="xs"
          onClick={handleSubmit}
          disabled={Boolean(loading) || !prompt.trim() || proposedChange !== null}
          className="h-7 px-2 text-xs shrink-0"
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
            dispatchProposal({ type: "clear" })
          }}
          onReject={() => dispatchProposal({ type: "clear" })}
        />
      )}
    </div>
  )
}

const MERMAID_PRESETS = [
  { id: "simplify", label: "Simplify", prompt: "Simplify this mermaid diagram: remove non-essential nodes, edges, or branches while preserving its core structure and meaning." },
  { id: "expand", label: "Expand", prompt: "Expand this mermaid diagram with additional relevant detail, nodes, edges, or branches while preserving its existing structure and meaning." },
  { id: "fix", label: "Fix Syntax", prompt: "Fix the syntax errors in this mermaid diagram so it renders without errors, preserving the intended structure and meaning." },
] as const

const MAX_MERMAID_AI_RETRIES = 2

/**
 * Inline AI for mermaid blocks. Unlike the text/structured variants, a
 * proposal is only shown once it renders successfully — the model output is
 * validated locally with renderMermaid, retrying with the render error
 * appended to the prompt when it fails. The rendered SVG preview is shown in
 * the diff review, so the user reviews an actual diagram, not just source.
 */
export function MermaidInlineAi({ source, theme, onResult }: {
  source: string
  theme?: MermaidTheme
  onResult: (newSource: string) => void
}) {
  const { run } = useInlineAiRun({
    context: "mermaid",
    analyticsId: "mermaid-ai",
    sentryContext: "inlineAiMermaid",
  })
  const [pending, setPending] = useState(false)
  const [prompt, setPrompt] = useState("")
  const [proposalState, dispatchProposal] = useReducer(proposalReducer<MermaidAiProposal>, createProposalState())
  const proposedChange = proposalState.proposal
  const hasSource = source.trim().length > 0

  const handleSubmit = async (userPrompt: string) => {
    const trimmedPrompt = userPrompt.trim()
    if (!trimmedPrompt || pending || proposedChange) return
    setPending(true)
    let lastPrompt: string | undefined = trimmedPrompt
    let lastAttempt = ""
    let lastError = ""
    try {
      for (let attempt = 0; attempt <= MAX_MERMAID_AI_RETRIES; attempt++) {
        const data = await run("custom", { text: source, prompt: lastPrompt })
        if (!data) return
        const result = data.result
        if (typeof result !== "string" || !result.trim()) {
          lastAttempt = ""
          lastError = "the AI returned an empty diagram"
        } else if (result.trim() === source.trim()) {
          toast.success("No changes suggested")
          return
        } else {
          try {
            const rendered = await renderMermaid(result, theme)
            const proposal = mermaidProposal(source, result, rendered.svg)
            if (proposal) dispatchProposal({ type: "propose", proposal })
            return
          } catch (err) {
            lastAttempt = result
            lastError = err instanceof Error ? err.message : "the diagram failed to render"
          }
        }
        // Retrying blind makes the model re-guess from scratch; feed it the
        // rejected output so it can see what broke.
        lastPrompt = [
          trimmedPrompt,
          `Your previous attempt failed (${lastError}) and was rejected:\n\n${
            lastAttempt.length > 1500 ? `${lastAttempt.slice(0, 1500)}…` : lastAttempt
          }\n\nReturn ONLY valid Mermaid DSL source code.`,
        ].join("\n\n")
      }
      toast.error("The AI produced an invalid diagram")
    } finally {
      setPending(false)
    }
  }

  const submitCustom = () => {
    const trimmed = prompt.trim()
    if (!trimmed || pending || proposedChange !== null) return
    setPrompt("")
    void handleSubmit(trimmed)
  }

  return (
    <div className="space-y-1.5" aria-busy={pending}>
      {pending && <InlineAiLoadingState label="Working on your diagram…" />}
      <div className="flex items-center gap-1.5">
        <InputBorderless
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") submitCustom()
          }}
          placeholder={hasSource ? "Describe how to change the diagram..." : "Describe the diagram you want... e.g. signup flow"}
          className="flex-1 h-7 px-2 text-xs font-mono rounded-md bg-muted/40"
          disabled={pending || proposedChange !== null}
        />
        <Button
          variant="default"
          size="xs"
          onClick={submitCustom}
          disabled={pending || !prompt.trim() || proposedChange !== null}
          className="h-7 px-2 text-xs shrink-0"
        >
          {pending ? <SpinnerGapIcon className="size-3 animate-spin" /> : <CursorIcon className="size-3" />}
          {hasSource ? "Go" : "Generate"}
        </Button>
      </div>
      {hasSource && (
        <div className="flex items-center gap-1 flex-wrap pt-0.5">
          {MERMAID_PRESETS.map((preset) => (
            <Button
              key={preset.id}
              variant="outline"
              size="xs"
              onClick={() => void handleSubmit(preset.prompt)}
              disabled={pending || proposedChange !== null}
              className="h-5 text-[11px] px-1.5 py-0 gap-1 rounded-md font-normal text-muted-foreground hover:text-foreground"
            >
              {pending ? <SpinnerGapIcon className="size-3 animate-spin" data-icon="inline-start" /> : null}
              {preset.label}
            </Button>
          ))}
        </div>
      )}
      {proposedChange && (
        <InlineAiDiffReview
          original={proposedChange.original}
          proposed={proposedChange.proposed}
          preview={proposedChange.preview}
          onAccept={() => {
            onResult(proposedChange.proposed)
            dispatchProposal({ type: "clear" })
          }}
          onReject={() => dispatchProposal({ type: "clear" })}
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
  const { loading, run } = useInlineAiRun({
    context,
    analyticsId: `${context}-ai`,
    sentryContext: context === "table" ? "inlineAiTable" : "inlineAiChart",
  })
  const [proposalState, dispatchProposal] = useReducer(proposalReducer<StructuredProposal>, createProposalState())
  const proposedChange = proposalState.proposal
  const normalizedCurrent = useMemo(() => normalizeStructuredData(context, current), [context, current])

  const handleAction = async (action: string, prompt?: string) => {
    if (!hasData && action !== "custom") return
    const data = await run(action, { text, prompt })
    if (!data || typeof data.data !== "object" || data.data === null) return
    const proposal = structuredProposal(display, normalizedCurrent, data.data, displayProposed, (value) => normalizeStructuredData(context, value))
    if (!proposal) {
      if (data.data && typeof data.data === "object" && !Array.isArray(data.data)) {
      toast.success("No changes suggested")
      }
      return
    }
    dispatchProposal({ type: "propose", proposal })
  }

  return (
    <InlineAiPanel
      hasData={hasData}
      loading={loading}
      proposedChange={proposedChange}
      onAction={handleAction}
      onAccept={() => {
        if (proposedChange) {
          onApply(proposedChange.data)
          dispatchProposal({ type: "clear" })
        }
      }}
      onReject={() => dispatchProposal({ type: "clear" })}
    />
  )
}

export function InlineAiDiffReview({
  original,
  proposed,
  preview,
  onAccept,
  onReject,
}: {
  original: string
  proposed: string
  /** Optional rendered SVG markup shown below the source diff (e.g. a mermaid preview). */
  preview?: string
  onAccept: () => void
  onReject: () => void
}) {
  const [expanded, setExpanded] = useState(true)
  const [viewMode, setViewMode] = useState<"inline" | "stacked">("inline")

  const textDiff = useMemo(() => diffInlineText(original, proposed), [original, proposed])

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
        e.preventDefault()
        onAccept()
      } else if (e.key === "Escape") {
        e.preventDefault()
        onReject()
      }
    }
    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [onAccept, onReject])

  return (
    <div className="overflow-hidden rounded-xl border border-border/70 bg-card/95 text-card-foreground shadow-xs backdrop-blur-xs transition-all">
      <div className="flex items-center justify-between gap-2 border-b border-border/40 bg-muted/30 px-3 py-1.5">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => setExpanded(!expanded)}
            className="flex items-center gap-1.5 text-xs font-medium text-foreground hover:text-primary transition-colors cursor-pointer"
          >
            <SparkleIcon className="size-3.5 text-amber-500 shrink-0" weight="fill" />
            <span className="truncate">AI suggestion</span>
            {expanded ? <CaretUpIcon className="size-3 text-muted-foreground" /> : <CaretDownIcon className="size-3 text-muted-foreground" />}
          </button>
          {expanded && (original || proposed) && (
            <div className="flex items-center rounded-md border border-border/50 bg-background/80 p-0.5 text-[10px]">
              <button
                type="button"
                onClick={() => setViewMode("inline")}
                className={cn(
                  "rounded px-1.5 py-0.5 font-medium transition-colors",
                  viewMode === "inline" ? "bg-muted text-foreground shadow-2xs" : "text-muted-foreground hover:text-foreground"
                )}
                title="Inline changes"
              >
                Inline
              </button>
              <button
                type="button"
                onClick={() => setViewMode("stacked")}
                className={cn(
                  "rounded px-1.5 py-0.5 font-medium transition-colors",
                  viewMode === "stacked" ? "bg-muted text-foreground shadow-2xs" : "text-muted-foreground hover:text-foreground"
                )}
                title="Split comparison"
              >
                Split
              </button>
            </div>
          )}
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <Button
            variant="ghost"
            size="xs"
            onClick={onReject}
            className="h-6 px-2 text-[11px] text-muted-foreground hover:text-destructive hover:bg-destructive/10 rounded-md"
            title="Reject changes (Esc)"
          >
            <XIcon weight="bold" className="size-3" />
            <span>Reject</span>
            <kbd className="ml-1 hidden font-mono text-[9px] text-muted-foreground/70 sm:inline-block">esc</kbd>
          </Button>
          <Button
            variant="default"
            size="xs"
            onClick={onAccept}
            className="h-6 px-2 text-[11px] rounded-md bg-emerald-600 hover:bg-emerald-700 text-white dark:bg-emerald-600 dark:hover:bg-emerald-500 shadow-2xs"
            title="Keep changes (⌘Enter)"
          >
            <CheckIcon weight="bold" className="size-3" />
            <span>Keep</span>
            <kbd className="ml-1 hidden font-mono text-[9px] text-white/80 sm:inline-block">⌘↵</kbd>
          </Button>
        </div>
      </div>
      {expanded && (original || proposed) && (
        <div className="p-3 text-xs leading-relaxed space-y-2">
          {viewMode === "inline" ? (
            <div className="rounded-lg border border-border/40 bg-muted/10 p-2.5 max-h-48 overflow-y-auto whitespace-pre-wrap break-words font-sans selection:bg-primary/20">
              {textDiff.tokens.map((token, i) => {
                if (token.type === "removed") {
                  return (
                    <span
                      key={i}
                      className="rounded-xs bg-rose-500/15 text-rose-800 dark:text-rose-200 line-through decoration-rose-500/60 decoration-1 px-0.5"
                    >
                      {token.text}
                    </span>
                  )
                }
                if (token.type === "added") {
                  return (
                    <span
                      key={i}
                      className="rounded-xs bg-emerald-500/20 text-emerald-900 dark:text-emerald-100 font-medium px-0.5"
                    >
                      {token.text}
                    </span>
                  )
                }
                return <span key={i} className="text-foreground/90">{token.text}</span>
              })}
            </div>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2 max-h-48 overflow-y-auto">
              {original && (
                <div className="rounded-lg border border-rose-500/20 bg-rose-500/[0.04] p-2.5 overflow-hidden">
                  <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-rose-600 dark:text-rose-400">
                    Original
                  </div>
                  <div className="whitespace-pre-wrap break-words font-sans text-foreground/80">
                    {textDiff.tokens
                      .filter((t) => t.type === "equal" || t.type === "removed")
                      .map((token, i) => (
                        <span
                          key={i}
                          className={token.type === "removed" ? "bg-rose-500/20 text-rose-900 dark:text-rose-100 rounded-xs px-0.5" : ""}
                        >
                          {token.text}
                        </span>
                      ))}
                  </div>
                </div>
              )}
              {proposed && (
                <div className="rounded-lg border border-emerald-500/20 bg-emerald-500/[0.04] p-2.5 overflow-hidden">
                  <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                    Proposed
                  </div>
                  <div className="whitespace-pre-wrap break-words font-sans text-foreground/90">
                    {textDiff.tokens
                      .filter((t) => t.type === "equal" || t.type === "added")
                      .map((token, i) => (
                        <span
                          key={i}
                          className={token.type === "added" ? "bg-emerald-500/25 text-emerald-950 dark:text-emerald-100 font-medium rounded-xs px-0.5" : ""}
                        >
                          {token.text}
                        </span>
                      ))}
                  </div>
                </div>
              )}
            </div>
          )}
          {preview && (
            <div className="rounded-lg border border-border/50 bg-white dark:bg-black/40 overflow-hidden p-2">
              <div className="svg-fit" dangerouslySetInnerHTML={{ __html: preview }} />
            </div>
          )}
        </div>
      )}
    </div>
  )
}
