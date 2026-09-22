import type { DocumentContent, PublishingSettings, VariableDefinition } from "./types"
import type { StagedSnapshotPayload } from "./artifact-store"
import { summarizeDocumentDiff, type DocumentDiff } from "./integrity"

function initialStateForSnapshot(snapshot: StagedSnapshotPayload): {
  content: DocumentContent
  title: string
  publishing: PublishingSettings
  variables: VariableDefinition[]
} {
  return {
    content: snapshot.initialContent ?? snapshot.content,
    title: snapshot.initialTitle ?? snapshot.title,
    publishing: snapshot.initialPublishing ?? snapshot.publishing,
    variables: snapshot.initialVariables ?? snapshot.variables,
  }
}

function currentStateForSnapshot(snapshot: StagedSnapshotPayload): {
  content: DocumentContent
  title: string
  publishing: PublishingSettings
  variables: VariableDefinition[]
} {
  return {
    content: snapshot.content,
    title: snapshot.title,
    publishing: snapshot.publishing,
    variables: snapshot.variables,
  }
}

export function diffForSnapshot(snapshot: StagedSnapshotPayload): DocumentDiff {
  return summarizeDocumentDiff(initialStateForSnapshot(snapshot), currentStateForSnapshot(snapshot))
}
