import { useCallback, useRef, useState } from "react"
import type { PlateEditor } from "platejs/react"
import { inlineAiService } from "@/features/inline-ai/inline-ai-service"
import { collectPassages, meaningInstruction, parseMeaningAnswer, passageList, type Passage } from "./meaning"

export type MeaningState =
  | { status: "idle" }
  | { status: "searching" }
  | { status: "done"; query: string; results: Passage[]; cut?: boolean }
  | { status: "failed"; message: string }

/** Find by meaning: one tool-free question to the chosen agent. A newer search replaces an older one still running. */
export function useMeaningSearch(editor: PlateEditor) {
  const [state, setState] = useState<MeaningState>({ status: "idle" })
  const ticket = useRef(0)

  const search = useCallback(async (query: string) => {
    const trimmed = query.trim()
    if (!trimmed) return
    const mine = ++ticket.current
    const passages = collectPassages(editor.children as unknown[])
    if (passages.length === 0) { setState({ status: "done", query: trimmed, results: [] }); return }
    setState({ status: "searching" })
    try {
      const answer = await inlineAiService.run({ text: passageList(passages), action: "custom", context: "text", prompt: meaningInstruction(trimmed) })
      if (mine === ticket.current) setState({ status: "done", query: trimmed, results: parseMeaningAnswer(answer.result ?? "", passages), cut: passages.cut })
    } catch (failure) {
      if (mine === ticket.current) setState({ status: "failed", message: failure instanceof Error ? failure.message : "The search failed" })
    }
  }, [editor])

  const reset = useCallback(() => { ticket.current += 1; setState({ status: "idle" }) }, [])
  return { state, search, reset }
}
