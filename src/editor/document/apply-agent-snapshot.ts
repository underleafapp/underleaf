import type { PlateEditor } from "platejs/react"
import type { UnderleafDocument, PublishingSettings, VariableDefinition } from "./schema"
import { useDocumentStore } from "./store"
import { migrateDocumentContent } from "./migration"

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

const WRAPPED_EDITORS = new WeakSet<object>()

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
    if (useDocumentStore.getState().isMutationLocked) return
    const history = (editor as any).history
    const undos = history?.undos
    const nextBatch = undos?.[undos.length - 1]
    const metadata = nextBatch?.metadataUndo as MetadataUndoEntry | undefined
    originalUndo()
    if (metadata) {
      const store = useDocumentStore.getState()
      store.setTitle(metadata.before.title)
      store.setPublishing(metadata.before.publishing)
      store.setVariables(metadata.before.variables)
    }
  }

  editor.redo = () => {
    if (useDocumentStore.getState().isMutationLocked) return
    const history = (editor as any).history
    const redos = history?.redos
    const nextBatch = redos?.[redos.length - 1]
    const metadata = nextBatch?.metadataUndo as MetadataUndoEntry | undefined
    originalRedo()
    if (metadata) {
      const store = useDocumentStore.getState()
      store.setTitle(metadata.after.title)
      store.setPublishing(metadata.after.publishing)
      store.setVariables(metadata.after.variables)
    }
  }
}

/**
 * Apply a staged agent snapshot into Plate in a single history batch and associate
 * the metadata delta with that batch so single undo/redo handles both.
 */
export function applyAgentSnapshot(
  editor: PlateEditor,
  snapshot: UnderleafDocument,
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
      editor.tf.insertNodes(migrateDocumentContent(snapshot.content), { at: [0] })
    })
  })

  // Tag the newly created undo batch with the metadata delta
  const history = (editor as any).history
  const lastBatch = history?.undos?.[history.undos.length - 1]
  if (lastBatch) {
    lastBatch.metadataUndo = {
      before: beforeMetadata,
      after: afterMetadata,
    }
  }

  // Update store metadata
  store.setTitle(afterMetadata.title)
  store.setPublishing(afterMetadata.publishing)
  store.setVariables(afterMetadata.variables)
  if (options?.cloudVersion !== undefined) {
    store.setCloudVersion(options.cloudVersion)
  }
}
