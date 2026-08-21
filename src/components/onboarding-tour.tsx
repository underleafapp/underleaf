import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react"
import { motion } from "motion/react"
import { CaretLeftIcon, CaretRightIcon, XIcon, PlayIcon } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { Analytics } from "@/lib/analytics"
import { useAuthStore } from "@/lib/auth-store"
import {
  isTourCompleted,
  markTourCompleted,
  persistTourCompletion,
  TOUR_BLOCK_ADDED_EVENT,
  TOUR_CHAT_SENT_EVENT,
  TOUR_COMPILE_EVENT,
} from "@/lib/onboarding"
import { modDisplay } from "@/lib/platform"

export type TourPlacement = "top" | "bottom" | "left" | "right"

export interface TourShortcut {
  /** Key to match on `KeyboardEvent.key` (lowercase). */
  key: string
  /** Require the platform modifier (Cmd on macOS, Ctrl elsewhere). */
  mod?: boolean
  /** Require the Shift modifier. */
  shift?: boolean
}

export interface TourStep {
  id: string
  title: string
  body: string
  /** CSS selector for the UI element the step points at. Steps without a selector are centered cards. */
  selector?: string
  /** Preferred tooltip side relative to the anchored element. */
  placement?: TourPlacement
  /** Action-gated step: only advances when the user performs the action. */
  doMode?: boolean
  /** Window event name that advances the step (do-mode only). */
  advanceOn?: string
  /** Keyboard shortcut that advances the step (do-mode only). */
  advanceOnShortcut?: TourShortcut
  /** Hint shown under the body while the step waits for the action (do-mode only). */
  hint?: string
  /** Gated by the "can add blocks" capability (plan limits). Falls back to look-mode. */
  needsBlocks?: boolean
  /** Gated by the "can chat" capability (anonymous users are redirected). Falls back to look-mode. */
  needsChat?: boolean
  /** Shortcut cheat-sheet rows rendered at the bottom of the tooltip. */
  shortcuts?: { key: string; desc: string }[]
}

export const TOUR_STEPS: TourStep[] = [
  {
    id: "welcome",
    title: "Welcome to Underleaf",
    body: "Your document is built from blocks: text, images, charts, code, and more. This 60-second tour shows you the basics.",
  },
  {
    id: "toolbar",
    selector: '[data-tour="toolbar"]',
    placement: "bottom",
    title: "Everything starts here",
    body: "The toolbar holds your document title, undo/redo, version history, and the Compile button that turns blocks into a PDF.",
  },
  {
    id: "dock",
    selector: '[data-tour="dock"]',
    placement: "right",
    doMode: true,
    advanceOn: TOUR_BLOCK_ADDED_EVENT,
    hint: "Add a block to continue",
    needsBlocks: true,
    title: "Add blocks from the dock",
    body: "Click any block type in the left dock to add it to your document. Try adding one now.",
  },
  {
    id: "blocks-list",
    selector: '[data-tour="blocks-list"]',
    placement: "right",
    title: "Edit & rearrange",
    body: "Your document's blocks live in this sidebar. Click one to edit it in the editor, drag to reorder, and manage everything from here.",
  },
  {
    id: "compile",
    selector: '[data-tour="compile"]',
    placement: "bottom",
    doMode: true,
    advanceOn: TOUR_COMPILE_EVENT,
    hint: "Click Compile to continue",
    title: "Compile to PDF",
    body: "Compiling turns your blocks into a polished PDF. Try it now and watch the preview update instantly.",
  },
  {
    id: "pdf",
    selector: '[data-tour="pdf-panel"]',
    placement: "left",
    title: "Live PDF preview",
    body: "Your document compiles to a polished PDF as you edit. Download it whenever you're ready.",
  },
  {
    id: "agent",
    selector: '[data-tour="agent-input"]',
    placement: "top",
    doMode: true,
    advanceOn: TOUR_CHAT_SENT_EVENT,
    hint: "Send a message to continue",
    needsChat: true,
    title: "Your AI co-writer",
    body: "The AI Agent can draft, edit, and restructure your document. Send it a message; even \"add an executive summary\" works.",
  },
  {
    id: "shortcuts",
    title: "Command palette",
    doMode: true,
    advanceOnShortcut: { key: "k", mod: true, shift: true },
    hint: `Press ${modDisplay("Cmd+Shift+K")} to continue`,
    body: `Press ${modDisplay("Cmd+Shift+K")} to open the command palette. Jump between documents, commands, and settings from anywhere. Try it now.`,
  },
  {
    id: "done",
    title: "You're all set!",
    body: "Start writing, or pick a template from the Home page to kick things off. Happy writing!",
    shortcuts: [
      { key: "Cmd+Shift+K", desc: "Command palette" },
      { key: "Cmd+S", desc: "Save document" },
      { key: "Cmd+Enter", desc: "Compile PDF" },
      { key: "Cmd+Z", desc: "Undo" },
      { key: "Cmd+Alt+Y", desc: "Version history" },
    ],
  },
]

interface OnboardingTourProps {
  /** Whether the editor has finished loading. Gates the automatic first-run start. */
  ready: boolean
  /** Whether the user can currently add blocks (plan limits). Disables the action-gated dock step. */
  canAddBlocks: boolean
  /** Whether the user can chat with the AI agent (anonymous users are prompted to sign in). Disables the action-gated agent step. */
  canChat: boolean
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Notified after the tour is completed or skipped. */
  onEnd?: () => void
  /** Notified whenever the active step changes (e.g. to reveal tab-gated UI before measuring). */
  onStepActive?: (stepId: string) => void
  /**
   * Whether the tour may auto-start on first open. The host passes the desktop
   * breakpoint: mobile/tablet viewports hide several tour anchors, so the tour
   * is only offered at desktop widths. Does not gate manual replay.
   */
  autoStart?: boolean
}

const MARGIN = 16
const SPOTLIGHT_PADDING = 4
const MEASURE_RETRIES = 2
const MEASURE_RETRY_DELAY = 60
const AUTO_START_DELAY = 700

interface RectLike {
  top: number
  left: number
  width: number
  height: number
}

function hasSize(rect: RectLike): boolean {
  return rect.width >= 4 && rect.height >= 4
}

/**
 * Clip-path polygon (even-odd) that dims the whole viewport except a padded
 * rectangle around the anchored element. The hole is click-through, so the
 * user can actually interact with the spotlighted UI element.
 */
function clipHole(rect: RectLike): string {
  const top = rect.top - SPOTLIGHT_PADDING
  const left = rect.left - SPOTLIGHT_PADDING
  const right = rect.left + rect.width + SPOTLIGHT_PADDING
  const bottom = rect.top + rect.height + SPOTLIGHT_PADDING
  return `polygon(evenodd,
    0% 0%, 100% 0%, 100% 100%, 0% 100%,
    0% ${top}px, ${left}px ${top}px, ${left}px ${bottom}px, ${right}px ${bottom}px, ${right}px ${top}px, 0% ${top}px
  )`
}

export function OnboardingTour({ ready, canAddBlocks, canChat, open, onOpenChange, onEnd, onStepActive, autoStart = true }: OnboardingTourProps) {
  const [stepIndex, setStepIndex] = useState(0)
  const [anchorRect, setAnchorRect] = useState<RectLike | null>(null)
  const [tooltipPos, setTooltipPos] = useState<{ top: number; left: number } | null>(null)
  const [steps, setSteps] = useState<TourStep[]>(TOUR_STEPS)
  const tooltipRef = useRef<HTMLDivElement>(null)
  const startedRef = useRef(false)

  // Filter out steps whose anchored element is missing. Runs after commit so
  // the anchors (rendered in the same tree) already exist in the DOM.
  useEffect(() => {
    if (!open) return
    setSteps(
      TOUR_STEPS.filter((step) => {
        if (!step.selector) return true
        try {
          return document.querySelector(step.selector) !== null
        } catch {
          return false
        }
      }),
    )
  }, [open])

  const stepIndexSafe = Math.min(stepIndex, steps.length - 1)
  const current = steps[stepIndexSafe]
  const isCentered = !current?.selector
  const isDoMode = Boolean(
    current?.doMode &&
      (!current.needsBlocks || canAddBlocks) &&
      (!current.needsChat || canChat),
  )
  const isLastStep = stepIndexSafe >= steps.length - 1

  const finish = useCallback(() => {
    markTourCompleted()
    persistTourCompletion(useAuthStore.getState().user)
    Analytics.tourCompleted()
    setAnchorRect(null)
    setTooltipPos(null)
    onOpenChange(false)
    onEnd?.()
  }, [onEnd, onOpenChange])

  const close = useCallback(() => {
    markTourCompleted()
    persistTourCompletion(useAuthStore.getState().user)
    Analytics.tourSkipped()
    setAnchorRect(null)
    setTooltipPos(null)
    onOpenChange(false)
    onEnd?.()
  }, [onEnd, onOpenChange])

  const goToStep = useCallback((index: number) => {
    setStepIndex(Math.max(0, Math.min(index, TOUR_STEPS.length - 1)))
  }, [])

  const next = useCallback(() => {
    if (stepIndexSafe >= steps.length - 1) {
      finish()
      return
    }
    goToStep(stepIndexSafe + 1)
  }, [stepIndexSafe, steps.length, goToStep, finish])

  const back = useCallback(() => {
    goToStep(stepIndexSafe - 1)
  }, [stepIndexSafe, goToStep])

  // Restart from the beginning whenever the tour opens.
  useEffect(() => {
    if (open) {
      setStepIndex(0)
      startedRef.current = false
    }
  }, [open])

  // Auto-start once on the first document open. Skipped for users who can't
  // chat (anonymous users are prompted to sign in for the AI agent) — the
  // tour assumes the agent step is usable. Skipped on mobile/tablet viewports
  // (autoStart=false) where the tour anchors are hidden — the tour is only
  // offered at desktop widths, so nothing is marked as seen on small screens.
  useEffect(() => {
    if (!ready || open || isTourCompleted() || !canChat || !autoStart) return
    const id = setTimeout(() => onOpenChange(true), AUTO_START_DELAY)
    return () => clearTimeout(id)
  }, [ready, open, canChat, autoStart, onOpenChange])

  // Analytics: one "started" event per tour run.
  useEffect(() => {
    if (open && !startedRef.current) {
      startedRef.current = true
      Analytics.tourStarted()
    }
  }, [open])

  // Notify the host whenever the active step changes so it can reveal
  // tab-gated UI (e.g. switch to the agent tab) before the step is measured.
  useEffect(() => {
    if (!open || !current) return
    onStepActive?.(current.id)
  }, [open, current, onStepActive])

  // Measure the anchored element synchronously before paint so the spotlight
  // and tooltip never flash between steps. If the element is unavailable
  // (hidden or gone), retry briefly, then skip the step.
  useLayoutEffect(() => {
    if (!open) return
    if (!current?.selector) {
      setAnchorRect(null)
      setTooltipPos(null)
      return
    }

    let cancelled = false
    let rafId = 0
    let timeoutId: ReturnType<typeof setTimeout> | undefined

    const measure = () => {
      try {
        const el = document.querySelector(current.selector!)
        if (!el) return false
        const rect = el.getBoundingClientRect()
        if (!hasSize(rect)) return false
        setAnchorRect({
          top: rect.top,
          left: rect.left,
          width: rect.width,
          height: rect.height,
        })
        return true
      } catch {
        return false
      }
    }

    const tryMeasure = (attempt: number) => {
      if (cancelled) return
      if (measure()) return
      if (attempt >= MEASURE_RETRIES) {
        setStepIndex((i) => Math.min(i + 1, TOUR_STEPS.length - 1))
        return
      }
      timeoutId = setTimeout(() => tryMeasure(attempt + 1), MEASURE_RETRY_DELAY)
    }

    setAnchorRect(null)
    rafId = requestAnimationFrame(() => tryMeasure(0))
    return () => {
      cancelled = true
      cancelAnimationFrame(rafId)
      if (timeoutId) clearTimeout(timeoutId)
    }
  }, [open, current, stepIndexSafe])

  // Position the tooltip card relative to the anchor, clamped to the viewport.
  useLayoutEffect(() => {
    if (!open || !anchorRect || isCentered) {
      setTooltipPos(null)
      return
    }
    const el = tooltipRef.current
    if (!el) return
    const tw = el.offsetWidth
    const th = el.offsetHeight
    const placement = current.placement ?? "bottom"
    let top: number
    let left: number
    if (placement === "top") {
      top = anchorRect.top - th - 12
      left = anchorRect.left + anchorRect.width / 2 - tw / 2
    } else if (placement === "left") {
      top = anchorRect.top + anchorRect.height / 2 - th / 2
      left = anchorRect.left - tw - 12
    } else if (placement === "right") {
      top = anchorRect.top + anchorRect.height / 2 - th / 2
      left = anchorRect.left + anchorRect.width + 12
    } else {
      top = anchorRect.top + anchorRect.height + 12
      left = anchorRect.left + anchorRect.width / 2 - tw / 2
    }
    top = Math.max(MARGIN, Math.min(top, window.innerHeight - th - MARGIN))
    left = Math.max(MARGIN, Math.min(left, window.innerWidth - tw - MARGIN))
    setTooltipPos({ top, left })
  }, [open, anchorRect, current, stepIndexSafe, isCentered])

  // Keep the spotlight positioned on scroll/resize.
  useEffect(() => {
    if (!open || isCentered) return
    const measure = () => {
      try {
        const el = document.querySelector(current.selector!)
        if (!el) return
        const rect = el.getBoundingClientRect()
        if (hasSize(rect)) {
          setAnchorRect({
            top: rect.top,
            left: rect.left,
            width: rect.width,
            height: rect.height,
          })
        }
      } catch {}
    }
    window.addEventListener("scroll", measure, true)
    window.addEventListener("resize", measure)
    return () => {
      window.removeEventListener("scroll", measure, true)
      window.removeEventListener("resize", measure)
    }
  }, [open, current, isCentered])

  // Action-gated step: advance when the declared window event fires.
  useEffect(() => {
    if (!open || !isDoMode) return
    const advanceOn = current?.advanceOn
    if (!advanceOn) return
    const onAction = () => {
      setStepIndex((i) => Math.min(i + 1, TOUR_STEPS.length - 1))
    }
    window.addEventListener(advanceOn, onAction)
    return () => window.removeEventListener(advanceOn, onAction)
  }, [open, isDoMode, current])

  // Keyboard navigation + action-gated shortcuts.
  useEffect(() => {
    if (!open) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault()
        close()
      } else if (e.key === "ArrowRight" && !isDoMode) {
        e.preventDefault()
        next()
      } else if (e.key === "ArrowLeft") {
        e.preventDefault()
        back()
      } else if (isDoMode && current?.advanceOnShortcut) {
        const { key, mod, shift } = current.advanceOnShortcut
        const modPressed = mod ? e.metaKey || e.ctrlKey : true
        const shiftPressed = shift ? e.shiftKey : true
        if (e.key.toLowerCase() === key && modPressed && shiftPressed) {
          e.preventDefault()
          setStepIndex((i) => Math.min(i + 1, TOUR_STEPS.length - 1))
        }
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [open, next, back, close, isDoMode, current])

  if (!open || steps.length === 0) return null

  return (
    <>
      {anchorRect && !isCentered ? (
        <>
          <motion.div
            key="tour-backdrop"
            className="fixed inset-0 z-[60] bg-black/45"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.2 }}
            style={{ clipPath: clipHole(anchorRect) }}
          />
          <motion.div
            key="tour-spotlight"
            className="fixed z-[61] pointer-events-none rounded-xl ring-2 ring-primary"
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.2 }}
            style={{
              top: anchorRect.top - SPOTLIGHT_PADDING,
              left: anchorRect.left - SPOTLIGHT_PADDING,
              width: anchorRect.width + SPOTLIGHT_PADDING * 2,
              height: anchorRect.height + SPOTLIGHT_PADDING * 2,
            }}
          />
        </>
      ) : (
        <motion.div
          key="tour-backdrop"
          className="fixed inset-0 z-[60] bg-black/40"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.2 }}
        />
      )}

      <div
        ref={tooltipRef}
        role="dialog"
        aria-modal="true"
        aria-label={current.title}
        className={cn(
          "fixed z-[70] w-[min(320px,calc(100vw-32px))] rounded-2xl border bg-popover text-popover-foreground shadow-2xl p-4",
          isCentered && "left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2",
          !isCentered && !tooltipPos && "opacity-0 pointer-events-none",
        )}
        style={isCentered ? undefined : tooltipPos ?? undefined}
      >
        <button
          type="button"
          onClick={close}
          aria-label="Close tour"
          className="absolute top-2.5 right-2.5 size-6 flex items-center justify-center rounded-full text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
        >
          <XIcon weight="regular" className="size-3.5" />
        </button>

        <div className="text-sm font-semibold leading-snug pr-6">{current.title}</div>
        <p className="text-[13px] text-muted-foreground mt-1.5 leading-relaxed">{current.body}</p>

        {isDoMode && !isLastStep && (
          <p className="text-xs font-medium text-primary mt-2.5 flex items-center gap-1.5">
            <PlayIcon weight="fill" className="size-3 shrink-0" />
            {current.hint ?? "Complete the action to continue"}
          </p>
        )}

        {current.shortcuts && (
          <div className="mt-3 pt-3 border-t space-y-1.5">
            {current.shortcuts.map(({ key, desc }) => (
              <div key={key} className="flex items-center gap-2 text-xs text-muted-foreground">
                <kbd className="inline-flex items-center justify-center rounded-md border bg-muted px-1.5 py-0.5 font-mono text-[10px] font-medium text-foreground/80 min-w-6">
                  {modDisplay(key)}
                </kbd>
                <span>{desc}</span>
              </div>
            ))}
          </div>
        )}

        <div className="mt-4 flex items-center gap-1.5">
          <div className="flex items-center gap-1" aria-hidden="true">
            {steps.map((step, i) => (
              <span
                key={step.id}
                className={cn(
                  "size-1.5 rounded-full transition-colors duration-200",
                  i === stepIndexSafe ? "bg-foreground" : "bg-foreground/20",
                )}
              />
            ))}
          </div>

          <div className="ml-auto flex items-center gap-1.5">
            {!isLastStep && (
              <button
                type="button"
                onClick={close}
                className="px-2 py-1 rounded-lg text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
              >
                Skip
              </button>
            )}

            {!isLastStep ? (
              <>
                <Button
                  variant="outline"
                  size="icon-sm"
                  onClick={back}
                  disabled={stepIndexSafe === 0}
                  aria-label="Previous step"
                >
                  <CaretLeftIcon className="size-3.5" />
                </Button>
                <Button
                  size="sm"
                  onClick={next}
                  disabled={isDoMode}
                  aria-label="Next step"
                  className="gap-1"
                >
                  Next
                  <CaretRightIcon className="size-3.5" />
                </Button>
              </>
            ) : (
              <>
                <Button variant="outline" size="sm" onClick={() => goToStep(0)} className="gap-1.5">
                  Replay tour
                </Button>
                <Button size="sm" onClick={finish} className="gap-1.5">
                  <PlayIcon className="size-3.5" />
                  Start
                </Button>
              </>
            )}
          </div>
        </div>
      </div>
    </>
  )
}
