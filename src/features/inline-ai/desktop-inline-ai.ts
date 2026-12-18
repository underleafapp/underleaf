import { desktopApp } from "@/lib/desktop-app"

/** Inline AI answered by the desktop app itself; undefined outside it. Failures carry the message the person sees. */
export function desktopInlineAi(request: { text?: string, action: string, prompt?: string, context?: string, agent?: string }, signal?: AbortSignal): Promise<{ result: string, data?: Record<string, unknown> }> | undefined {
  const agents = desktopApp()?.agents
  if (!agents) return undefined
  // An aborted question stops its agent too, not just stops waiting for it.
  const id = signal ? crypto.randomUUID() : undefined
  if (signal && id) signal.addEventListener("abort", () => { void agents.inlineAiCancel?.(id) }, { once: true })
  return agents.inlineAi(id ? { ...request, id } : request).catch((failure: unknown) => {
    let message = typeof failure === "string" ? failure : "AI request failed"
    try {
      const parsed = JSON.parse(message) as { error?: unknown }
      if (typeof parsed.error === "string") message = parsed.error
    } catch { /* a plain message */ }
    throw new Error(message)
  })
}
