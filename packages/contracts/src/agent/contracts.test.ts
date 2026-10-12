import { describe, expect, it } from "vitest"
import { CAPABILITY_MANIFEST_SCHEMA } from "./capabilities"
import { JOB_STATUS_RESULT_SCHEMA } from "./jobs"
import { OPERATION_ENVELOPE_SCHEMA } from "./operations"
import { OPERATION_RESULT_SCHEMA } from "./results"
import { DOCUMENT_TARGET_SCHEMA, validateTargetRevisionPair } from "./targets"

describe("agent contracts", () => {
  it("requires revision expectations that match the explicitly selected target", () => {
    const cloud = DOCUMENT_TARGET_SCHEMA.parse({ kind: "cloud", profile: "work", documentId: "doc-1" })
    const local = DOCUMENT_TARGET_SCHEMA.parse({ kind: "local", path: "/tmp/notes.underleaf" })
    const live = DOCUMENT_TARGET_SCHEMA.parse({ kind: "live", connectionId: "editor-1", documentId: "doc-1" })

    expect(validateTargetRevisionPair(cloud, { revision: "sha256:one", serverVersion: 1 })).toBeNull()
    expect(validateTargetRevisionPair(cloud, { revision: "sha256:one", serverVersion: 1, fileDigest: "file" })).toContain("do not accept")
    expect(validateTargetRevisionPair(local, { fileDigest: "sha256:file" })).toBeNull()
    expect(validateTargetRevisionPair(local, { revision: "sha256:one", fileDigest: "sha256:file" })).toContain("only the observed fileDigest")
    expect(validateTargetRevisionPair(live, { revision: "sha256:one" })).toBeNull()
    expect(validateTargetRevisionPair(live, { revision: "sha256:one", serverVersion: 1 })).toContain("only the selected editor revision")
  })

  it("requires an explicit target and rejects unknown envelope fields", () => {
    const valid = {
      apiVersion: 1,
      operationId: "op-1",
      target: { kind: "cloud", profile: "work", documentId: "doc-1" },
      expectedRevision: { revision: "sha256:one", serverVersion: 1 },
      operations: [{ name: "setTitle", args: { title: "Updated" } }],
    }
    expect(OPERATION_ENVELOPE_SCHEMA.safeParse(valid).success).toBe(true)
    expect(OPERATION_ENVELOPE_SCHEMA.safeParse({ ...valid, target: undefined }).success).toBe(false)
    expect(OPERATION_ENVELOPE_SCHEMA.safeParse({ ...valid, other: true }).success).toBe(false)
    expect(OPERATION_ENVELOPE_SCHEMA.safeParse({ ...valid, expectedRevision: { revision: "sha256:one" } }).success).toBe(false)
    expect(OPERATION_ENVELOPE_SCHEMA.safeParse({ ...valid, operations: [{ name: "setTitle", args: { title: "Updated", ignored: true } }] }).success).toBe(true)
  })

  it("validates complete success, error, manifest, and job payloads", () => {
    const target = { kind: "local", path: "/tmp/notes.underleaf" }
    expect(OPERATION_RESULT_SCHEMA.safeParse({
      apiVersion: 1,
      ok: true,
      operationId: "op-1",
      target,
      applied: true,
      persisted: true,
      writeKnown: true,
      revision: "sha256:two",
      fileDigest: "sha256:file",
      changes: { inserted: [], updated: [], removed: [], metadata: ["title"] },
      diagnostics: [],
    }).success).toBe(true)
    expect(OPERATION_RESULT_SCHEMA.safeParse({
      apiVersion: 1,
      ok: true,
      operationId: "op-1",
      target,
      applied: true,
      persisted: true,
      revision: "sha256:two",
      changes: { inserted: [], updated: [], removed: [] },
    }).success).toBe(false)
    expect(OPERATION_RESULT_SCHEMA.safeParse({ apiVersion: 1, ok: false, error: { code: "STALE_REVISION", message: "Refresh", retryable: true } }).success).toBe(true)

    expect(CAPABILITY_MANIFEST_SCHEMA.safeParse({
      apiVersion: 1,
      document: { format: "UnderleafDocument", version: 2, schemaRevision: 2, maxNodes: 100, maxDepth: 10 },
      operations: [{ id: "setTitle", description: "Change a title", targets: ["cloud"], mutates: true, destructive: false, requiredCapabilities: [], maxPayloadBytes: 1000 }],
      limits: { maxBatchOperations: 10, maxReadBytes: 1000, maxReadItems: 20 },
    }).success).toBe(true)
    expect(JOB_STATUS_RESULT_SCHEMA.safeParse({
      jobId: "job-1", status: "succeeded", createdAt: "2026-10-11T00:00:00.000Z", updatedAt: "2026-10-11T00:00:01.000Z", canCancel: false,
    }).success).toBe(true)
  })
})
