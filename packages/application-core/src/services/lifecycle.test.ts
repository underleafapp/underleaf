import { describe, expect, it } from "vitest"
import type { DocumentTarget } from "@underleaf/contracts/agent/targets"
import type { DocumentLifecyclePort, OperationSuccessResult } from "../ports/documents"
import { ApplicationServiceError } from "./errors"
import { createDocumentLifecycleService } from "./lifecycle"

const TARGET: DocumentTarget = { kind: "cloud", profile: "work", documentId: "doc-1" }
const ACTOR = { source: "mcp" as const, principalId: "user-1" }

function success(operationId: string, target: DocumentTarget): OperationSuccessResult {
  return {
    apiVersion: 1,
    ok: true,
    operationId,
    target,
    applied: true,
    persisted: true,
    writeKnown: true,
    revision: "sha256:next",
    serverVersion: 2,
    changes: { inserted: [], updated: [], removed: [] },
    diagnostics: [],
  }
}

describe("document lifecycle service", () => {
  it("normalizes list inputs and keeps actor and pagination data at the port boundary", async () => {
    let observed: Parameters<DocumentLifecyclePort["list"]> | undefined
    const port = {
      list: async (...args: Parameters<DocumentLifecyclePort["list"]>) => {
        observed = args
        return { documents: [], truncated: false }
      },
      create: async () => ({ target: TARGET, revision: "sha256:new", serverVersion: 1 }),
      rename: async (request: Parameters<DocumentLifecyclePort["rename"]>[0]) => success(request.operationId, request.target),
      duplicate: async () => ({ target: TARGET, revision: "sha256:copy", serverVersion: 1 }),
      setStarred: async (request: Parameters<DocumentLifecyclePort["setStarred"]>[0]) => success(request.operationId, request.target),
      trash: async (request: Parameters<DocumentLifecyclePort["trash"]>[0]) => success(request.operationId, request.target),
      restore: async (request: Parameters<DocumentLifecyclePort["restore"]>[0]) => success(request.operationId, request.target),
      delete: async (request: Parameters<DocumentLifecyclePort["delete"]>[0]) => success(request.operationId, request.target),
    } satisfies DocumentLifecyclePort
    const service = createDocumentLifecycleService(port)

    await service.list({ scope: { kind: "cloud", profile: "work" }, query: "  notes  ", limit: 5 }, ACTOR)
    expect(observed?.[0]).toMatchObject({ scope: { kind: "cloud", profile: "work" }, query: "notes", limit: 5 })
    expect(observed?.[1]).toEqual(ACTOR)
  })

  it("enforces target-specific revision expectations before forwarding mutations", async () => {
    let renameCalls = 0
    const port = {
      list: async () => ({ documents: [], truncated: false }),
      create: async () => ({ target: TARGET, revision: "sha256:new", serverVersion: 1 }),
      rename: async (request: Parameters<DocumentLifecyclePort["rename"]>[0]) => {
        renameCalls += 1
        return success(request.operationId, request.target)
      },
      duplicate: async () => ({ target: TARGET, revision: "sha256:copy", serverVersion: 1 }),
      setStarred: async (request: Parameters<DocumentLifecyclePort["setStarred"]>[0]) => success(request.operationId, request.target),
      trash: async (request: Parameters<DocumentLifecyclePort["trash"]>[0]) => success(request.operationId, request.target),
      restore: async (request: Parameters<DocumentLifecyclePort["restore"]>[0]) => success(request.operationId, request.target),
      delete: async (request: Parameters<DocumentLifecyclePort["delete"]>[0]) => success(request.operationId, request.target),
    } satisfies DocumentLifecyclePort
    const service = createDocumentLifecycleService(port)

    await expect(service.rename({ target: TARGET, title: "Renamed", operationId: "op-1", expectedRevision: { revision: "sha256:one" } }, ACTOR))
      .rejects.toMatchObject({ code: "INVALID_INPUT" })
    expect(renameCalls).toBe(0)

    const result = await service.rename({
      target: TARGET,
      title: "Renamed",
      operationId: "op-2",
      expectedRevision: { revision: "sha256:one", serverVersion: 1 },
    }, ACTOR)
    expect(result).toMatchObject({ operationId: "op-2", target: TARGET, persisted: true, writeKnown: true })
    expect(renameCalls).toBe(1)
  })

  it("maps synchronous adapter exceptions and cancellation to typed errors", async () => {
    const port = {
      list: () => { throw new Error("adapter failed") },
      create: async () => ({ target: TARGET, revision: "sha256:new", serverVersion: 1 }),
      rename: async (request: Parameters<DocumentLifecyclePort["rename"]>[0]) => success(request.operationId, request.target),
      duplicate: async () => ({ target: TARGET, revision: "sha256:copy", serverVersion: 1 }),
      setStarred: async (request: Parameters<DocumentLifecyclePort["setStarred"]>[0]) => success(request.operationId, request.target),
      trash: async (request: Parameters<DocumentLifecyclePort["trash"]>[0]) => success(request.operationId, request.target),
      restore: async (request: Parameters<DocumentLifecyclePort["restore"]>[0]) => success(request.operationId, request.target),
      delete: async (request: Parameters<DocumentLifecyclePort["delete"]>[0]) => success(request.operationId, request.target),
    } satisfies DocumentLifecyclePort
    const service = createDocumentLifecycleService(port)

    await expect(service.list({ scope: { kind: "cloud", profile: "work" } }, ACTOR))
      .rejects.toBeInstanceOf(ApplicationServiceError)
    const controller = new AbortController()
    controller.abort()
    await expect(service.list({ scope: { kind: "cloud", profile: "work" } }, ACTOR, controller.signal))
      .rejects.toMatchObject({ code: "CANCELLED" })
  })
})
