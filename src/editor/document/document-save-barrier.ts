import { useDocumentStore } from "./store"

/** Bound both acknowledgement identity and the total wait, including hung saves. */
export async function awaitDocumentSaveBarrier(documentId: string | null, save: () => Promise<void>) {
  const result = (success: boolean, version = 0) => ({ success, version })
  const deadline = Date.now() + 35_000
  while (true) {
    const state = useDocumentStore.getState()
    if (!documentId || state.id !== documentId) return result(false)
    if (state.remoteAvailability !== "available") return result(false, state.cloudVersion ?? 0)
    if (state.globalRevision === state.savedRevision && state.saveStatus === "saved") return result(true, state.cloudVersion ?? 0)
    if (Date.now() >= deadline) return result(false, state.cloudVersion ?? 0)
    let timer: ReturnType<typeof setTimeout> | undefined
    await Promise.race([save(), new Promise<void>(resolve => {
      timer = setTimeout(resolve, Math.max(0, deadline - Date.now()))
    })]).finally(() => { if (timer) clearTimeout(timer) })
    const current = useDocumentStore.getState()
    if (current.id !== documentId) return result(false)
    if (current.globalRevision === current.savedRevision && current.saveStatus === "saved") return result(true, current.cloudVersion ?? 0)
    if (current.saveStatus === "error" || current.saveStatus === "conflict") return result(false, current.cloudVersion ?? 0)
    if (Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 50))
  }
}
