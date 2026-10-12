import {
  DOCUMENT_READ_REQUEST_SCHEMA,
  type DocumentReadRequest,
} from "@underleaf/contracts/agent/operations"
import {
  type BoundedDocumentReadResult,
} from "@underleaf/contracts/agent/results"
import { AGENT_API_VERSION } from "@underleaf/contracts/agent/operations"
import { canonicalJson, documentRevision } from "@underleaf/document-core/digest"
import { UNDERLEAF_DOCUMENT_SCHEMA } from "@underleaf/document-core/schema"
import type { DocumentRepository } from "../ports/documents"
import { ApplicationServiceError, normalizeAdapterError } from "./errors"

export interface BoundedDocumentReader {
  read(request: unknown, signal?: AbortSignal): Promise<BoundedDocumentReadResult>
}

function byteLength(value: string): number {
  return new TextEncoder().encode(value).byteLength
}

function targetMatches(request: DocumentReadRequest["target"], actual: DocumentReadRequest["target"]): boolean {
  return canonicalJson(request) === canonicalJson(actual)
}

/** A bounded, revision-checked view over the canonical V2 document. */
export function createBoundedDocumentReader(repository: DocumentRepository): BoundedDocumentReader {
  return {
    async read(rawRequest, signal) {
      const parsed = DOCUMENT_READ_REQUEST_SCHEMA.safeParse(rawRequest)
      if (!parsed.success) {
        throw new ApplicationServiceError("INVALID_INPUT", parsed.error.issues[0]?.message ?? "Invalid document read request")
      }
      const request = parsed.data
      if (signal?.aborted) throw new ApplicationServiceError("CANCELLED", "The read was cancelled before it started.")
      let read: Awaited<ReturnType<DocumentRepository["read"]>>
      try {
        read = await repository.read(request.target, undefined, signal)
      } catch (error) {
        if (signal?.aborted) throw new ApplicationServiceError("CANCELLED", "The read was cancelled while loading the document.")
        throw normalizeAdapterError(error, "The selected document could not be read.")
      }
      if (read.kind === "not-found") throw new ApplicationServiceError("TARGET_NOT_FOUND", "The selected document target does not exist.")
      if (read.kind === "version-not-visible") {
        throw new ApplicationServiceError("VERSION_NOT_YET_VISIBLE", "The selected document version is not visible yet.", true, "Retry the read for the committed document version.", {
          ...(read.actualVersion === undefined ? {} : { actualVersion: read.actualVersion }),
        })
      }

      const snapshot = read.snapshot
      if (!targetMatches(snapshot.target, request.target)) throw new ApplicationServiceError("WRONG_TARGET", "The repository returned a different document than the selected target.")
      const document = UNDERLEAF_DOCUMENT_SCHEMA.safeParse(snapshot.document)
      if (!document.success) throw new ApplicationServiceError("DOCUMENT_INVALID", "The selected target does not contain a valid Underleaf V2 document.")
      if (request.target.kind !== "local" && request.target.documentId !== document.data.id) {
        throw new ApplicationServiceError("WRONG_TARGET", "The selected target does not match the document identity.")
      }
      let revision: string
      try {
        revision = await documentRevision(document.data)
      } catch {
        throw new ApplicationServiceError("INTERNAL", "The document revision could not be calculated safely.")
      }
      if (revision !== snapshot.revision) throw new ApplicationServiceError("DOCUMENT_INVALID", "The repository revision does not match the canonical document contents.")
      if (request.expectedRevision !== undefined && request.expectedRevision !== revision) {
        throw new ApplicationServiceError("STALE_REVISION", "The document changed since the requested revision.", true, "Read the latest revision and retry.")
      }

      const total = document.data.content.length
      const start = request.offset
      const stop = Math.min(total, start + request.limit)
      const content: unknown[] = []
      let itemTooLarge = false
      const makeResult = (items: unknown[], tooLarge: boolean): BoundedDocumentReadResult => {
        const nextOffset = start + items.length
        const truncated = nextOffset < total
        return {
          apiVersion: AGENT_API_VERSION,
          target: request.target,
          documentId: document.data.id,
          revision,
          ...(snapshot.serverVersion === undefined ? {} : { serverVersion: snapshot.serverVersion }),
          ...(snapshot.fileDigest === undefined ? {} : { fileDigest: snapshot.fileDigest }),
          title: document.data.title,
          publishing: document.data.publishing,
          variables: document.data.variables,
          content: items,
          offset: start,
          returned: items.length,
          total,
          truncated,
          ...(truncated ? { nextOffset } : {}),
          ...(tooLarge ? { itemTooLarge: true } : {}),
        }
      }

      for (let index = start; index < stop; index += 1) {
        const node = document.data.content[index]
        if (!node) break
        const detachedNode = JSON.parse(canonicalJson(node)) as unknown
        const candidate = makeResult([...content, detachedNode], false)
        if (byteLength(JSON.stringify(candidate)) > request.maxBytes) {
          itemTooLarge = true
          break
        }
        content.push(detachedNode)
      }
      let result = makeResult(content, itemTooLarge)
      while (content.length > 0 && byteLength(JSON.stringify(result)) > request.maxBytes) {
        content.pop()
        result = makeResult(content, true)
      }
      if (byteLength(JSON.stringify(result)) > request.maxBytes) {
        throw new ApplicationServiceError("INVALID_INPUT", "maxBytes is too small for the selected target metadata; increase the read budget.")
      }
      return result
    },
  }
}
