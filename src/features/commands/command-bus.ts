/**
 * Platform-neutral command registration and dispatch.
 *
 * Inputs such as keyboard shortcuts, Electron menu events, and the command
 * palette all resolve to this same bus. The bus deliberately knows nothing
 * about React, DOM events, or document/editor implementations.
 */

export type CommandId = string
export type CommandHandler<TPayload = unknown> = (payload?: TPayload) => boolean | void

export interface CommandRegistration<TPayload = unknown> {
  id: CommandId
  execute: CommandHandler<TPayload>
  canExecute?: () => boolean
}

export interface CommandBus {
  register(registration: CommandRegistration): () => void
  execute(id: CommandId, payload?: unknown): boolean
  has(id: CommandId): boolean
}

export function createCommandBus(): CommandBus {
  const registrations = new Map<CommandId, CommandRegistration<unknown>>()

  return {
    register(registration: CommandRegistration) {
      registrations.set(registration.id, registration as CommandRegistration<unknown>)
      return () => {
        // A stale cleanup must not remove a newer registration for the same
        // command when React has re-bound a context-sensitive handler.
        if (registrations.get(registration.id) === registration) {
          registrations.delete(registration.id)
        }
      }
    },
    execute(id: CommandId, payload?: unknown) {
      const registration = registrations.get(id)
      if (!registration || registration.canExecute?.() === false) return false
      return registration.execute(payload) !== false
    },
    has: (id) => registrations.has(id),
  }
}

/** Canonical IDs for commands whose native menu labels use legacy short IDs. */
export const PLATFORM_COMMAND_IDS = {
  save: "editor.save",
  undo: "editor.undo",
  redo: "editor.redo",
  exportPdf: "editor.export-pdf",
  versionHistory: "editor.version-history",
  togglePreview: "editor.view-pdf",
} as const
