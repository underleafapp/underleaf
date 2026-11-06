import { useCallback, useRef } from "react"

import { logger } from "@/lib/client-logger"
import { useDocumentStore } from "./store"
import { saveDocumentSnapshot } from "./storage"
import type { UnderleafDocument } from "./schema"
import { canonicalStringify, projectPersistedDocument } from "./persistence-semantics"

export const SNAPSHOT_INTERVAL_MS = 60_000

export type DocumentSnapshotKind = "auto_save" | "manual_save"

export interface UseDocumentSnapshotsResult {
  captureSnapshot: (document: UnderleafDocument, type: DocumentSnapshotKind) => void
  shouldCaptureAutoSnapshot: () => boolean
}

function snapshotHash(document: UnderleafDocument): string {
  // Snapshot deduplication must use the same canonical projection as draft
  // equality and optimistic conflict checks. A hand-rolled JSON concatenation
  // made equivalent objects with different key order look like new history.
  return canonicalStringify(projectPersistedDocument(document))
}

/**
 * Owns snapshot cadence and deduplication independently of full-document
 * saving.  A failed snapshot never advances the hash/cadence, allowing the
 * next acknowledged document save to retry it.
 */
export function useDocumentSnapshots(): UseDocumentSnapshotsResult {
  const lastSnapshotTimeRef = useRef(0)
  const lastSnapshotHashRef = useRef<string | null>(null)

  const shouldCaptureAutoSnapshot = useCallback(() => {
    return Date.now() - lastSnapshotTimeRef.current > SNAPSHOT_INTERVAL_MS
  }, [])

  const captureSnapshot = useCallback((document: UnderleafDocument, type: DocumentSnapshotKind) => {
    const hash = snapshotHash(document)
    if (type === "auto_save" && hash === lastSnapshotHashRef.current) return

    const targetKey = document.id
    // Viewers of a shared document can't write its history.
    if (useDocumentStore.getState().role === "viewer") return
    if (!targetKey) {
      logger.warn("[document] snapshot skipped: document has no persistence key", { type })
      return
    }

    void saveDocumentSnapshot(targetKey, {
      content: document.content,
      title: document.title,
      publishing: document.publishing,
      variables: document.variables,
    }, { type }).then((snapshotId) => {
      if (!snapshotId) {
        logger.warn("[document] snapshot failed", { type, nodeCount: document.content.length })
        return
      }
      // Only acknowledge deduplication after the repository confirms the
      // write. A transient failure should be retried on the next full save.
      lastSnapshotHashRef.current = hash
      lastSnapshotTimeRef.current = Date.now()
      useDocumentStore.getState().bumpSnapshotRevision()
      logger.info("[document] snapshot saved", { type, nodeCount: document.content.length })
    }).catch((error) => {
      logger.warn("[document] snapshot failed", {
        type,
        error: error instanceof Error ? error.message : String(error),
      })
    })
  }, [])

  return { captureSnapshot, shouldCaptureAutoSnapshot }
}
