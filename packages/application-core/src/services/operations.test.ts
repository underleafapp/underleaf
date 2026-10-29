import { describe, expect, it } from "vitest"
import type { DocumentTarget } from "@underleaf/contracts/agent/targets"
import { documentRevision } from "@underleaf/document-core/digest"
import { UNDERLEAF_DOCUMENT_SCHEMA, type UnderleafDocument } from "@underleaf/document-core/schema"
import type {
  CommitMutationOutcome,
  CommitMutationRequest,
  DocumentRepository,
  MutationReceipt,
  RepositoryReadOutcome,
} from "../ports/documents"
import type { NativeDocumentState } from "@underleaf/document-core/operations"
import { createBoundedDocumentReader } from "./read"
import { createDocumentOperationService, deriveDocumentChanges } from "./operations"

const TARGET: DocumentTarget = { kind: "cloud", profile: "work", documentId: "doc-1" }
const ACTOR = { source: "cli" as const, principalId: "user-1", grantId: "grant-1" }

function makeDocument(content?: UnderleafDocument["content"]): UnderleafDocument {
  return UNDERLEAF_DOCUMENT_SCHEMA.parse({
    version: 2,
    schemaRevision: 2,
    id: "doc-1",
    title: "Draft",
    content: content ?? [{ id: "paragraph-1", type: "p", children: [{ text: "Hello" }] }],
    variables: [],
    publishing: {},
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  })
}

function targetKey(target: DocumentTarget): string {
  return `${target.kind}:${target.kind === "local" ? target.path : target.documentId}`
}

class MemoryDocumentRepository implements DocumentRepository {
  document: UnderleafDocument
  revision: string
  serverVersion = 1
  readonly receipts = new Map<string, MutationReceipt>()
  commits = 0
  nextCommitOutcome: CommitMutationOutcome | undefined

  private constructor(document: UnderleafDocument, revision: string) {
    this.document = document
    this.revision = revision
  }

  static async create(document = makeDocument()): Promise<MemoryDocumentRepository> {
    return new MemoryDocumentRepository(document, await documentRevision(document))
  }

  async read(target: DocumentTarget, options?: { minimumServerVersion?: number }): Promise<RepositoryReadOutcome> {
    if (targetKey(target) !== targetKey(TARGET)) return { kind: "not-found" }
    if (options?.minimumServerVersion !== undefined && this.serverVersion < options.minimumServerVersion) {
      return { kind: "version-not-visible", actualVersion: this.serverVersion }
    }
    return {
      kind: "found",
      snapshot: {
        target,
        document: this.document,
        revision: this.revision,
        serverVersion: this.serverVersion,
        writable: true,
      },
    }
  }

  async findMutationReceipt(target: DocumentTarget, operationId: string): Promise<MutationReceipt | null> {
    return targetKey(target) === targetKey(TARGET) ? this.receipts.get(operationId) ?? null : null
  }

  async commitMutation(request: CommitMutationRequest): Promise<CommitMutationOutcome> {
    this.commits += 1
    if (this.nextCommitOutcome) {
      const outcome = this.nextCommitOutcome
      this.nextCommitOutcome = undefined
      return outcome
    }
    if (targetKey(request.target) !== targetKey(TARGET)
      || request.expectedRevision.revision !== this.revision
      || request.expectedRevision.serverVersion !== this.serverVersion) {
      return { kind: "conflict", currentRevision: this.revision, currentServerVersion: this.serverVersion }
    }

    this.document = request.document
    this.revision = await documentRevision(request.document)
    this.serverVersion += 1
    const result = {
      ...request.preparedResult,
      persisted: true,
      writeKnown: true,
      revision: this.revision,
      serverVersion: this.serverVersion,
    }
    const receipt: MutationReceipt = {
      operationId: request.operationId,
      requestHash: request.requestHash,
      result,
      recordedAt: "2026-01-01T00:00:01.000Z",
    }
    this.receipts.set(request.operationId, receipt)
    return { kind: "committed", receipt }
  }
}

function cloudEnvelope(operationId: string, operations: Array<{ name: string; args: Record<string, unknown> }>, revision: string, serverVersion: number) {
  return {
    apiVersion: 1,
    operationId,
    target: TARGET,
    expectedRevision: { revision, serverVersion },
    operations,
  }
}

describe("document application services", () => {
  it("derives stable changes through arrays and nested table content", () => {
    const state = (content: UnderleafDocument["content"]): NativeDocumentState => ({
      content,
      title: "Draft",
      publishing: {},
      variables: [],
    })
    const before = state([{
      id: "table",
      type: "table",
      children: [{
        id: "row",
        type: "tr",
        children: [
          { id: "cell", type: "td", children: [{ id: "paragraph", type: "p", children: [{ text: "Before" }] }] },
          { id: "removed-cell", type: "td", children: [{ text: "Removed" }] },
        ],
      }],
    }])
    const after = state([{
      id: "table",
      type: "table",
      children: [{
        id: "row",
        type: "tr",
        children: [
          { id: "cell", type: "td", children: [{ id: "paragraph", type: "p", children: [{ text: "After" }] }] },
          { id: "inserted-cell", type: "td", children: [{ text: "Inserted" }] },
        ],
      }],
    }])

    expect(deriveDocumentChanges(before, after)).toEqual({
      inserted: ["inserted-cell"],
      updated: ["row", "paragraph"],
      removed: ["removed-cell"],
      metadata: [],
    })
  })

  it("commits one atomic batch, returns its durable receipt, and replays by operation ID", async () => {
    const repository = await MemoryDocumentRepository.create()
    const service = createDocumentOperationService({ repository, now: () => "2026-01-01T00:00:02.000Z" })
    const envelope = cloudEnvelope("op-1", [
      { name: "setText", args: { nodeId: "paragraph-1", path: [0], text: "Edited" } },
      { name: "setTitle", args: { title: "Final" } },
    ], repository.revision, repository.serverVersion)

    const committed = await service.apply(envelope, ACTOR)
    expect(committed).toMatchObject({ ok: true, applied: true, persisted: true, writeKnown: true, serverVersion: 2, target: TARGET })
    expect(repository.document).toMatchObject({ title: "Final", content: [{ children: [{ text: "Edited" }] }] })
    expect(repository.commits).toBe(1)

    const replay = await service.apply(envelope, ACTOR)
    expect(replay).toEqual(committed)
    expect(repository.commits).toBe(1)

    const reused = await service.apply({
      ...envelope,
      operations: [{ name: "setTitle", args: { title: "Different request" } }],
    }, ACTOR)
    expect(reused).toMatchObject({ ok: false, error: { code: "OPERATION_ID_REUSED" } })
    expect(repository.commits).toBe(1)
  })

  it("reports broken references and citations in the write result, before any render", async () => {
    const repository = await MemoryDocumentRepository.create()
    const service = createDocumentOperationService({ repository, now: () => "2026-01-01T00:00:02.000Z" })
    const result = await service.apply(cloudEnvelope("op-refs", [
      { name: "insertNodes", args: { nodes: [
        { id: "see", type: "p", children: [{ text: "See " }, { type: "ref", target: "no-such-figure", children: [{ text: "" }] }, { type: "cite", keys: ["smith2020"], children: [{ text: "" }] }] },
      ] } },
    ], repository.revision, repository.serverVersion), ACTOR)
    expect(result).toMatchObject({ ok: true, applied: true })
    expect(result.ok && result.diagnostics).toEqual([
      expect.objectContaining({ code: "reference-unresolved", severity: "error", path: ["see"] }),
      expect.objectContaining({ code: "citation-without-bibliography", severity: "error", path: ["see"] }),
    ])
  })

  it("rejects a stale revision and an invalid later operation without persisting partial state", async () => {
    const repository = await MemoryDocumentRepository.create()
    const service = createDocumentOperationService({ repository })
    const originalRevision = repository.revision
    const first = await service.apply(cloudEnvelope("op-1", [{ name: "setTitle", args: { title: "Committed" } }], originalRevision, 1), ACTOR)
    expect(first.ok).toBe(true)

    const stale = await service.apply(cloudEnvelope("op-2", [{ name: "setTitle", args: { title: "Lost update" } }], originalRevision, 1), ACTOR)
    expect(stale).toMatchObject({ ok: false, error: { code: "STALE_REVISION" } })

    const revision = repository.revision
    const before = structuredClone(repository.document)
    const invalidBatch = await service.apply(cloudEnvelope("op-3", [
      { name: "setTitle", args: { title: "Staged" } },
      { name: "setText", args: { nodeId: "missing", path: [0], text: "No node" } },
    ], revision, repository.serverVersion), ACTOR)
    expect(invalidBatch).toMatchObject({ ok: false, error: { code: "INVALID_INPUT", details: { operationIndex: 1 } } })
    expect(repository.document).toEqual(before)
    expect(repository.commits).toBe(1)
  })

  it("reports uncertain acknowledgements as recoverable and never calls them successful writes", async () => {
    const repository = await MemoryDocumentRepository.create()
    repository.nextCommitOutcome = { kind: "unknown", traceId: "trace-1" }
    const service = createDocumentOperationService({ repository })
    const result = await service.apply(cloudEnvelope("op-unknown", [{ name: "setTitle", args: { title: "Maybe saved" } }], repository.revision, 1), ACTOR)

    expect(result).toMatchObject({ ok: false, error: { code: "COMMIT_UNKNOWN", retryable: true, traceId: "trace-1" } })
    expect(repository.document.title).toBe("Draft")
  })

  it("returns bounded read pages and marks a single item that exceeds the byte budget", async () => {
    const document = UNDERLEAF_DOCUMENT_SCHEMA.parse({
      ...makeDocument([
      { id: "large-paragraph", type: "p", children: [{ text: "x".repeat(1_500) }] },
      { id: "small-paragraph", type: "p", children: [{ text: "ok" }] },
      ]),
      publishing: { margin: "wide" },
      variables: [{ key: "audience", value: "researchers" }],
    })
    const repository = await MemoryDocumentRepository.create(document)
    const reader = createBoundedDocumentReader(repository)
    const result = await reader.read({ target: TARGET, offset: 0, limit: 20, maxBytes: 1_024 })

    expect(result).toMatchObject({ returned: 0, total: 2, truncated: true, nextOffset: 0, itemTooLarge: true })
    expect(result).toMatchObject({ publishing: { margin: "wide" }, variables: [{ key: "audience", value: "researchers" }] })
    const nextPage = await reader.read({ target: TARGET, offset: 1, limit: 20, maxBytes: 1_024 })
    expect(nextPage).toMatchObject({ returned: 1, truncated: false, content: [{ id: "small-paragraph" }] })
  })

  it("rejects a read budget that cannot contain the document settings metadata", async () => {
    const document = UNDERLEAF_DOCUMENT_SCHEMA.parse({
      ...makeDocument(),
      publishing: { coverPage: { text: "x".repeat(1_500) } },
    })
    const repository = await MemoryDocumentRepository.create(document)
    const reader = createBoundedDocumentReader(repository)

    await expect(reader.read({ target: TARGET, offset: 0, limit: 1, maxBytes: 1_024 }))
      .rejects.toMatchObject({ code: "INVALID_INPUT" })
  })

  it("returns the observed local file digest so a subsequent mutation can use that exact CAS expectation", async () => {
    const localTarget: DocumentTarget = { kind: "local", path: "/project/report.underleaf" }
    const document = makeDocument()
    const revision = await documentRevision(document)
    const repository = {
      read: async () => ({ kind: "found" as const, snapshot: {
        target: localTarget,
        document,
        revision,
        fileDigest: `sha256:${"b".repeat(64)}`,
        writable: true,
      } }),
      findMutationReceipt: async () => null,
      commitMutation: async () => ({ kind: "unknown" as const }),
    } satisfies DocumentRepository
    const result = await createBoundedDocumentReader(repository).read({ target: localTarget, limit: 1 })

    expect(result).toMatchObject({ target: localTarget, revision, fileDigest: `sha256:${"b".repeat(64)}` })
  })
})
