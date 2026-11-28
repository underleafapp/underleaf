import path from "node:path"
import { z } from "zod"
import { fileDigest, readBoundedFile, writeAtomicFile } from "../files/io"
import { RuntimeError, checkAbort, hasErrorCode } from "../errors"

const identitySchema = z.object({
  namespace: z.enum(["document", "lifecycle"]),
  requestHash: z.string().min(1),
}).strict()

export type LocalMutationNamespace = z.infer<typeof identitySchema>["namespace"]

/** Binds one operation ID to one mutation family and request for a local target. */
export class LocalOperationIdentityStore {
  private file(targetFile: string, operationId: string): string {
    const key = fileDigest(new TextEncoder().encode(operationId))
    return path.join(path.dirname(targetFile), `.${path.basename(targetFile)}.operation-identities`, `${key}.json`)
  }

  async bind(targetFile: string, operationId: string, namespace: LocalMutationNamespace, requestHash: string, signal?: AbortSignal): Promise<void> {
    const file = this.file(targetFile, operationId)
    let current: z.infer<typeof identitySchema> | null = null
    try {
      const bytes = await readBoundedFile(file, 4096, signal)
      current = identitySchema.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)))
    } catch (error) {
      if (hasErrorCode(error, "ENOENT")) current = null
      else if (error instanceof RuntimeError && error.code === "CANCELLED") throw error
      else throw new RuntimeError("STORAGE_UNAVAILABLE", "The local operation identity record is damaged. Preserve it before retrying.", { cause: error })
    }
    checkAbort(signal)
    if (current) {
      if (current.namespace !== namespace || current.requestHash !== requestHash) {
        throw new RuntimeError("OPERATION_ID_REUSED", "This operation ID is already bound to a different local mutation.")
      }
      return
    }
    const bytes = new TextEncoder().encode(JSON.stringify({ namespace, requestHash }))
    try { await writeAtomicFile(file, bytes, { signal }) }
    catch (cause) { throw new RuntimeError("STORAGE_UNAVAILABLE", "The local operation ID could not be recorded safely.", { cause }) }
  }
}
