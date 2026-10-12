import type { UnderleafDocument } from "./schema"
import type { RemoteDocumentAvailability } from "./store"

export interface RefreshState {
  documentId: string
  version: number
  revision: number
  savedRevision: number
  saving: boolean
  composing: boolean
  locked: boolean
}
export interface RemoteRefreshPort {
  state(): RefreshState
  load(documentId: string, minimumVersion: number, signal?: AbortSignal): Promise<{ document: UnderleafDocument; version: number; trashed?: boolean } | null>
  apply(document: UnderleafDocument, version: number): void
  conflict(document: UnderleafDocument, version: number): void
  unavailable(documentId: string, reason: Exclude<RemoteDocumentAvailability, "available">): void
  restored(documentId: string): void
}

/** Recheck editor ownership and dirtiness after every network wait. */
export class RemoteRefreshController {
  private pendingVersion = 0
  private running = false
  private unavailable: Exclude<RemoteDocumentAvailability, "available"> | undefined
  private invalidated = false
  private restoring = false
  constructor(private readonly documentId: string, private readonly port: RemoteRefreshPort) {}
  request(version: number): void { if (!this.unavailable) this.pendingVersion = Math.max(this.pendingVersion, version) }
  markUnavailable(reason: Exclude<RemoteDocumentAvailability, "available">): void {
    this.unavailable = reason
    this.pendingVersion = 0
    this.invalidated = false
    this.restoring = false
    if (this.port.state().documentId === this.documentId) this.port.unavailable(this.documentId, reason)
  }
  markRestored(): void { this.unavailable = undefined; this.invalidated = true; this.restoring = true }
  invalidate(): void { this.invalidated = true }
  async flush(signal?: AbortSignal): Promise<void> {
    if (this.running || this.unavailable || signal?.aborted) return
    const initial = this.port.state()
    if (initial.documentId !== this.documentId || initial.saving || initial.composing || initial.locked) return
    if (this.pendingVersion <= initial.version && !this.invalidated) { this.pendingVersion = 0; return }
    this.running = true
    const wanted = Math.max(this.pendingVersion, initial.version, 1)
    try {
      const remote = await this.port.load(this.documentId, wanted, signal)
      const current = this.port.state()
      if (signal?.aborted || this.unavailable || current.documentId !== this.documentId || current.saving || current.composing || current.locked) return
      if (remote === null) { this.markUnavailable("deleted"); return }
      if (remote.trashed) {
        if (this.restoring) this.port.unavailable(this.documentId, "trashed")
        else this.markUnavailable("trashed")
        return
      }
      if (remote.document.id !== this.documentId || remote.version < wanted) throw new Error("The latest document version is not yet available.")
      if (remote.version <= current.version) { this.reconciled(current.version); return }
      if (current.revision !== current.savedRevision) this.port.conflict(remote.document, remote.version)
      else this.port.apply(remote.document, remote.version)
      this.reconciled(remote.version)
    } finally { this.running = false }
  }
  private reconciled(version: number): void {
    if (this.pendingVersion <= version) this.pendingVersion = 0
    this.invalidated = false
    if (this.restoring) { this.port.restored(this.documentId); this.restoring = false }
  }
}
