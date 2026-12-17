import type { PlateEditor } from "platejs/react"
import type { Value } from "platejs"
import type { PublishingSettings, UnderleafDocument, VariableDefinition } from "./schema"
import { quietly } from "./settings-undo"
import { isDocumentEditingLocked, useDocumentStore } from "./store"

export interface MetadataUndoEntry {
  before: {
    title: string
    publishing: PublishingSettings
    variables: VariableDefinition[]
  }
  after: {
    title: string
    publishing: PublishingSettings
    variables: VariableDefinition[]
  }
}

/** A document's persisted fields: what a version holds and what a restore applies. */
export interface DocumentSnapshotData {
  content: UnderleafDocument["content"]
  title: string
  publishing: PublishingSettings
  variables: VariableDefinition[]
}

const WRAPPED_EDITORS = new WeakSet<object>()

function isMetadataUndoEntry(value: unknown): value is MetadataUndoEntry {
  if (!value || typeof value !== "object") return false
  const candidate = value as { before?: unknown; after?: unknown }
  const isMetadata = (metadata: unknown): metadata is MetadataUndoEntry["before"] => {
    if (!metadata || typeof metadata !== "object") return false
    const value = metadata as { title?: unknown; publishing?: unknown; variables?: unknown }
    return typeof value.title === "string"
      && Boolean(value.publishing && typeof value.publishing === "object")
      && Array.isArray(value.variables)
  }
  return isMetadata(candidate.before) && isMetadata(candidate.after)
}

function metadataUndoFor(batch: unknown): MetadataUndoEntry | undefined {
  if (!batch || typeof batch !== "object" || !("metadataUndo" in batch)) return undefined
  const metadata = (batch as { metadataUndo?: unknown }).metadataUndo
  return isMetadataUndoEntry(metadata) ? metadata : undefined
}

/**
 * Intercept editor.undo and editor.redo so that when an agent-committed batch
 * is undone or redone, the associated document metadata (title, publishing, variables)
 * is atomically reverted or reapplied alongside the Plate node operations.
 */
export function enableMetadataUndo(editor: PlateEditor): void {
  if (!editor || typeof editor.undo !== "function" || typeof editor.redo !== "function") return
  if (WRAPPED_EDITORS.has(editor)) return
  WRAPPED_EDITORS.add(editor)

  const originalUndo = editor.undo.bind(editor)
  const originalRedo = editor.redo.bind(editor)

  editor.undo = () => {
    if (isDocumentEditingLocked(useDocumentStore.getState())) return
    const history = editor.history
    const undos = history?.undos
    const nextBatch = undos?.[undos.length - 1]
    const metadata = metadataUndoFor(nextBatch)
    quietly(() => {
      originalUndo()
      if (metadata) {
        const store = useDocumentStore.getState()
        store.setTitle(metadata.before.title)
        store.setPublishing(metadata.before.publishing)
        store.setVariables(metadata.before.variables)
      }
    })
  }

  editor.redo = () => {
    if (isDocumentEditingLocked(useDocumentStore.getState())) return
    const history = editor.history
    const redos = history?.redos
    const nextBatch = redos?.[redos.length - 1]
    const metadata = metadataUndoFor(nextBatch)
    quietly(() => {
      originalRedo()
      if (metadata) {
        const store = useDocumentStore.getState()
        store.setTitle(metadata.after.title)
        store.setPublishing(metadata.after.publishing)
        store.setVariables(metadata.after.variables)
      }
    })
  }
}

/**
 * Apply a staged agent snapshot into Plate in a single history batch and associate
 * the metadata delta with that batch so single undo/redo handles both.
 */
export function applyAgentSnapshot(
  editor: PlateEditor,
  snapshot: DocumentSnapshotData,
  options?: { cloudVersion?: number },
): void {
  enableMetadataUndo(editor)

  const store = useDocumentStore.getState()
  const beforeMetadata = {
    title: store.title,
    publishing: { ...store.publishing },
    variables: [...store.variables],
  }
  const afterMetadata = {
    title: snapshot.title,
    publishing: { ...snapshot.publishing },
    variables: [...snapshot.variables],
  }

  // Mutate Plate in a single operation batch
  editor.tf.withNewBatch(() => {
    editor.tf.withoutNormalizing(() => {
      for (let index = editor.children.length - 1; index >= 0; index -= 1) {
        editor.tf.removeNodes({ at: [index] })
      }
      editor.tf.insertNodes(snapshot.content as Value, { at: [0] })
    })
  })

  // Tag the newly created undo batch with the metadata delta
  const history = editor.history
  const lastBatch = history?.undos?.[history.undos.length - 1]
  if (lastBatch) {
    Object.assign(lastBatch, { metadataUndo: {
      before: beforeMetadata,
      after: afterMetadata,
    } satisfies MetadataUndoEntry })
  }

  // Update store metadata
  quietly(() => {
    store.setTitle(afterMetadata.title)
    store.setPublishing(afterMetadata.publishing)
    store.setVariables(afterMetadata.variables)
  })
  if (options?.cloudVersion !== undefined) {
    store.setCloudVersion(options.cloudVersion)
  }
}
