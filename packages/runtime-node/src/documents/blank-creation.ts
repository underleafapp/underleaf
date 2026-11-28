import path from "node:path"
import { randomUUID } from "node:crypto"
import { mkdir } from "node:fs/promises"
import { z } from "zod"
import { digest } from "@underleaf/document-core/digest"
import { createBlankDocument } from "@underleaf/document-core/create"
import { UNDERLEAF_DOCUMENT_SCHEMA } from "@underleaf/document-core/schema"
import { readBoundedFile, publishFileUnderLock } from "../files/io"
import { withFileLock } from "../files/lock"
import { resolveProjectPath } from "../files/paths"
import { RuntimeError, checkAbort, hasErrorCode } from "../errors"

const CLAIM_SCHEMA = z.object({ version: z.literal(1), operationId: z.string(), document: UNDERLEAF_DOCUMENT_SCHEMA }).strict()

/** A collection claim preserves generated fields across retries and process exits. */
export async function prepareLocalBlankDocument(root: string, request: { rootPath: string; title: string; operationId: string }, signal?: AbortSignal) {
  const collection = await resolveProjectPath(root, request.rootPath, true)
  const directory = await resolveProjectPath(root, path.join(collection, ".underleaf-creation"), true)
  await mkdir(directory, { recursive: true, mode: 0o700 })
  const file = path.join(directory, `${await digest(request.operationId)}.json`)
  return withFileLock(file, async () => {
    checkAbort(signal)
    let raw: unknown
    try { raw = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(await readBoundedFile(file, 64_000))) }
    catch (cause) {
      if (!hasErrorCode(cause, "ENOENT")) throw new RuntimeError("STORAGE_UNAVAILABLE", "The document creation claim could not be read. Preserve it before retrying.", { cause })
    }
    if (raw !== undefined) {
      const claim = CLAIM_SCHEMA.safeParse(raw)
      if (!claim.success || claim.data.operationId !== request.operationId) throw new RuntimeError("STORAGE_UNAVAILABLE", "The document creation claim is invalid. Preserve it before retrying.")
      if (claim.data.document.title !== request.title) throw new RuntimeError("OPERATION_ID_REUSED", "This creation operation ID was already used with different arguments.")
      return claim.data.document
    }
    const document = createBlankDocument(request.title, { id: randomUUID(), createdAt: new Date().toISOString() })
    await publishFileUnderLock(file, new TextEncoder().encode(JSON.stringify({ version: 1, operationId: request.operationId, document })), { signal })
    return document
  }, { signal })
}
