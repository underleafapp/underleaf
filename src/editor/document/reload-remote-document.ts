import type { Value } from "platejs"
import type { PlateEditor } from "platejs/react"
import type { UnderleafDocument } from "./schema"
import { useDocumentStore } from "./store"
import { detachDocumentData } from "@underleaf/contracts/document-integrity"
import { relocateRemoteSelection } from "./remote-selection"

/** A remote replacement starts a new content and metadata undo boundary. */
export function reloadRemoteDocument(editor: PlateEditor, document: UnderleafDocument, version: number, options: { preserveSelection?: boolean } = {}) {
  const remote = detachDocumentData(document)
  const selection = options.preserveSelection ? relocateRemoteSelection(editor.children, remote.content, editor.selection) : null
  useDocumentStore.setState({ isApplyingRemote: true })
  try {
    editor.tf.withoutNormalizing(() => {
      for (let index = editor.children.length - 1; index >= 0; index -= 1) editor.tf.removeNodes({ at: [index] })
      editor.tf.insertNodes(remote.content as Value, { at: [0], select: true })
      if (selection) editor.tf.select(selection)
      else if (options.preserveSelection) editor.tf.deselect()
    })
    if (editor.history) { editor.history.undos = []; editor.history.redos = [] }
    useDocumentStore.setState(state => ({
      id: remote.id, title: remote.title, publishing: remote.publishing,
      variables: remote.variables, createdAt: remote.createdAt, cloudVersion: version,
      globalRevision: state.globalRevision + 1, savedRevision: state.globalRevision + 1, saveStatus: "saved",
      documentConflict: null,
    }))
  } finally {
    queueMicrotask(() => useDocumentStore.setState({ isApplyingRemote: false }))
  }
}
