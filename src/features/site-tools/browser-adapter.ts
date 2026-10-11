import { DOCUMENT_TOOL_DEFINITIONS } from "./definitions"
import type { DocumentToolName, DocumentToolService, ToolServiceResult } from "./types"

export type WebMCPDocumentToolService = Pick<DocumentToolService, "execute">

/** The experimental WebMCP shape is kept structural so unsupported browsers
 * do not need ambient DOM declarations or a runtime dependency. */
export interface WebMCPTool {
  name: DocumentToolName
  description: string
  inputSchema: Record<string, unknown>
  annotations: { readOnlyHint: boolean }
  execute: (args: Record<string, unknown>) => Promise<ToolServiceResult>
}

export interface WebMCPModelContext {
  registerTool: (tool: WebMCPTool) => unknown | Promise<unknown>
  unregisterTool?: (name: string) => void | Promise<void>
}

export interface WebMCPRegistration {
  ready: Promise<{ supported: boolean; error?: string }>
  dispose: () => Promise<void>
}

type DocumentWithModelContext = Document & { modelContext?: Partial<WebMCPModelContext> }

const targetQueues = new WeakMap<WebMCPModelContext, Promise<void>>()
const targetsRequiringReload = new WeakSet<WebMCPModelContext>()

function enqueueForTarget<T>(target: WebMCPModelContext, operation: () => Promise<T>): Promise<T> {
  const previous = targetQueues.get(target) ?? Promise.resolve()
  const current = previous.catch(() => undefined).then(operation)
  targetQueues.set(target, current.then(() => undefined, () => undefined))
  return current
}

/** WebMCP registers page capabilities, so never expose an embedded editor's tools. */
export function getTopLevelModelContext(
  pageDocument: DocumentWithModelContext | undefined = typeof document === "undefined" ? undefined : document,
  pageWindow: Window | undefined = typeof window === "undefined" ? undefined : window,
): WebMCPModelContext | null {
  if (!pageDocument || !pageWindow || pageWindow.top !== pageWindow) return null
  const modelContext = pageDocument.modelContext
  if (typeof modelContext?.registerTool !== "function") return null
  return modelContext as WebMCPModelContext
}

function unavailable(name: DocumentToolName): ToolServiceResult {
  return {
    success: false,
    toolName: name,
    error: { code: "TOOL_UNAVAILABLE", message: "These document tools are no longer active for this page." },
  }
}

/**
 * Register the guarded service as top-level WebMCP tools. A retained execute
 * callback becomes inert as soon as the editor disables tools or unmounts.
 */
export function registerWebMCPDocumentTools(
  service: WebMCPDocumentToolService,
  target: WebMCPModelContext | null,
  isCurrent: () => boolean = () => true,
): WebMCPRegistration {
  let active = target !== null
  let cleanupPromise: Promise<void> | null = null
  const registeredNames: DocumentToolName[] = []
  const cleanupHandles = new Map<DocumentToolName, () => void | Promise<void>>()

  const unregister = async (name: DocumentToolName) => {
    if (!target) return
    try {
      if (typeof target?.unregisterTool === "function") {
        try {
          await target.unregisterTool(name)
        } catch (error) {
          const cleanup = cleanupHandles.get(name)
          if (!cleanup) throw error
          await cleanup()
        }
      } else {
        const cleanup = cleanupHandles.get(name)
        if (cleanup) await cleanup()
        else {
          targetsRequiringReload.add(target)
          return
        }
      }
    } catch {
      // A host can disappear while a route is being torn down. Never risk
      // registering duplicate names on this target after failed cleanup.
      if (target) targetsRequiringReload.add(target)
    } finally {
      cleanupHandles.delete(name)
    }
  }

  const install = async () => {
    if (!target) return { supported: false }
    if (!active) return { supported: false }
    if (targetsRequiringReload.has(target)) {
      return { supported: false, error: "This browser requires a page reload before reconnecting document tools." }
    }
    try {
      for (const definition of DOCUMENT_TOOL_DEFINITIONS) {
        const tool: WebMCPTool = {
          name: definition.name,
          description: definition.description,
          inputSchema: definition.inputSchema,
          annotations: definition.annotations,
          execute: async (args) => active && isCurrent()
            ? service.execute(definition.name, args)
            : unavailable(definition.name),
        }
        const registration = await target.registerTool(tool)
        const cleanup = typeof registration === "function"
          ? registration as () => void | Promise<void>
          : registration && typeof registration === "object"
            ? (() => {
                const handle = registration as { unregister?: unknown; dispose?: unknown }
                const method = handle.unregister ?? handle.dispose
                return typeof method === "function" ? (method as () => void | Promise<void>).bind(registration) : undefined
              })()
            : undefined
        if (typeof cleanup === "function") cleanupHandles.set(definition.name, cleanup as () => void | Promise<void>)
        registeredNames.push(definition.name)
        if (!target.unregisterTool && !cleanup) targetsRequiringReload.add(target)
        if (!active) {
          await unregister(definition.name)
          registeredNames.pop()
          return { supported: false }
        }
      }
      return { supported: true }
    } catch (error) {
      active = false
      for (const name of registeredNames.splice(0)) await unregister(name)
      return {
        supported: false,
        error: targetsRequiringReload.has(target)
          ? "This browser requires a page reload before reconnecting document tools."
          : error instanceof Error ? error.message : "The browser could not register document tools.",
      }
    }
  }

  const ready = target ? enqueueForTarget(target, install) : install()

  const queueCleanup = () => {
    if (!target) return Promise.resolve()
    if (cleanupPromise) return cleanupPromise
    cleanupPromise = enqueueForTarget(target, async () => {
      for (const name of registeredNames.splice(0)) await unregister(name)
    })
    return cleanupPromise
  }

  return {
    ready,
    dispose: () => {
      active = false
      return queueCleanup()
    },
  }
}
