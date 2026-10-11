import { DOCUMENT_TOOL_DEFINITIONS } from "./definitions"
import type { AgentToolDefinition } from "./runtime"

export interface WebMCPDocumentToolService {
  execute(name: string, args?: unknown, signal?: AbortSignal): Promise<unknown>
}

export interface WebMCPTool {
  name: string
  description: string
  inputSchema: Record<string, unknown>
  annotations: { readOnlyHint: boolean }
  execute: (args: Record<string, unknown>) => Promise<unknown>
}

export interface WebMCPModelContext {
  registerTool: (tool: WebMCPTool) => unknown | Promise<unknown>
  unregisterTool?: (name: string) => void | Promise<void>
}

export interface WebMCPRegistration {
  ready: Promise<{ supported: boolean; error?: string }>
  dispose: () => Promise<void>
}

interface Binding {
  active: boolean
  service: WebMCPDocumentToolService
  isCurrent: () => boolean
}

interface RegisteredTool {
  cleanup?: () => void | Promise<void>
}

interface TargetState {
  binding: Binding | null
  ready: boolean
  blocked: boolean
  tools: Map<string, RegisteredTool>
  queue: Promise<void>
}

const targets = new WeakMap<WebMCPModelContext, Map<string, TargetState>>()
const RELOAD_ERROR = "Reload this page to reconnect the document tools."

function targetState(target: WebMCPModelContext, namespace: string): TargetState {
  let groups = targets.get(target)
  if (!groups) { groups = new Map(); targets.set(target, groups) }
  let state = groups.get(namespace)
  if (!state) {
    state = { binding: null, ready: false, blocked: false, tools: new Map(), queue: Promise.resolve() }
    groups.set(namespace, state)
  }
  return state
}

function enqueue<T>(state: TargetState, operation: () => Promise<T>): Promise<T> {
  const current = state.queue.catch(() => undefined).then(operation)
  state.queue = current.then(() => undefined, () => undefined)
  return current
}

function unavailable(name: string) {
  return { success: false, toolName: name, error: { code: "TOOL_UNAVAILABLE", message: "No loaded document is available to these tools." } }
}

function cleanupHandle(registration: unknown): RegisteredTool["cleanup"] {
  if (typeof registration === "function") return registration as RegisteredTool["cleanup"]
  if (!registration || typeof registration !== "object") return undefined
  const handle = registration as { unregister?: unknown; dispose?: unknown }
  const method = handle.unregister ?? handle.dispose
  return typeof method === "function" ? (method as () => void | Promise<void>).bind(registration) : undefined
}

async function removeTools(target: WebMCPModelContext, state: TargetState) {
  for (const [name, entry] of state.tools) {
    try {
      if (target.unregisterTool) {
        try { await target.unregisterTool(name) }
        catch (error) {
          if (!entry.cleanup) throw error
          await entry.cleanup()
        }
      } else if (entry.cleanup) {
        await entry.cleanup()
      } else {
        // Keep our own registered dispatchers dormant until the next document.
        // They can be rebound without duplicate registration on this host.
        continue
      }
      state.tools.delete(name)
    } catch {
      state.blocked = true
    }
  }
}

/** One set of page tools dispatches only to the currently loaded document. */
export function registerWebMCPDocumentTools(
  service: WebMCPDocumentToolService,
  target: WebMCPModelContext | null,
  isCurrent: () => boolean = () => true,
  definitions: readonly AgentToolDefinition[] = DOCUMENT_TOOL_DEFINITIONS,
): WebMCPRegistration {
  if (!target) return { ready: Promise.resolve({ supported: false }), dispose: async () => {} }
  const state = targetState(target, definitions.map((tool) => tool.name).join(","))
  const binding: Binding = { active: true, service, isCurrent }
  let cleanupPromise: Promise<void> | null = null

  const ready = enqueue(state, async () => {
    if (!binding.active) return { supported: false }
    if (state.blocked) return { supported: false, error: RELOAD_ERROR }
    state.binding = binding
    state.ready = false
    try {
      for (const definition of definitions) {
        if (!state.tools.has(definition.name)) {
          const entry: RegisteredTool = {}
          entry.cleanup = cleanupHandle(await target.registerTool({
            name: definition.name,
            description: definition.description,
            inputSchema: definition.inputSchema,
            annotations: definition.annotations,
            execute: async (args) => {
              const current = state.binding
              return state.ready && state.tools.get(definition.name) === entry && current?.active && current.isCurrent()
                ? current.service.execute(definition.name, args)
                : unavailable(definition.name)
            },
          }))
          state.tools.set(definition.name, entry)
        }
        if (!binding.active) {
          if (state.binding === binding) state.binding = null
          await removeTools(target, state)
          return { supported: false }
        }
      }
      state.ready = true
      return { supported: true }
    } catch (error) {
      binding.active = false
      if (state.binding === binding) state.binding = null
      await removeTools(target, state)
      // A rejected name may belong to another registration. Never overwrite it.
      if (state.tools.size > 0) state.blocked = true
      return { supported: false, error: state.blocked ? RELOAD_ERROR : error instanceof Error ? error.message : "The browser could not register document tools." }
    }
  })

  return {
    ready,
    dispose: () => {
      binding.active = false
      if (state.binding === binding) {
        state.binding = null
        state.ready = false
      }
      cleanupPromise ??= enqueue(state, async () => {
        if (!state.binding) await removeTools(target, state)
      })
      return cleanupPromise
    },
  }
}
