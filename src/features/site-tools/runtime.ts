import { DOCUMENT_TOOL_DEFINITIONS } from "./definitions"
import type { DocumentToolPort, DocumentToolService } from "./types"

export interface AgentToolDefinition {
  name: string
  description: string
  inputSchema: Record<string, unknown>
  annotations: { readOnlyHint: boolean; destructiveHint?: boolean; idempotentHint?: boolean; openWorldHint?: boolean }
}

export interface LiveEditorBinding {
  port: DocumentToolPort
  service: DocumentToolService
  isCurrent: () => boolean
}

/** Transports share one live editor; they never maintain a second document copy. */
export function createAgentRuntime() {
  let editor: LiveEditorBinding | null = null
  let application: { definitions: readonly AgentToolDefinition[]; execute: (name: string, args: unknown, signal?: AbortSignal) => Promise<unknown>; cancel?: () => void } | null = null
  const listeners = new Set<() => void>()
  let pending = 0
  let mutationRunning = false
  const notify = () => { for (const listener of listeners) listener() }
  return {
    getEditor: () => editor?.isCurrent() ? editor : null,
    bindEditor(next: LiveEditorBinding) {
      editor = next
      notify()
      return () => { if (editor === next) { editor = null; notify() } }
    },
    bindApplication(next: NonNullable<typeof application>) {
      application = next
      notify()
      return () => { if (application === next) { application = null; notify() } }
    },
    getDefinitions(): AgentToolDefinition[] {
      return [...(application?.definitions ?? []), ...(editor?.isCurrent() ? DOCUMENT_TOOL_DEFINITIONS : [])]
    },
    async execute(name: string, args: unknown, signal?: AbortSignal): Promise<unknown> {
      if (signal?.aborted) throw new DOMException("Agent work cancelled.", "AbortError")
      const definition = [...DOCUMENT_TOOL_DEFINITIONS, ...(application?.definitions ?? [])].find((tool) => tool.name === name)
      const mutating = definition?.annotations.readOnlyHint === false
      if (mutating && mutationRunning) return { success: false, error: { code: "BUSY", message: "Wait for the current document operation to finish, or stop it first." } }
      if (mutating) mutationRunning = true
      pending += 1
      notify()
      try {
        if (DOCUMENT_TOOL_DEFINITIONS.some((tool) => tool.name === name)) {
          return editor?.isCurrent() ? await editor.service.execute(name, args, signal)
            : { success: false, error: { code: "TOOL_UNAVAILABLE", message: "Open a document before using this tool." } }
        }
        if (application?.definitions.some((tool) => tool.name === name)) return await application.execute(name, args, signal)
        return { success: false, error: { code: "UNKNOWN_TOOL", message: "This tool is not available on the current page." } }
      } finally { if (mutating) mutationRunning = false; pending -= 1; notify() }
    },
    isRunning: () => pending > 0,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener) } },
    cancel() { editor?.service.cancel(); application?.cancel?.() },
  }
}

export const agentRuntime = createAgentRuntime()
