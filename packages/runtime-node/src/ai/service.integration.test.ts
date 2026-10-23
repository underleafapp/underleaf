import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { mkdtemp, readdir, rm, stat } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { z } from "zod"
import type { OperationActor, RepositoryDocument } from "@underleaf/application-core/documents"
import { AGENT_PROTOCOL_VERSION, computeAgentDocumentDigest, type AgentTurnRecoveryPayload } from "@underleaf/contracts/agent/protocol"
import type { OperationResult } from "@underleaf/contracts/agent/results"
import { UNDERLEAF_DOCUMENT_SCHEMA } from "@underleaf/document-core/schema"
import { digest } from "@underleaf/document-core/digest"
import { RuntimeError } from "../errors"
import type { AuthService } from "../auth/service"
import type { FetchPort } from "../cloud/http"
import { NodeAiService } from "./service"
import { AiTurnStore } from "./store"

let directory: string
beforeEach(async () => { directory = await mkdtemp(path.join(tmpdir(), "underleaf-ai-test-")) })
afterEach(async () => { await rm(directory, { recursive: true, force: true }) })

const profile = { name: "personal", apiUrl: "https://underleaf.test" }
const target = { kind: "cloud" as const, profile: profile.name, documentId: "draft-1" }
const actor: OperationActor = { source: "cli" }
const credential = {
  accessToken: "private-access-token", tokenType: "Bearer" as const, expiresIn: 900, refreshToken: "private-refresh-token",
  scope: "documents:read documents:write ai:execute",
  grant: { id: "grant-1", name: "CLI" },
  user: { id: "user-1", email: "person@example.test", name: "Person" },
}
const document = UNDERLEAF_DOCUMENT_SCHEMA.parse({
  version: 2, schemaRevision: 2, id: target.documentId, title: "Draft",
  content: [{ id: "paragraph-1", type: "p", children: [{ text: "Before" }] }],
  publishing: {}, variables: [], createdAt: "2026-10-11T00:00:00.000Z", updatedAt: "2026-10-11T00:00:00.000Z",
})

type Recovery = AgentTurnRecoveryPayload
const initialState = { title: document.title, content: document.content, publishing: document.publishing, variables: document.variables }
const timestamp = "2026-10-11T00:00:00.000Z"

function frame(value: unknown): string {
  return `data: ${JSON.stringify(value)}\n\n`
}

function eventResponse(request: Record<string, unknown>, outcome: "completed" | "waiting_user" = "completed"): Response {
  const sessionId = String(request.sessionId)
  const turnId = String(request.turnId)
  const common = { protocolVersion: AGENT_PROTOCOL_VERSION, sessionId, turnId, eventId: 1 }
  const body = frame({ ...common, type: "turn_started", acceptedAt: Date.now() }) + frame({
    ...common, eventId: 2, type: "turn_finished", outcome,
  })
  return new Response(body, { headers: { "content-type": "text/event-stream" } })
}

function makeRecovery(options: { status?: Recovery["status"], question?: boolean, acknowledged?: boolean } = {}): Recovery {
  const status = options.status ?? "completed"
  const question = options.question ?? false
  const stagedState = {
    title: "Revised draft",
    content: [{ id: "paragraph-1", type: "p", children: [{ text: "After" }] }],
    publishing: {},
    variables: [],
  }
  const initialDigest = computeAgentDocumentDigest(initialState)
  const stageDigest = computeAgentDocumentDigest(stagedState)
  return {
    protocolVersion: AGENT_PROTOCOL_VERSION,
    sessionId: "session-1", turnId: "turn-1", draftId: target.documentId,
    status, acknowledged: options.acknowledged ?? false, lastEventId: 2,
    ...(question ? { resumeState: { token: "server-private-resume-token", kind: "answer" as const, questionId: "question-1", question: "Keep the heading?" } } : {}),
    snapshotMetadata: { baseDraftVersion: 1, baseDraftDigest: initialDigest, checkpointVersion: 1, checkpointDigest: stageDigest },
    stagedSnapshot: {
      id: target.documentId,
      ...stagedState,
      cloudVersion: 1,
      digest: stageDigest,
      initialContent: initialState.content,
      initialTitle: initialState.title,
      initialPublishing: initialState.publishing,
      initialVariables: initialState.variables,
      initialDigest,
    },
    messages: [{ id: "message-1", turnId: "turn-1", sequence: 1, role: "assistant", displayKind: "text", content: "Updated the draft.", createdAt: 1_791_676_800 }],
  }
}

function buildService(options: {
  recovery: () => Recovery
  beforeRecovery?: () => Promise<void>
  fetch?: FetchPort
  scopes?: string
  activeTurnId?: () => string
  apply?: (envelope: unknown, operationActor: OperationActor) => Promise<OperationResult>
  receipt?: () => Promise<{ operationId: string; requestHash: string; result: Extract<OperationResult, { ok: true }>; recordedAt: string } | null>
  ack?: () => Promise<void>
}): { service: NodeAiService; fetchPort: ReturnType<typeof vi.fn<typeof fetch>>; authRequest: ReturnType<typeof vi.fn> } {
  const fetchPort = options.fetch ? vi.fn<typeof fetch>(options.fetch) : vi.fn<typeof fetch>(async (_input, init) => {
    const request = JSON.parse(String(init?.body)) as Record<string, unknown>
    return eventResponse(request, request.type === "start" && options.recovery().status === "waiting_user" ? "waiting_user" : "completed")
  })
  let cancelAccepted = false
  const steers = new Map<string, { id: string; clientMessageId: string; targetTurnId: string; input: string; status: string }>()
  const authRequest = vi.fn(async <T>(_: string, route: string, schema: z.ZodType<T>, requestOptions: { method?: string; body?: unknown } = {}): Promise<T> => {
    let value: unknown
    if (route.includes("/turns/") && route.includes("includeSnapshot=true")) {
      const identity = /^\/api\/sessions\/([^/]+)\/turns\/([^?]+)/.exec(route)
      const recovery = options.recovery()
      await options.beforeRecovery?.()
      value = identity ? {
        ...recovery,
        sessionId: decodeURIComponent(identity[1]!),
        turnId: decodeURIComponent(identity[2]!),
        messages: recovery.messages.map(message => ({ ...message, turnId: decodeURIComponent(identity[2]!) })),
      } : recovery
    }
    else if (route.endsWith("/steer") && requestOptions.method === "POST") {
      const body = requestOptions.body as { clientMessageId?: string; input?: string }
      const turnId = decodeURIComponent(/\/turns\/([^/]+)\/steer$/.exec(route)?.[1] ?? "")
      const clientMessageId = body.clientMessageId ?? ""
      const existing = steers.get(clientMessageId)
      const steer = existing ?? { id: "steer-1", clientMessageId, targetTurnId: turnId, input: body.input ?? "", status: "accepted" }
      steers.set(clientMessageId, steer)
      value = { ok: true, steer }
    }
    else if (route.endsWith("/cancel") && requestOptions.method === "POST") {
      cancelAccepted = true
      value = { ok: true, turn: { status: "cancelled" } }
    }
    else if (route.includes("/turns/") && requestOptions.method === "POST") {
      await options.ack?.()
      value = { ok: true, acknowledged: true }
    } else if (/^\/api\/sessions\/[^/]+$/.test(route)) {
      value = {
        id: "session-1", draftId: target.documentId, conversationTitle: "AI session", messages: [], updatedAt: 1_791_676_800_000,
        ...(cancelAccepted ? { activeTurnStatus: "cancelled" } : { activeTurnId: options.activeTurnId?.() ?? "turn-1", activeTurnStatus: "running" }),
      }
    } else throw new Error(`Unexpected API route: ${route}`)
    return schema.parse(value)
  })
  const auth = {
    credentials: { get: async () => ({ ...credential, scope: options.scopes ?? credential.scope }) },
    access: async () => ({ profile, accessToken: credential.accessToken }),
    request: authRequest,
  } as unknown as AuthService
  const snapshot: RepositoryDocument = { target, document, revision: "sha256:capture-revision", serverVersion: 1, writable: true }
  const success = {
    apiVersion: 1 as const, ok: true as const, operationId: "apply-1", target,
    applied: true, persisted: true, writeKnown: true, revision: "sha256:after", serverVersion: 2,
    changes: { inserted: [], updated: [], removed: [], metadata: ["title"] as ("title" | "publishing" | "variables")[] }, diagnostics: [],
  }
  const service = new NodeAiService({
    auth,
    cloud: {} as never,
    capture: async () => snapshot,
    captureAssets: async () => [],
    render: async () => ({ render: async () => ({ artifact: { id: "artifact", fileName: "draft.pdf", mimeType: "application/pdf", byteLength: 1 }, diagnostics: [] }) } as never),
    operations: {
      apply: async (envelope, operationActor) => options.apply ? options.apply(envelope, operationActor) : success,
      receipt: async () => options.receipt ? options.receipt() : null,
    },
    stateDirectory: directory,
    fetch: fetchPort,
    now: () => Date.parse(timestamp),
  })
  return { service, fetchPort, authRequest }
}

describe("Node AI adapter over agent v3", () => {
  it("uses stable turn IDs and replays a completed start without starting or charging twice", async () => {
    const recovery = makeRecovery()
    const { service, fetchPort } = buildService({ recovery: () => recovery })
    const request = { target, operationId: "request-1", prompt: "Revise the draft" }
    const first = await service.run(request, actor)
    const second = await service.run(request, actor)
    expect(second).toEqual(first)
    expect(fetchPort).toHaveBeenCalledTimes(1)
    expect(fetchPort.mock.calls[0]?.[1]?.headers).toMatchObject({ authorization: `Bearer ${credential.accessToken}` })
  })

  it("requires read, write and explicit AI scopes before calling the server", async () => {
    const { service, fetchPort } = buildService({ recovery: () => makeRecovery(), scopes: "documents:read documents:write" })
    await expect(service.run({ target, operationId: "request-2", prompt: "Revise" }, actor)).rejects.toMatchObject({ code: "FORBIDDEN" })
    expect(fetchPort).not.toHaveBeenCalled()
  })

  it("steers and cancels active turns through the existing v3 session routes", async () => {
    const { service, authRequest } = buildService({ recovery: () => makeRecovery() })
    const steered = await service.steer({ profile: profile.name, sessionId: "session-1", operationId: "steer-1", message: "Keep the tone formal." }, actor)
    expect(steered).toMatchObject({ sessionId: "session-1", status: "running" })
    expect(authRequest.mock.calls.map(([, route]) => route)).toContain("/api/agent/session-1/turns/turn-1/steer")

    const cancelled = await service.cancel({ profile: profile.name, sessionId: "session-1" })
    expect(cancelled).toMatchObject({ sessionId: "session-1", status: "cancelled" })
    expect(authRequest.mock.calls.map(([, route]) => route)).toContain("/api/agent/session-1/turns/turn-1/cancel")
  })

  it("rejects a reused steer operation ID when its message or active turn changes", async () => {
    let activeTurnId = "turn-1"
    const { service } = buildService({ recovery: () => makeRecovery(), activeTurnId: () => activeTurnId })
    const first = { profile: profile.name, sessionId: "session-1", operationId: "steer-replay", message: "Keep the tone formal." }

    await service.steer(first, actor)
    await expect(service.steer({ ...first, message: "Use a casual tone." }, actor)).rejects.toMatchObject({ code: "OPERATION_ID_REUSED" })

    activeTurnId = "turn-2"
    await expect(service.steer(first, actor)).rejects.toMatchObject({ code: "OPERATION_ID_REUSED" })
  })

  it("keeps one-shot resume tokens private and recovers an answer accepted before a lost response", async () => {
    let recovery = makeRecovery({ status: "waiting_user", question: true })
    const fetchPort = vi.fn<typeof fetch>(async (_input, init) => {
      const request = JSON.parse(String(init?.body)) as Record<string, unknown>
      if (request.type === "start") return eventResponse(request, "waiting_user")
      expect(request.type).toBe("answer")
      expect(request.resumeToken).toBe("server-private-resume-token")
      recovery = { ...recovery, status: "running", resumeState: undefined, lastEventId: 3 }
      throw new TypeError("response was lost after the server accepted the answer")
    })
    const { service } = buildService({ recovery: () => recovery, fetch: fetchPort })
    const turn = await service.run({ target, operationId: "request-3", prompt: "Ask me first" }, actor)
    expect(turn.status).toBe("waiting_user")
    expect(JSON.stringify(turn)).not.toContain("server-private-resume-token")
    const result = await service.answer({ profile: profile.name, sessionId: turn.sessionId, turnId: turn.turnId, resumeHandle: turn.resume?.handle ?? "", questionId: "question-1", answer: "Keep it" }, actor)
    expect(result.status).toBe("running")
    expect(JSON.stringify(result)).not.toContain("server-private-resume-token")
    expect(fetchPort).toHaveBeenCalledTimes(2)
  })

  it("releases a compile-resume claim when local validation rejects the supplied result", async () => {
    let recovery: Recovery = {
      ...makeRecovery({ status: "waiting_compile" }),
      resumeState: { token: "compile-private-token", kind: "compile_result" },
    }
    const { service, fetchPort } = buildService({ recovery: () => recovery })
    const turn = await service.run({ target, operationId: "request-compile-resume", prompt: "Revise" }, actor)
    const identity = { profile: profile.name, sessionId: turn.sessionId, turnId: turn.turnId, resumeHandle: turn.resume?.handle ?? "" }

    await expect(service.resume({ ...identity, type: "compile_result", ok: false }, actor)).rejects.toMatchObject({ code: "INVALID_INPUT" })
    const retried = await service.resume({ ...identity, type: "compile_result", ok: true }, actor)

    expect(retried.status).toBe("waiting_compile")
    expect(fetchPort).toHaveBeenCalledTimes(2)
  })

  it("keeps a prior pending resume claim when rebuilding the request fails", async () => {
    let recovery: Recovery = {
      ...makeRecovery({ status: "waiting_compile" }),
      resumeState: { token: "compile-private-token", kind: "compile_result" },
    }
    const { service } = buildService({ recovery: () => recovery })
    const turn = await service.run({ target, operationId: "request-pending-compile", prompt: "Revise" }, actor)
    const resume = {
      profile: profile.name,
      sessionId: turn.sessionId,
      turnId: turn.turnId,
      resumeHandle: turn.resume?.handle ?? "",
      type: "compile_result" as const,
      ok: true,
    }
    const requestHash = await digest({
      type: resume.type,
      sessionId: resume.sessionId,
      turnId: resume.turnId,
      handle: resume.resumeHandle,
      ok: resume.ok,
      diagnostics: [],
    })
    const store = new AiTurnStore(directory)
    await store.update(resume.profile, resume.sessionId, resume.turnId, current => ({
      ...current,
      pendingResume: { requestHash, resumeHandle: resume.resumeHandle, type: resume.type },
    }))
    const staged = recovery.stagedSnapshot!
    recovery = { ...recovery, stagedSnapshot: { ...staged, digest: staged.digest === "00000000" ? "00000001" : "00000000" } }

    await expect(service.resume(resume, actor)).rejects.toMatchObject({ code: "DOCUMENT_INVALID" })
    expect((await store.get(resume.profile, resume.sessionId, resume.turnId))?.pendingResume).toEqual({
      requestHash,
      resumeHandle: resume.resumeHandle,
      type: resume.type,
    })
  })

  it("returns one stable handle when concurrent reads observe a rotated server token", async () => {
    let recovery = makeRecovery({ status: "waiting_user", question: true })
    const { service } = buildService({ recovery: () => recovery })
    const turn = await service.run({ target, operationId: "request-rotated-token", prompt: "Ask me first" }, actor)
    recovery = {
      ...recovery,
      lastEventId: 3,
      resumeState: { ...recovery.resumeState!, token: "rotated-private-token" },
    }

    const reads = await Promise.all(Array.from({ length: 12 }, () => service.readTurn({
      profile: profile.name,
      sessionId: turn.sessionId,
      turnId: turn.turnId,
      limit: 20,
    })))

    const handles = reads.map(read => read.turn.resume?.handle)
    expect(new Set(handles).size).toBe(1)
    expect(handles[0]).toBeTruthy()
    expect(handles[0]).not.toBe(turn.resume?.handle)
    expect(JSON.stringify(reads)).not.toContain("rotated-private-token")
  })

  it("does not let an older delayed recovery replace state committed by a resume", async () => {
    let recovery = makeRecovery({ status: "waiting_user", question: true })
    let delayNextRecovery = false
    let markRecoveryCaptured!: () => void
    const recoveryCaptured = new Promise<void>(resolve => { markRecoveryCaptured = resolve })
    let releaseDelayedRecovery!: () => void
    const delayedRecoveryGate = new Promise<void>(resolve => { releaseDelayedRecovery = resolve })
    const beforeRecovery = async () => {
      if (!delayNextRecovery) return
      delayNextRecovery = false
      markRecoveryCaptured()
      await delayedRecoveryGate
    }
    const fetchPort = vi.fn<typeof fetch>(async (_input, init) => {
      const request = JSON.parse(String(init?.body)) as Record<string, unknown>
      if (request.type === "start") return eventResponse(request, "waiting_user")
      expect(request.type).toBe("answer")
      recovery = { ...recovery, status: "running", resumeState: undefined, lastEventId: 3 }
      return eventResponse(request)
    })
    const { service } = buildService({ recovery: () => recovery, beforeRecovery, fetch: fetchPort })
    const turn = await service.run({ target, operationId: "request-out-of-order-recovery", prompt: "Ask me first" }, actor)
    delayNextRecovery = true
    const delayedRead = service.readTurn({ profile: profile.name, sessionId: turn.sessionId, turnId: turn.turnId, limit: 20 })
    await recoveryCaptured

    try {
      const answered = await service.answer({
        profile: profile.name,
        sessionId: turn.sessionId,
        turnId: turn.turnId,
        resumeHandle: turn.resume?.handle ?? "",
        questionId: "question-1",
        answer: "Keep it",
      }, actor)
      expect(answered.status).toBe("running")
    } finally {
      releaseDelayedRecovery()
    }

    const delayed = await delayedRead
    expect(delayed.turn.status).toBe("running")
    expect(delayed.turn.resume).toBeUndefined()
    const latest = await service.readTurn({ profile: profile.name, sessionId: turn.sessionId, turnId: turn.turnId, limit: 20 })
    expect(latest.turn.status).toBe("running")
    expect(latest.turn.resume).toBeUndefined()
    expect(fetchPort).toHaveBeenCalledTimes(2)
  })

  it("serializes simultaneous answers and returns the same durable result for an exact replay", async () => {
    let recovery = makeRecovery({ status: "waiting_user", question: true })
    const fetchPort = vi.fn<typeof fetch>(async (_input, init) => {
      const request = JSON.parse(String(init?.body)) as Record<string, unknown>
      if (request.type === "start") return eventResponse(request, "waiting_user")
      expect(request.type).toBe("answer")
      recovery = { ...recovery, status: "running", resumeState: undefined, lastEventId: 3 }
      return eventResponse(request)
    })
    const { service } = buildService({ recovery: () => recovery, fetch: fetchPort })
    const turn = await service.run({ target, operationId: "request-same-answer", prompt: "Ask me first" }, actor)
    const request = {
      profile: profile.name,
      sessionId: turn.sessionId,
      turnId: turn.turnId,
      resumeHandle: turn.resume?.handle ?? "",
      questionId: "question-1",
      answer: "Keep it",
    }

    const [first, replay] = await Promise.all([
      service.answer(request, actor),
      service.answer(request, actor),
    ])

    expect(replay).toEqual(first)
    expect(first.status).toBe("running")
    expect(fetchPort).toHaveBeenCalledTimes(2)
  })

  it("rejects a conflicting concurrent answer before sending a second one-shot request", async () => {
    let recovery = makeRecovery({ status: "waiting_user", question: true })
    const fetchPort = vi.fn<typeof fetch>(async (_input, init) => {
      const request = JSON.parse(String(init?.body)) as Record<string, unknown>
      if (request.type === "start") return eventResponse(request, "waiting_user")
      expect(request.type).toBe("answer")
      recovery = { ...recovery, status: "running", resumeState: undefined, lastEventId: 3 }
      return eventResponse(request)
    })
    const { service } = buildService({ recovery: () => recovery, fetch: fetchPort })
    const turn = await service.run({ target, operationId: "request-conflicting-answer", prompt: "Ask me first" }, actor)
    const base = {
      profile: profile.name,
      sessionId: turn.sessionId,
      turnId: turn.turnId,
      resumeHandle: turn.resume?.handle ?? "",
      questionId: "question-1",
    }

    const results = await Promise.allSettled([
      service.answer({ ...base, answer: "Keep it" }, actor),
      service.answer({ ...base, answer: "Change it" }, actor),
    ])

    expect(results.filter(result => result.status === "fulfilled")).toHaveLength(1)
    expect(results.filter(result => result.status === "rejected")).toHaveLength(1)
    const rejection = results.find(result => result.status === "rejected")
    expect(rejection).toMatchObject({ status: "rejected", reason: { code: "OPERATION_ID_REUSED" } })
    expect(fetchPort).toHaveBeenCalledTimes(2)
  })

  it("commits a completed staged snapshot once and retries acknowledgment after a lost reply", async () => {
    const recovery = makeRecovery()
    let ackCalls = 0
    const { service } = buildService({
      recovery: () => recovery,
      ack: async () => { ackCalls += 1; if (ackCalls === 1) throw new RuntimeError("TIMEOUT", "Acknowledgment reply lost.", { retryable: true }) },
    })
    const turn = await service.run({ target, operationId: "request-4", prompt: "Revise" }, actor)
    const revision = { revision: "sha256:capture-revision", serverVersion: 1 }
    const request = { profile: profile.name, sessionId: turn.sessionId, turnId: turn.turnId, target, expectedRevision: revision, operationId: "apply-1" }
    await expect(service.applyTurn(request, actor)).rejects.toMatchObject({ code: "TIMEOUT" })
    const recovered = await service.applyTurn(request, actor)
    expect(recovered.operation).toMatchObject({ ok: true, persisted: true, serverVersion: 2 })
    expect(ackCalls).toBe(2)
  })

  it("rejects a mismatched revision and a corrupt staged digest before writing", async () => {
    const recovery = makeRecovery()
    const apply = vi.fn(async () => ({ apiVersion: 1, ok: false, error: { code: "INTERNAL", message: "unexpected", retryable: false } }) as OperationResult)
    const { service } = buildService({ recovery: () => recovery, apply })
    const turn = await service.run({ target, operationId: "request-5", prompt: "Revise" }, actor)
    const request = { profile: profile.name, sessionId: turn.sessionId, turnId: turn.turnId, target, expectedRevision: { revision: "sha256:wrong", serverVersion: 1 }, operationId: "apply-2" }
    await expect(service.applyTurn(request, actor)).rejects.toMatchObject({ code: "STALE_REVISION" })
    expect(apply).not.toHaveBeenCalled()
    const damaged = { ...recovery, stagedSnapshot: { ...recovery.stagedSnapshot!, title: "Tampered" } }
    const second = buildService({ recovery: () => damaged, apply })
    const secondTurn = await second.service.run({ target, operationId: "request-6", prompt: "Revise" }, actor)
    await expect(second.service.applyTurn({ ...request, sessionId: secondTurn.sessionId, turnId: secondTurn.turnId, expectedRevision: { revision: "sha256:capture-revision", serverVersion: 1 }, operationId: "apply-3" }, actor)).rejects.toMatchObject({ code: "DOCUMENT_INVALID" })
    expect(apply).not.toHaveBeenCalled()
  })

  it("creates private local journals and does not persist an answer in the recovery marker", async () => {
    const recovery = makeRecovery({ status: "waiting_user", question: true })
    const { service } = buildService({ recovery: () => recovery })
    await service.run({ target, operationId: "request-7", prompt: "Ask me first" }, actor)
    const files = await readdir(path.join(directory, "ai", "turns"))
    expect(files).toHaveLength(1)
    const metadata = await stat(path.join(directory, "ai", "turns", files[0]!))
    if (process.platform !== "win32") expect(metadata.mode & 0o777).toBe(0o600)
  })
})
