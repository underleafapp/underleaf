import { DOCUMENT_SNAPSHOT_DATA_SCHEMA } from "@/editor/document/schema"
import { migrateDocumentContent, stripEditorGeneratedTrailingParagraph } from "@/editor/document/migration"
import { computeDocumentDigest } from "@/lib/document-digest"
import type { Value } from "platejs"
import type { DocumentSnapshotV2 } from "@/types/agent-protocol"

/** Snapshot returned by the agent recovery endpoint, including its storage metadata. */
export type StagedAgentSnapshot = DocumentSnapshotV2 & {
  cloudVersion: number
  digest?: string
}

export class StagedSnapshotIntegrityError extends Error {
  constructor() {
    super("The agent returned a staged document with an invalid digest.")
    this.name = "StagedSnapshotIntegrityError"
  }
}

export const COMPLETED_SNAPSHOT_RETRY_DELAYS_MS = [0, 100, 250, 500] as const

export function waitForAgentRetry(delayMs: number, signal: AbortSignal): Promise<boolean> {
  if (signal.aborted) return Promise.resolve(false)
  if (delayMs <= 0) return Promise.resolve(true)
  return new Promise((resolve) => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const finish = (ready: boolean) => {
      if (timer !== undefined) clearTimeout(timer)
      signal.removeEventListener("abort", onAbort)
      resolve(ready)
    }
    const onAbort = () => finish(false)
    timer = setTimeout(() => finish(true), delayMs)
    signal.addEventListener("abort", onAbort, { once: true })
    if (signal.aborted) finish(false)
  })
}

export function snapshotDigest(snapshot: DocumentSnapshotV2): string {
  return computeDocumentDigest(snapshot as Parameters<typeof computeDocumentDigest>[0])
}

export function parseStagedSnapshot(stagedSnapshot: StagedAgentSnapshot): {
  snapshot: DocumentSnapshotV2
  digest: string
} {
  const parsed = DOCUMENT_SNAPSHOT_DATA_SCHEMA.safeParse(stagedSnapshot)
  if (!parsed.success) throw new Error("The agent returned an invalid document snapshot.")
  const snapshot = parsed.data as DocumentSnapshotV2
  const digest = snapshotDigest(snapshot)
  if (stagedSnapshot.digest !== undefined && stagedSnapshot.digest !== digest) {
    throw new StagedSnapshotIntegrityError()
  }
  return { snapshot, digest }
}

/**
 * Applying a snapshot passes through the editor migration boundary. Digest the
 * same canonical value that Plate receives so migrated nodes do not look like
 * a failed reconciliation.
 */
export function expectedAppliedSnapshotDigest(snapshot: DocumentSnapshotV2): string {
  return snapshotDigest({
    ...snapshot,
    content: migrateDocumentContent(snapshot.content) as DocumentSnapshotV2["content"],
  })
}

export function liveAppliedSnapshotDigest(snapshot: DocumentSnapshotV2, liveState: {
  content: Value
  title: string
  publishing: DocumentSnapshotV2["publishing"]
  variables: DocumentSnapshotV2["variables"]
}): string {
  const expectedContent = migrateDocumentContent(snapshot.content)
  const liveContent = stripEditorGeneratedTrailingParagraph(
    migrateDocumentContent(liveState.content),
    expectedContent,
  )
  return snapshotDigest({
    ...liveState,
    content: liveContent as DocumentSnapshotV2["content"],
  })
}
