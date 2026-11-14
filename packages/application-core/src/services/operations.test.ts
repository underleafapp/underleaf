import { describe, expect, it, vi } from "vitest"
import { OPERATION_RESULT_SCHEMA } from "@underleaf/contracts/agent/results"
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
import { OPERATION_ENVELOPE_SCHEMA } from "@underleaf/contracts/agent/operations"
import { digest } from "@underleaf/document-core/digest"
import type { OperationExpander } from "../ports/markdown"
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

  it("returns an injected document check in place of the reference-only diagnostics, capped at 500", async () => {
    const repository = await MemoryDocumentRepository.create()
    const checkDocument = vi.fn(async () => Array.from({ length: 800 }, (_, index) => ({ code: "equation-unconvertible", severity: "error" as const, message: `Problem ${index}`, path: [`b${index}`] })))
    const service = createDocumentOperationService({ repository, checkDocument, now: () => "2026-01-01T00:00:02.000Z" })
    const result = await service.apply(cloudEnvelope("op-check", [
      { name: "insertNodes", args: { nodes: [{ id: "see", type: "p", children: [{ type: "ref", target: "missing", children: [{ text: "" }] }] }] } },
    ], repository.revision, repository.serverVersion), ACTOR)
    expect(result).toMatchObject({ ok: true, applied: true })
    expect(checkDocument).toHaveBeenCalledWith(expect.arrayContaining([expect.objectContaining({ id: "see" })]), expect.anything())
    expect(result.ok && result.diagnostics).toHaveLength(500)
    expect(result.ok && result.diagnostics[0]).toMatchObject({ code: "equation-unconvertible", path: ["b0"] })
  })

  it("falls back to reference diagnostics and still commits when the injected check throws", async () => {
    const repository = await MemoryDocumentRepository.create()
    const checkDocument = vi.fn(async () => { throw new Error("loader failed") })
    const service = createDocumentOperationService({ repository, checkDocument, now: () => "2026-01-01T00:00:02.000Z" })
    const result = await service.apply(cloudEnvelope("op-check-throws", [
      { name: "insertNodes", args: { nodes: [{ id: "see", type: "p", children: [{ type: "ref", target: "missing", children: [{ text: "" }] }] }] } },
    ], repository.revision, repository.serverVersion), ACTOR)
    expect(checkDocument).toHaveBeenCalled()
    expect(result).toMatchObject({ ok: true, applied: true })
    expect(result.ok && result.diagnostics.map((item) => item.code)).toEqual(["reference-unresolved"])
  })

  describe("importBibtex", () => {
    const SMITH = "@article{smith2020, author = {Smith, Jane and Doe, John}, title = {A study of {M}\\\"uller}, journal = {Journal of Things}, year = 2020, address = {Paris}}"
    const BIBLIOGRAPHY = { id: "bib", type: "bibliography", style: "apa", entries: [{ key: "smith2020", type: "book", title: "Kept title", year: 1999 }], children: [{ text: "" }] }

    async function run(operationId: string, args: Record<string, unknown>, document = makeDocument()) {
      const repository = await MemoryDocumentRepository.create(document)
      const service = createDocumentOperationService({ repository, now: () => "2026-01-01T00:00:02.000Z" })
      const result = await service.apply(cloudEnvelope(operationId, [{ name: "importBibtex", args }], repository.revision, repository.serverVersion), ACTOR)
      return { repository, result }
    }

    it("appends a bibliography with a deterministic ID and surfaces parser diagnostics", async () => {
      const first = await run("import-1", { bibtex: SMITH })
      const second = await run("import-2", { bibtex: SMITH })
      expect(first.result).toMatchObject({ ok: true, applied: true, persisted: true })
      const added = first.repository.document.content.at(-1)
      expect(added).toMatchObject({ type: "bibliography", style: "ieee", entries: [{ key: "smith2020", type: "article", title: "A study of Müller", authors: ["Smith, Jane", "Doe, John"], year: 2020, venue: "Journal of Things" }] })
      expect(added?.id).toMatch(/^bibliography-[0-9a-f]{8}$/)
      expect(second.repository.document.content.at(-1)?.id).toBe(added?.id)
      expect(first.result.ok && first.result.changes.inserted).toEqual([added?.id])
      expect(first.result.ok && first.result.diagnostics).toEqual(expect.arrayContaining([
        expect.objectContaining({ code: "bibtex-unmapped-field", severity: "warning", path: [added?.id], message: expect.stringContaining("address") }),
      ]))
    })

    it("keeps existing entries on a key conflict by default and reports it", async () => {
      const { repository, result } = await run("import-skip", { bibtex: `${SMITH}\n@book{lee2019, author = {Lee, Kim}, title = {Big Book}, year = 2019}` }, makeDocument([BIBLIOGRAPHY] as UnderleafDocument["content"]))
      expect(result.ok && result.diagnostics).toEqual(expect.arrayContaining([
        expect.objectContaining({ code: "bibtex-key-conflict", severity: "warning", message: expect.stringContaining("smith2020") }),
      ]))
      expect(repository.document.content).toHaveLength(1)
      expect(repository.document.content[0]).toMatchObject({ id: "bib", style: "apa" })
      expect((repository.document.content[0] as { entries: Array<{ key: string; title: string }> }).entries.map((entry) => [entry.key, entry.title])).toEqual([["smith2020", "Kept title"], ["lee2019", "Big Book"]])
    })

    it("replaces conflicting entries in place when asked", async () => {
      const { repository, result } = await run("import-replace", { bibtex: SMITH, onConflict: "replace", bibliographyId: "bib" }, makeDocument([BIBLIOGRAPHY] as UnderleafDocument["content"]))
      expect(result.ok && result.diagnostics).toEqual(expect.arrayContaining([expect.objectContaining({ code: "bibtex-key-conflict", severity: "info" })]))
      expect((repository.document.content[0] as { entries: Array<{ key: string; title: string }> }).entries).toEqual([expect.objectContaining({ key: "smith2020", type: "article", title: "A study of Müller" })])
    })

    it("is a no-write success when every entry is skipped, and replays by operation ID", async () => {
      const document = makeDocument([BIBLIOGRAPHY] as UnderleafDocument["content"])
      const { repository, result } = await run("import-noop", { bibtex: "@book{smith2020, title = {Other}}" }, document)
      expect(result).toMatchObject({ ok: true, applied: false })
      expect(repository.document.content).toEqual(document.content)
    })

    it("replays a retried import by operation ID and merges a re-import under a new ID without a second bibliography", async () => {
      const repository = await MemoryDocumentRepository.create()
      const service = createDocumentOperationService({ repository, now: () => "2026-01-01T00:00:02.000Z" })
      const envelope = cloudEnvelope("import-a", [{ name: "importBibtex", args: { bibtex: SMITH } }], repository.revision, repository.serverVersion)
      const first = await service.apply(envelope, ACTOR)
      expect(await service.apply(envelope, ACTOR)).toEqual(first)
      expect(repository.commits).toBe(1)
      const again = await service.apply(cloudEnvelope("import-b", [{ name: "importBibtex", args: { bibtex: SMITH } }], repository.revision, repository.serverVersion), ACTOR)
      expect(again).toMatchObject({ ok: true, applied: false })
      expect(repository.document.content.filter((node) => node.type === "bibliography")).toHaveLength(1)
    })

    it("never reuses an existing node ID for the generated bibliography", async () => {
      const probe = await run("import-probe", { bibtex: SMITH })
      const taken = probe.repository.document.content.at(-1)!.id
      const { repository, result } = await run("import-collide", { bibtex: SMITH }, makeDocument([{ id: taken, type: "p", children: [{ text: "Taken" }] }] as UnderleafDocument["content"]))
      expect(result).toMatchObject({ ok: true, applied: true })
      const ids = repository.document.content.map((node) => node.id)
      expect(new Set(ids).size).toBe(2)
      expect(repository.document.content.at(-1)).toMatchObject({ type: "bibliography", id: `${taken}-2` })
    })

    it("keeps the result schema-valid for a huge BibTeX file full of warnings", async () => {
      const bibtex = Array.from({ length: 1900 }, (_, index) => `@article{k${index}, title = {T${index}}, a={1}, b={2}, year = {n.d.}}`).join("\n")
      const { result } = await run("import-huge", { bibtex })
      expect(result.ok).toBe(true)
      if (result.ok) expect(result.diagnostics.length).toBeLessThanOrEqual(700)
      expect(OPERATION_RESULT_SCHEMA.safeParse(result).success).toBe(true)
    })

    it("rejects BibTeX with nothing importable and unknown bibliography IDs", async () => {
      const empty = await run("import-empty", { bibtex: "@article{bad key, title = {x}}" })
      expect(empty.result).toMatchObject({ ok: false, error: { code: "INVALID_INPUT", message: expect.stringContaining("invalid") } })
      const missing = await run("import-missing", { bibtex: SMITH, bibliographyId: "nope" })
      expect(missing.result).toMatchObject({ ok: false, error: { code: "INVALID_INPUT" } })
      expect(empty.repository.commits).toBe(0)
    })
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

  describe("Markdown operations", () => {
    const expandOperations: OperationExpander = (_state, operations, operationId) => {
      let expansions = 0
      const expanded: Array<{ name: string; args: Record<string, unknown> }> = []
      const sourceIndexes: number[] = []
      operations.forEach((operation, index) => {
        if (operation.name === "insertMarkdown") {
          expansions += 1
          expanded.push({ name: "insertNodes", args: { nodes: [{ id: `md-${operationId}-1`, type: "p", children: [{ text: String(operation.args.markdown) }] }], ...(operation.args.afterId ? { afterId: operation.args.afterId } : {}) } })
          sourceIndexes.push(index)
        } else { expanded.push(operation); sourceIndexes.push(index) }
      })
      return operations.some((operation) => operation.args.markdown === "fail")
        ? { ok: false, error: "The Markdown contains no blocks to write.", operationIndex: operations.findIndex((operation) => operation.args.markdown === "fail") }
        : { ok: true, operations: expanded, diagnostics: expansions ? [{ code: "markdown-test", severity: "info", message: "expanded", path: [`md-${operationId}-1`] }] : [], sourceIndexes }
    }

    it("expands before the engine runs, reports codec diagnostics, and keeps receipts keyed on the original request", async () => {
      const repository = await MemoryDocumentRepository.create()
      const service = createDocumentOperationService({ repository, expandOperations })
      const envelope = cloudEnvelope("md-op", [{ name: "insertMarkdown", args: { markdown: "Inserted", afterId: "paragraph-1" } }], repository.revision, repository.serverVersion)
      const result = await service.apply(envelope, ACTOR)

      expect(result).toMatchObject({ ok: true, applied: true, changes: { inserted: ["md-md-op-1"] }, diagnostics: [{ code: "markdown-test", path: ["md-md-op-1"] }] })
      expect(repository.document.content.map((node) => node.id)).toEqual(["paragraph-1", "md-md-op-1"])
      expect(repository.receipts.get("md-op")?.requestHash).toBe(await digest(OPERATION_ENVELOPE_SCHEMA.parse(envelope)))

      const retry = await service.apply(envelope, ACTOR)
      expect(retry).toEqual(result)
      expect(repository.commits).toBe(1)
      const reused = await service.apply({ ...envelope, operations: [{ name: "insertMarkdown", args: { markdown: "Different" } }] }, ACTOR)
      expect(reused).toMatchObject({ ok: false, error: { code: "OPERATION_ID_REUSED" } })
    })

    it("reports conversion errors with the failing operation index and never commits", async () => {
      const repository = await MemoryDocumentRepository.create()
      const service = createDocumentOperationService({ repository, expandOperations })
      const result = await service.apply(cloudEnvelope("md-fail", [
        { name: "setTitle", args: { title: "T" } },
        { name: "insertMarkdown", args: { markdown: "fail" } },
      ], repository.revision, repository.serverVersion), ACTOR)

      expect(result).toMatchObject({ ok: false, error: { code: "INVALID_INPUT", details: { operationIndex: 1 } } })
      expect(repository.commits).toBe(0)
    })

    it("maps native failures after expansion back to the original operation index", async () => {
      const repository = await MemoryDocumentRepository.create()
      const service = createDocumentOperationService({ repository, expandOperations })
      const result = await service.apply(cloudEnvelope("md-index", [
        { name: "insertMarkdown", args: { markdown: "A" } },
        { name: "removeNodes", args: { nodeIds: ["missing"] } },
      ], repository.revision, repository.serverVersion), ACTOR)

      expect(result).toMatchObject({ ok: false, error: { code: "INVALID_INPUT", details: { operationIndex: 1 } } })
    })

    it("declines Markdown operations when the runtime has no codec", async () => {
      const repository = await MemoryDocumentRepository.create()
      const result = await createDocumentOperationService({ repository }).apply(cloudEnvelope("md-none", [{ name: "insertMarkdown", args: { markdown: "x" } }], repository.revision, repository.serverVersion), ACTOR)
      expect(result).toMatchObject({ ok: false, error: { code: "CAPABILITY_UNAVAILABLE" } })
    })
  })

  describe("compact reads", () => {
    const compact = {
      render: (nodes: readonly unknown[]) => nodes.map((node, index) => ({
        markdown: `block ${(node as { id: string }).id} {#${(node as { id: string }).id}}`,
        joinPrevious: index > 0 && index % 2 === 0 ? "\n" as const : "\n\n" as const,
      })),
    }

    it("pages by blocks, keeps revision and digest semantics, and honours the byte budget", async () => {
      const content = Array.from({ length: 5 }, (_unused, index) => ({ id: `n${index}`, type: "p" as const, children: [{ text: "x" }] }))
      const repository = await MemoryDocumentRepository.create(makeDocument(content))
      const reader = createBoundedDocumentReader(repository, { compact })
      const first = await reader.read({ target: TARGET, offset: 1, limit: 3, format: "compact" })
      const json = await reader.read({ target: TARGET, offset: 1, limit: 3 })

      expect(first).toMatchObject({ format: "compact", content: [], offset: 1, returned: 3, total: 5, truncated: true, nextOffset: 4, revision: json.revision, serverVersion: json.serverVersion })
      expect(first.markdown).toBe("block n1 {#n1}\n\nblock n2 {#n2}\nblock n3 {#n3}")
      expect(json.format).toBeUndefined()

      const long = createBoundedDocumentReader(repository, { compact: { render: (nodes) => nodes.map(() => ({ markdown: "y".repeat(300), joinPrevious: "\n\n" as const })) } })
      const tight = await long.read({ target: TARGET, limit: 5, maxBytes: 1_024, format: "compact" })
      expect(tight.returned).toBeLessThan(5)
      expect(tight).toMatchObject({ truncated: true, nextOffset: tight.returned })
      await expect(reader.read({ target: TARGET, format: "compact", expectedRevision: "stale" })).rejects.toMatchObject({ code: "STALE_REVISION" })
    })

    it("refuses compact reads when no codec is wired", async () => {
      const repository = await MemoryDocumentRepository.create()
      await expect(createBoundedDocumentReader(repository).read({ target: TARGET, format: "compact" })).rejects.toMatchObject({ code: "CAPABILITY_UNAVAILABLE" })
    })
  })

  describe("agent design policy", () => {
    const styled = { id: "loud", type: "p", fontSize: 30, children: [{ text: "Loud", color: "#ff0000", bold: true }] }

    it("drops hand styling from agent writes and reports it", async () => {
      const repository = await MemoryDocumentRepository.create()
      const service = createDocumentOperationService({ repository })
      const result = await service.apply(cloudEnvelope("agent-style", [{ name: "insertNodes", args: { nodes: [styled], afterId: "paragraph-1" } }], repository.revision, repository.serverVersion), ACTOR)
      expect(result.ok).toBe(true)
      expect(repository.document.content[1]).toEqual({ id: "loud", type: "p", children: [{ text: "Loud", bold: true }] })
      expect(result.ok && result.diagnostics.map((diagnostic) => [diagnostic.code, diagnostic.path])).toEqual([["design-style-dropped", ["loud"]]])
    })

    it("keeps styling written by people and by restores", async () => {
      const website = await MemoryDocumentRepository.create()
      await createDocumentOperationService({ repository: website }).apply(cloudEnvelope("person-style", [{ name: "insertNodes", args: { nodes: [styled], afterId: "paragraph-1" } }], website.revision, website.serverVersion), { source: "website", principalId: "user-1" })
      expect(website.document.content[1]).toEqual(styled)

      const restored = await MemoryDocumentRepository.create()
      const state = { content: [styled], title: "Draft", publishing: {}, variables: [] }
      await createDocumentOperationService({ repository: restored }).apply(cloudEnvelope("restore", [{ name: "replaceDocumentState", args: { state } }], restored.revision, restored.serverVersion), ACTOR)
      expect(restored.document.content[0]).toEqual(styled)
    })
  })
})
