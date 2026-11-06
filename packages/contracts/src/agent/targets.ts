import { z } from "zod"

export const DOCUMENT_TARGET_KINDS = ["cloud", "local"] as const
export const DOCUMENT_TARGET_KIND_SCHEMA = z.enum(DOCUMENT_TARGET_KINDS)

/** The explicitly selected authority for a document operation. */
export const DOCUMENT_TARGET_SCHEMA = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("cloud"),
    profile: z.string().trim().min(1).max(64),
    documentId: z.string().trim().min(1).max(500),
  }).strict(),
  z.object({
    kind: z.literal("local"),
    path: z.string().trim().min(1).max(4096).refine((path) => !path.includes("\0"), "Path must not contain a null byte"),
  }).strict(),
])

export type DocumentTarget = z.infer<typeof DOCUMENT_TARGET_SCHEMA>

/** Revisions are opaque to transports; local file digests are separate from document revisions. */
export const REVISION_EXPECTATION_SCHEMA = z.object({
  revision: z.string().trim().min(1).max(1000).optional(),
  serverVersion: z.number().int().positive().optional(),
  fileDigest: z.string().trim().min(1).max(256).optional(),
}).strict()

export type RevisionExpectation = z.infer<typeof REVISION_EXPECTATION_SCHEMA>

export function validateTargetRevisionPair(
  target: DocumentTarget,
  expected: RevisionExpectation,
  options: { localRevision?: boolean } = {},
): string | null {
  switch (target.kind) {
    case "cloud":
      return expected.revision && expected.serverVersion !== undefined && expected.fileDigest === undefined
        ? null
        : "Cloud mutations require a revision and serverVersion, and do not accept a fileDigest"
    case "local":
      // Operation envelopes also accept the document revision for local files; the service
      // swaps it for the file digest it read, so the commit stays compare-and-swap.
      if (options.localRevision && expected.serverVersion === undefined && (expected.fileDigest === undefined) !== (expected.revision === undefined)) return null
      return expected.fileDigest && expected.revision === undefined && expected.serverVersion === undefined
        ? null
        : "Local mutations require only the observed fileDigest"
  }
}
