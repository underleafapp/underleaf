const queues = new Map<string, Promise<void>>()

/**
 * Serializes writes for one draft so a slower, older request can never
 * overwrite a newer revision on the server. Different drafts remain
 * independent and can save concurrently.
 */
export function enqueueDraftSave(draftId: string, task: () => Promise<void>): Promise<void> {
  const previous = queues.get(draftId) ?? Promise.resolve()
  const queued = previous.then(task, task)
  const settled = queued.then(() => undefined, () => undefined)
  queues.set(draftId, settled)
  void settled.finally(() => {
    if (queues.get(draftId) === settled) queues.delete(draftId)
  })
  return queued
}
