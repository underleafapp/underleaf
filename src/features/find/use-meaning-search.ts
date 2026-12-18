import { useCallback, useEffect, useRef, useState } from "react"
import type { PlateEditor } from "platejs/react"
import { inlineAiService } from "@/features/inline-ai/inline-ai-service"
import { collectPassages, meaningInstruction, parseMeaningAnswer, passageList, type Passage } from "./meaning"

export type MeaningState =
  | { status: "idle" }
  | { status: "searching" }
  | { status: "done"; query: string; results: Passage[]; cut?: boolean }
  | { status: "failed"; message: string }

/**
 * Find by meaning: one tool-free question to the chosen agent. A newer search replaces an older one still running,
 * and stops its agent, as closing the find bar does.
 */
export function useMeaningSearch(editor: PlateEditor) {
  const [state, setState] = useState<MeaningState>({ status: "idle" })
  const ticket = useRef(0)
  const running = useRef<AbortController | null>(null)
  const stop = useCallback(() => { running.current?.abort(); running.current = null }, [])
  useEffect(() => stop, [stop])

  const search = useCallback(async (query: string) => {
    const trimmed = query.trim()
    if (!trimmed) return
    const mine = ++ticket.current
    const passages = collectPassages(editor.children as unknown[])
    if (passages.length === 0) { setState({ status: "done", query: trimmed, results: [] }); return }
    setState({ status: "searching" })
    stop()
    const controller = new AbortController()
    running.current = controller
    try {
      const answer = await inlineAiService.run({ text: passageList(passages), action: "custom", context: "text", prompt: meaningInstruction(trimmed) }, controller.signal)
      if (mine === ticket.current) setState({ status: "done", query: trimmed, results: parseMeaningAnswer(answer.result ?? "", passages), cut: passages.cut })
    } catch (failure) {
      if (mine === ticket.current) setState({ status: "failed", message: failure instanceof Error ? failure.message : "The search failed" })
    } finally {
      if (running.current === controller) running.current = null
    }
  }, [editor, stop])

  const reset = useCallback(() => { ticket.current += 1; stop(); setState({ status: "idle" }) }, [stop])
  return { state, search, reset }
}
