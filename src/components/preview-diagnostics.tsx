"use client"

import type { PlateEditor } from "platejs/react"
import { WarningCircleIcon, WarningIcon } from "@phosphor-icons/react"
import type { RenderDiagnostic } from "@/lib/compile-errors"
import { cn } from "@/lib/utils"

const MAX_SHOWN = 5

/** Select the block with this ID and scroll it into view in the editor. */
export function showEditorBlock(editor: PlateEditor, blockId: string, onShowEditor?: () => void): void {
  onShowEditor?.()
  const entry = editor.api.node({ at: [], match: node => node.id === blockId })
  if (entry) editor.tf.select(editor.api.start(entry[1]))
  const scroll = () => Array.from(document.querySelectorAll<HTMLElement>("[data-block-id]")).find(node => node.dataset.blockId === blockId)?.scrollIntoView({ block: "center" })
  scroll()
  if (onShowEditor) requestAnimationFrame(scroll)
}

/**
 * Block-scoped problems the preview found: validation (references, citations,
 * equations) and layout notes, the same ones the CLI, MCP and write results
 * report. Academic-profile notes are guidance for agents and stay out.
 */
export function previewProblems(diagnostics: readonly RenderDiagnostic[]): RenderDiagnostic[] {
  const seen = new Set<string>()
  return diagnostics.filter((diagnostic) => {
    if (!diagnostic.blockId || diagnostic.severity === "info" || diagnostic.code === "academic-avoid") return false
    const key = `${diagnostic.blockId}\u0000${diagnostic.message}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

export function PreviewDiagnostics({ editor, diagnostics, onShowEditor }: { editor: PlateEditor; diagnostics: readonly RenderDiagnostic[]; onShowEditor?: () => void }) {
  const problems = previewProblems(diagnostics)
  if (problems.length === 0) return null
  return (
    <ul aria-label="Document problems" className="max-h-32 shrink-0 space-y-px overflow-auto border-b bg-background/60 text-xs">
      {problems.slice(0, MAX_SHOWN).map((problem, index) => {
        const Icon = problem.severity === "error" ? WarningCircleIcon : WarningIcon
        return (
          <li key={`${problem.blockId}-${index}`}>
            <button
              type="button"
              className="flex w-full items-start gap-2 px-3 py-1.5 text-left hover:bg-muted/60"
              onClick={() => showEditorBlock(editor, problem.blockId!, onShowEditor)}
            >
              <Icon className={cn("mt-0.5 size-3.5 shrink-0", problem.severity === "error" ? "text-destructive" : "text-amber-500")} />
              <span className="min-w-0 flex-1 break-words">{problem.message}</span>
              <span className="shrink-0 text-muted-foreground underline">Show block</span>
            </button>
          </li>
        )
      })}
      {problems.length > MAX_SHOWN && <li className="px-3 py-1.5 text-muted-foreground">{problems.length - MAX_SHOWN} more</li>}
    </ul>
  )
}
