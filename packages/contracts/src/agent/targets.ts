import { z } from "zod"

export const DOCUMENT_TARGET_KINDS = ["local"] as const
export const DOCUMENT_TARGET_KIND_SCHEMA = z.enum(DOCUMENT_TARGET_KINDS)

/** The local file a document operation works on. */
export const DOCUMENT_TARGET_SCHEMA = z.object({
  kind: z.literal("local"),
  path: z.string().trim().min(1).max(4096).refine((path) => !path.includes("\0"), "Path must not contain a null byte"),
}).strict()

export type DocumentTarget = z.infer<typeof DOCUMENT_TARGET_SCHEMA>

/** Revisions are opaque to transports; local file digests are separate from document revisions. */
export const REVISION_EXPECTATION_SCHEMA = z.object({
  revision: z.string().trim().min(1).max(1000).optional(),
  fileDigest: z.string().trim().min(1).max(256).optional(),
}).strict()

export type RevisionExpectation = z.infer<typeof REVISION_EXPECTATION_SCHEMA>

export function validateTargetRevisionPair(
  _target: DocumentTarget,
  expected: RevisionExpectation,
  options: { localRevision?: boolean } = {},
): string | null {
  // Operation envelopes also accept the document revision for local files; the service
  // swaps it for the file digest it read, so the commit stays compare-and-swap.
  if (options.localRevision && (expected.fileDigest === undefined) !== (expected.revision === undefined)) return null
  return expected.fileDigest && expected.revision === undefined
    ? null
    : "Local mutations require only the observed fileDigest"
}
