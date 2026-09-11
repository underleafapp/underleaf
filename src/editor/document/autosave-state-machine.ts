/**
 * Pure state machine for document autosave.
 *
 * Plate and the document store own the actual value and metadata.  This
 * reducer owns only the lifecycle of a persistence attempt so scheduling,
 * retries, conflicts, and unload flushes can be tested without React or a
 * network connection.
 */

export type AutosavePhase =
  | "clean"
  | "scheduled"
  | "saving"
  | "flushing"
  | "retrying"
  | "conflict"
  | "offline"
  | "error"

export type AutosaveFailureKind = "retryable" | "offline" | "conflict" | "fatal"

export interface AutosaveState {
  /** Most recent local edit revision observed by the autosave owner. */
  dirtyRevision: number
  /** Most recent revision acknowledged by the repository. */
  savedRevision: number
  /** Revision currently being written, if any. */
  inFlightRevision: number | null
  /** Number of scheduled retries for the current dirty revision. */
  retryAttempt: number
  /** Epoch at which a retry may be attempted. */
  retryAt: number | null
  /** A page lifecycle event requested an unload-safe flush. */
  flushRequested: boolean
  /** A keepalive save is pending behind an in-flight save. */
  pendingKeepalive: boolean
  /** Last normalized error for diagnostics/UI adapters. */
  error: string | null
  phase: AutosavePhase
}

export type AutosaveEvent =
  | { type: "edit"; revision: number }
  | { type: "schedule"; keepalive?: boolean; flush?: boolean }
  | { type: "begin"; revision: number; flush?: boolean }
  | { type: "succeeded"; revision: number }
  | { type: "failed"; kind: AutosaveFailureKind; message?: string; now?: number }
  | { type: "retry-due"; now?: number }
  | { type: "online" }
  | { type: "discard"; revision?: number }
  | { type: "reset"; dirtyRevision?: number; savedRevision?: number }

export const AUTOSAVE_RETRY_BASE_MS = 1_000
export const AUTOSAVE_RETRY_MAX_MS = 30_000

export function autosaveRetryDelay(
  attempt: number,
  baseMs = AUTOSAVE_RETRY_BASE_MS,
  maxMs = AUTOSAVE_RETRY_MAX_MS,
): number {
  const boundedAttempt = Math.max(0, Math.min(30, Math.floor(attempt)))
  return Math.min(maxMs, baseMs * (2 ** boundedAttempt))
}

export function createAutosaveState(
  dirtyRevision = 0,
  savedRevision = 0,
): AutosaveState {
  const dirty = Math.max(0, dirtyRevision)
  const saved = Math.max(0, savedRevision)
  return {
    dirtyRevision: dirty,
    savedRevision: saved,
    inFlightRevision: null,
    retryAttempt: 0,
    retryAt: null,
    flushRequested: false,
    pendingKeepalive: false,
    error: null,
    phase: dirty === saved ? "clean" : "scheduled",
  }
}

function isDirty(state: AutosaveState): boolean {
  return state.dirtyRevision !== state.savedRevision
}

function messageOf(error?: string): string | null {
  return error && error.trim() !== "" ? error : null
}

/** Apply one lifecycle event without side effects or time access. */
export function reduceAutosave(state: AutosaveState, event: AutosaveEvent): AutosaveState {
  switch (event.type) {
    case "edit": {
      const dirtyRevision = Math.max(state.dirtyRevision, event.revision)
      return {
        ...state,
        dirtyRevision,
        // An edit supersedes a prior terminal error/conflict.  An in-flight
        // write remains in its current phase and will observe the revision
        // mismatch when it completes.
        phase: state.inFlightRevision === null
          ? (state.phase === "offline" ? "offline" : "scheduled")
          : state.phase,
        retryAt: null,
        retryAttempt: 0,
        error: null,
      }
    }

    case "schedule": {
      if (!isDirty(state)) return { ...state, flushRequested: false, pendingKeepalive: false, phase: "clean" }
      const pendingKeepalive = state.pendingKeepalive || event.keepalive === true
      const flushRequested = state.flushRequested || event.flush === true
      if (state.inFlightRevision !== null) {
        return { ...state, pendingKeepalive, flushRequested, error: null }
      }
      if (state.phase === "offline") return { ...state, pendingKeepalive, flushRequested }
      return {
        ...state,
        pendingKeepalive,
        flushRequested,
        retryAt: null,
        error: null,
        phase: flushRequested ? "flushing" : "scheduled",
      }
    }

    case "begin":
      if (!isDirty(state) || state.inFlightRevision !== null) return state
      return {
        ...state,
        inFlightRevision: event.revision,
        phase: event.flush || state.flushRequested ? "flushing" : "saving",
        retryAt: null,
        error: null,
      }

    case "succeeded": {
      const savedRevision = Math.max(state.savedRevision, event.revision)
      const stillDirty = state.dirtyRevision !== savedRevision
      const hasPendingSave = stillDirty
      return {
        ...state,
        savedRevision,
        inFlightRevision: null,
        retryAttempt: 0,
        retryAt: null,
        error: null,
        flushRequested: stillDirty ? state.flushRequested : false,
        pendingKeepalive: stillDirty ? state.pendingKeepalive : false,
        phase: hasPendingSave ? (state.flushRequested ? "flushing" : "scheduled") : "clean",
      }
    }

    case "failed": {
      const message = messageOf(event.message)
      if (event.kind === "conflict") {
        return {
          ...state,
          inFlightRevision: null,
          flushRequested: false,
          retryAt: null,
          phase: "conflict",
          error: message,
        }
      }
      if (event.kind === "offline") {
        return {
          ...state,
          inFlightRevision: null,
          retryAt: null,
          phase: "offline",
          error: message,
        }
      }
      if (event.kind === "retryable") {
        const retryAttempt = state.retryAttempt + 1
        const now = event.now ?? Date.now()
        return {
          ...state,
          inFlightRevision: null,
          retryAttempt,
          retryAt: now + autosaveRetryDelay(retryAttempt - 1),
          phase: "retrying",
          error: message,
        }
      }
      return {
        ...state,
        inFlightRevision: null,
        flushRequested: false,
        retryAt: null,
        phase: "error",
        error: message,
      }
    }

    case "retry-due":
      if (state.phase !== "retrying" || state.retryAt === null || (event.now ?? Date.now()) < state.retryAt) {
        return state
      }
      return {
        ...state,
        retryAt: null,
        phase: state.flushRequested ? "flushing" : "scheduled",
      }

    case "online":
      if (state.phase !== "offline") return state
      return {
        ...state,
        retryAt: null,
        phase: isDirty(state) ? (state.flushRequested ? "flushing" : "scheduled") : "clean",
        error: null,
      }

    case "discard": {
      const revision = event.revision ?? state.dirtyRevision
      return {
        ...state,
        dirtyRevision: revision,
        savedRevision: revision,
        inFlightRevision: null,
        retryAttempt: 0,
        retryAt: null,
        flushRequested: false,
        pendingKeepalive: false,
        error: null,
        phase: "clean",
      }
    }

    case "reset": {
      return createAutosaveState(event.dirtyRevision ?? 0, event.savedRevision ?? 0)
    }
  }
}

export function isAutosaveDirty(state: AutosaveState): boolean {
  return isDirty(state)
}
