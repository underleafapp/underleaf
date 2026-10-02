import { useDocumentStore } from "./store"
import type { UnderleafDocument } from "./schema"

type DocumentSwitchFlush = () => Promise<boolean>

interface RegisteredSwitchFlush {
  documentId: string
  flush: DocumentSwitchFlush
  capture?: () => UnderleafDocument | null
}

// The loader and persistence owner live at different points in the component
// tree. Keep the current owner available so a route change can hand off the
// old document before its metadata store is reset.
let registeredFlush: RegisteredSwitchFlush | null = null

export function registerDocumentSwitchFlush(
  documentId: string,
  flush: DocumentSwitchFlush,
  capture?: () => UnderleafDocument | null,
): () => void {
  const registration = { documentId, flush, capture }
  registeredFlush = registration

  // React can unmount the old editor before the loader's route-change effect
  // runs. Defer cleanup through the current microtask so that effect can
  // claim the callback, while still releasing it for ordinary unmounts.
  return () => {
    queueMicrotask(() => {
      if (registeredFlush === registration) registeredFlush = null
    })
  }
}

export async function flushDocumentBeforeSwitch(documentId: string): Promise<boolean> {
  const registration = registeredFlush
  if (!registration || registration.documentId !== documentId) {
    const state = useDocumentStore.getState()
    // A cleanup can race the loader's passive effect. Never let a missing
    // handoff callback turn a dirty store into a silent reset.
    return state.id !== documentId || state.globalRevision === state.savedRevision
  }
  return registration.flush()
}

export function clearDocumentSwitchFlush(documentId: string): void {
  if (registeredFlush?.documentId === documentId) registeredFlush = null
}

export function hasDocumentPersistenceOwner(documentId: string): boolean {
  return registeredFlush?.documentId === documentId
}

export function captureActiveDocument(documentId: string): UnderleafDocument | null {
  return registeredFlush?.documentId === documentId ? registeredFlush.capture?.() ?? null : null
}
