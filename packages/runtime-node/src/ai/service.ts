import { randomUUID } from "node:crypto"
import { z } from "zod"
import type { DocumentAsset, RenderService } from "@underleaf/application-core/render"
import type { AiApplyTurnResult, AiServicePort, AiTurnReadResult, AiTurnSummary } from "@underleaf/application-core/runtime-workflows"
import { AI_APPLY_TURN_RESULT_SCHEMA, AI_TURN_READ_RESULT_SCHEMA } from "@underleaf/application-core/runtime-workflows"
import type { MutationReceipt, OperationActor, RepositoryDocument } from "@underleaf/application-core/documents"
import type { DocumentTarget, RevisionExpectation } from "@underleaf/contracts/agent/targets"
import { AGENT_PROTOCOL_VERSION, type AgentRequest, agentRequestSchema, agentStartRequestSchema, agentTurnRecoveryPayloadSchema, computeAgentDocumentDigest } from "@underleaf/contracts/agent/protocol"
import { OPERATION_RESULT_SCHEMA, type OperationResult } from "@underleaf/contracts/agent/results"
import { CURRENT_DOCUMENT_SCHEMA_REVISION, CURRENT_DOCUMENT_VERSION, UNDERLEAF_DOCUMENT_SCHEMA, type UnderleafDocument } from "@underleaf/document-core/schema"
import { canonicalJson, digest, documentRevision } from "@underleaf/document-core/digest"
import { RuntimeError, checkAbort } from "../errors"
import type { AuthService } from "../auth/service"
import type { FetchPort } from "../cloud/http"
import { CloudDocuments } from "../cloud/documents"
import { postAgentRequest } from "./transport"
import { AiTurnStore, assertSameRequest, storeSummary, type NewAiTurn, type StoredAiTurn } from "./store"
import { baseDigest, parseRecovery, recoveryMessages, stagedState, turnSummary } from "./protocol"
import { AiSessionService } from "./sessions"

const ackSchema = z.object({ ok: z.literal(true), acknowledged: z.boolean() }).passthrough()
const optionsSchema = z.object({
  modelPreference: z.string().trim().min(1).max(100).optional(),
  reasoningEffort: z.enum(["none", "minimal", "low", "medium", "high", "xhigh", "max", "ultra"]).optional(),
}).strict()

export interface NodeAiServiceOptions {
  auth: AuthService
  cloud: CloudDocuments
  operations: {
    apply(envelope: unknown, actor: OperationActor, signal?: AbortSignal): Promise<OperationResult>
    receipt(request: { target: DocumentTarget; operationId: string }, signal?: AbortSignal): Promise<MutationReceipt | null>
  }
  capture?(target: DocumentTarget, signal?: AbortSignal): Promise<RepositoryDocument>
  captureAssets(document: UnderleafDocument, target: DocumentTarget, signal?: AbortSignal): Promise<readonly DocumentAsset[]>
  render(): Promise<RenderService>
  stateDirectory: string
  fetch?: FetchPort
  now?: () => number
}

function encoded(value: string): string { return encodeURIComponent(value) }
function operationUrl(sessionId: string, turnId: string): string { return `/api/sessions/${encoded(sessionId)}/turns/${encoded(turnId)}` }
function asOperationActor(actor: OperationActor, credential: { user: { id: string }; grant: { id: string } }): OperationActor {
  return { ...actor, principalId: credential.user.id, grantId: credential.grant.id }
}
function sameCloudTarget(a: DocumentTarget, b: DocumentTarget): boolean {
  return a.kind === "cloud" && b.kind === "cloud" && a.profile === b.profile && a.documentId === b.documentId
}
function currentRevision(snapshot: RepositoryDocument): RevisionExpectation {
  if (snapshot.target.kind !== "cloud" || snapshot.serverVersion === undefined) throw new RuntimeError("DOCUMENT_INVALID", "A cloud AI capture must include its server version.")
  return { revision: snapshot.revision, serverVersion: snapshot.serverVersion }
}
function makeDocument(target: Extract<DocumentTarget, { kind: "cloud" }>, snapshot: ReturnType<typeof stagedState>): UnderleafDocument {
  const timestamp = new Date(0).toISOString()
  return UNDERLEAF_DOCUMENT_SCHEMA.parse({
    version: CURRENT_DOCUMENT_VERSION,
    schemaRevision: CURRENT_DOCUMENT_SCHEMA_REVISION,
    id: target.documentId,
    ...snapshot,
    createdAt: timestamp,
    updatedAt: timestamp,
  })
}
function messageCursor(cursor: string | undefined): number {
  if (cursor === undefined) return 0
  if (!/^\d{1,10}$/.test(cursor)) throw new RuntimeError("INVALID_INPUT", "The AI message cursor is invalid. Restart the turn read.")
  return Number(cursor)
}

/** Node adapter over the existing server-owned agent v3 turn protocol. */
export class NodeAiService extends AiSessionService implements AiServicePort {
  private readonly store: AiTurnStore
  private readonly now: () => number
  private readonly fetchPort: FetchPort

  constructor(private readonly options: NodeAiServiceOptions) {
    super(options.auth)
    this.store = new AiTurnStore(options.stateDirectory)
    this.now = options.now ?? Date.now
    this.fetchPort = options.fetch ?? fetch
  }

  private async recovery(profile: string, sessionId: string, turnId: string, signal?: AbortSignal) {
    const response = await this.options.auth.request(profile, `${operationUrl(sessionId, turnId)}?includeSnapshot=true`, agentTurnRecoveryPayloadSchema, { signal })
    return parseRecovery(response)
  }

  private async cacheRecovery(record: StoredAiTurn, raw: unknown, signal?: AbortSignal): Promise<{ record: StoredAiTurn; summary: AiTurnSummary }> {
    const recovery = parseRecovery(raw)
    if (recovery.sessionId !== record.sessionId || recovery.turnId !== record.turnId || recovery.draftId !== record.target.documentId) {
      throw new RuntimeError("DOCUMENT_INVALID", "The recovered AI turn identity does not match its local journal.")
    }
    const rawToken = recovery.resumeState?.token
    const stored = await this.store.update(record.profile, record.sessionId, record.turnId, value => {
      if (value.recoveryEventId !== undefined && recovery.lastEventId <= value.recoveryEventId) return value
      const handle = rawToken
        ? value.resumeToken === rawToken && value.resumeHandle ? value.resumeHandle : randomUUID()
        : undefined
      const summary = turnSummary(value, recovery, this.now, handle)
      return {
        ...storeSummary(value, summary),
        recoveryEventId: recovery.lastEventId,
        ...(rawToken && handle ? { resumeToken: rawToken, resumeHandle: handle } : { resumeToken: undefined, resumeHandle: undefined }),
      }
    }, signal)
    if (!stored.summary) throw new RuntimeError("STORAGE_UNAVAILABLE", "The recovered AI turn summary was not saved.")
    return { record: stored, summary: stored.summary }
  }

  private async readOrHydrate(profile: string, sessionId: string, turnId: string, signal?: AbortSignal): Promise<{ record: StoredAiTurn; recovery: ReturnType<typeof parseRecovery>; summary: AiTurnSummary }> {
    const recovery = await this.recovery(profile, sessionId, turnId, signal)
    let record = await this.store.get(profile, sessionId, turnId)
    if (!record) {
      const target = { kind: "cloud" as const, profile, documentId: recovery.draftId }
      const timestamp = new Date(this.now()).toISOString()
      const input: NewAiTurn = {
        profile, target, operationId: turnId,
        requestHash: await digest({ profile, sessionId, turnId }),
        sessionId, turnId,
        expectedRevision: { serverVersion: recovery.snapshotMetadata.baseDraftVersion },
        baseDraftVersion: recovery.snapshotMetadata.baseDraftVersion,
        baseDigest: recovery.snapshotMetadata.baseDraftDigest,
        ...(recovery.stagedSnapshot ? {
          startRequest: undefined,
        } : {}),
        createdAt: timestamp, updatedAt: timestamp,
      }
      record = (await this.store.create(input, signal)).turn
    }
    const cached = await this.cacheRecovery(record, recovery, signal)
    return { record: cached.record, recovery, summary: cached.summary }
  }

  private async summaryAfter(record: StoredAiTurn, signal?: AbortSignal): Promise<AiTurnSummary> {
    const cached = await this.readOrHydrate(record.profile, record.sessionId, record.turnId, signal)
    return cached.summary
  }

  async run(request: Parameters<AiServicePort["run"]>[0], _actor: OperationActor, signal?: AbortSignal): Promise<AiTurnSummary> {
    checkAbort(signal)
    const target = request.target
    if (target.kind !== "cloud") throw new RuntimeError("CAPABILITY_UNAVAILABLE", "Underleaf AI can only run on cloud documents.")
    if (!request.operationId.trim() || request.operationId.length > 128 || !request.prompt.trim() || request.prompt.length > 100_000) {
      throw new RuntimeError("INVALID_INPUT", "AI prompts must contain between 1 and 100,000 characters and use a valid operation ID.")
    }
    await this.credential(target.profile, signal)
    const sessionId = request.sessionId ?? `native-${(await digest({ profile: target.profile, documentId: target.documentId })).slice(0, 40)}`
    const turnId = `native-${(await digest({ target, operationId: request.operationId })).slice(0, 40)}`
    const parsedOptions = optionsSchema.safeParse(request.options ?? {})
    if (!parsedOptions.success) throw new RuntimeError("INVALID_INPUT", "The AI model options are invalid.", { details: { issues: parsedOptions.error.issues } })
    const requestHash = await digest({ target, operationId: request.operationId, prompt: request.prompt, sessionId, options: parsedOptions.data })
    let record = await this.store.get(target.profile, sessionId, turnId)

    if (record) {
      assertSameRequest(record, requestHash)
      if (!sameCloudTarget(record.target, target)) throw new RuntimeError("OPERATION_ID_REUSED", "This AI operation ID belongs to another document.")
      if (record.appliedResult) return this.summaryAfter(record, signal)
      try { return await this.summaryAfter(record, signal) }
      catch (error) {
        if (!(error instanceof RuntimeError) || error.status !== 404) throw error
        if (!record.startRequest) throw new RuntimeError("TARGET_NOT_FOUND", "The server no longer has this AI turn, and its original start request is unavailable.")
        await postAgentRequest(this.options.auth, this.fetchPort, target.profile, record.startRequest, signal)
      }
    } else {
      const captured = this.options.capture
        ? await this.options.capture(target, signal)
        : await this.options.cloud.read(target, undefined, signal).then(result => {
            if (result.kind !== "found") throw new RuntimeError(result.kind === "version-not-visible" ? "VERSION_NOT_YET_VISIBLE" : "TARGET_NOT_FOUND", "The cloud document could not be captured for this AI turn.", { retryable: result.kind === "version-not-visible" })
            return result.snapshot
          })
      if (!sameCloudTarget(captured.target, target)) throw new RuntimeError("WRONG_TARGET", "The captured document target does not match this AI request.")
      const expectedRevision = currentRevision(captured)
      if (captured.document.id !== target.documentId) throw new RuntimeError("DOCUMENT_INVALID", "The captured cloud document identity is inconsistent.")
      const base = {
        protocolVersion: AGENT_PROTOCOL_VERSION,
        type: "start" as const,
        sessionId,
        turnId,
        draftId: target.documentId,
        ...parsedOptions.data,
        message: request.prompt,
        attachments: [],
        savedDraftVersion: expectedRevision.serverVersion!,
        baseDigest: baseDigest(captured.document),
        document: {
          id: captured.document.id,
          title: captured.document.title,
          content: captured.document.content,
          publishing: captured.document.publishing,
          variables: captured.document.variables,
        },
      }
      const body = agentStartRequestSchema.parse(base)
      const timestamp = new Date(this.now()).toISOString()
      const input: NewAiTurn = {
        profile: target.profile, target, operationId: request.operationId, requestHash,
        sessionId, turnId, expectedRevision, baseDraftVersion: expectedRevision.serverVersion!,
        baseDigest: base.baseDigest, startRequest: body, createdAt: timestamp, updatedAt: timestamp,
      }
      const created = await this.store.create(input, signal)
      record = created.turn
      assertSameRequest(record, requestHash)
      if (!created.created) {
        try { return await this.summaryAfter(record, signal) }
        catch (error) {
          if (!(error instanceof RuntimeError) || error.status !== 404) throw error
          if (!record.startRequest) throw new RuntimeError("TARGET_NOT_FOUND", "The server no longer has this AI turn, and its original start request is unavailable.")
        }
      }
      if (!created.created) await postAgentRequest(this.options.auth, this.fetchPort, target.profile, record.startRequest!, signal)
      else await postAgentRequest(this.options.auth, this.fetchPort, target.profile, body, signal)
    }
    const fresh = await this.store.get(target.profile, sessionId, turnId)
    if (!fresh) throw new RuntimeError("STORAGE_UNAVAILABLE", "The AI turn journal disappeared before recovery.")
    await this.credential(target.profile, signal)
    return this.summaryAfter(fresh, signal)
  }

  async readTurn(request: Parameters<AiServicePort["readTurn"]>[0], signal?: AbortSignal): Promise<AiTurnReadResult> {
    await this.credential(request.profile, signal)
    if (!Number.isSafeInteger(request.limit) || request.limit < 1 || request.limit > 100) throw new RuntimeError("INVALID_INPUT", "Choose a turn page size from 1 to 100.")
    const { summary, recovery } = await this.readOrHydrate(request.profile, request.sessionId, request.turnId, signal)
    const afterSequence = messageCursor(request.cursor)
    const messages = recoveryMessages(recovery).filter(message => message.sequence > afterSequence)
    const page = messages.slice(0, request.limit)
    const truncated = messages.length > page.length
    const result = AI_TURN_READ_RESULT_SCHEMA.safeParse({ turn: summary, messages: page, truncated, ...(truncated ? { nextCursor: String(page.at(-1)?.sequence ?? afterSequence) } : {}) })
    if (!result.success) throw new RuntimeError("INTERNAL", "The AI turn transcript did not match the runtime contract.", { details: { issues: result.error.issues } })
    return result.data
  }

  private resumeIsActive(
    record: StoredAiTurn,
    summary: AiTurnSummary,
    request: { handle: string; type: "answer" | "compile_result" | "continue"; expectedStatus: AiTurnSummary["status"]; questionId?: string },
  ): boolean {
    return record.resumeHandle === request.handle
      && Boolean(record.resumeToken)
      && summary.status === request.expectedStatus
      && summary.resume?.kind === request.type
      && (request.questionId === undefined || (summary.resume?.kind === "answer" && summary.resume.questionId === request.questionId))
  }

  private async saveResumeReceipt(
    profile: string,
    sessionId: string,
    turnId: string,
    request: { handle: string; type: "answer" | "compile_result" | "continue"; requestHash: string },
    summary: AiTurnSummary,
    signal?: AbortSignal,
  ): Promise<AiTurnSummary> {
    const stored = await this.store.update(profile, sessionId, turnId, current => {
      const existing = current.resumeReceipts?.find(receipt => receipt.resumeHandle === request.handle)
      if (existing) {
        if (existing.requestHash !== request.requestHash || existing.type !== request.type) {
          throw new RuntimeError("OPERATION_ID_REUSED", "This AI resume handle was already used with different arguments.")
        }
        return {
          ...current,
          ...(current.pendingResume?.resumeHandle === request.handle ? { pendingResume: undefined } : {}),
        }
      }
      if (current.pendingResume && (current.pendingResume.requestHash !== request.requestHash
        || current.pendingResume.resumeHandle !== request.handle || current.pendingResume.type !== request.type)) {
        throw new RuntimeError("OPERATION_ID_REUSED", "A different AI resume request is already being recovered for this turn.")
      }
      const receipts = [...(current.resumeReceipts ?? []), {
        requestHash: request.requestHash,
        resumeHandle: request.handle,
        type: request.type,
        summary,
      }].slice(-100)
      return {
        ...current,
        pendingResume: undefined,
        resumeReceipts: receipts,
      }
    }, signal)
    const receipt = stored.resumeReceipts?.find(value => value.resumeHandle === request.handle)
    if (!receipt) throw new RuntimeError("STORAGE_UNAVAILABLE", "The AI resume result was not saved for recovery.")
    return receipt.summary
  }

  private async clearPendingResume(
    profile: string,
    sessionId: string,
    turnId: string,
    request: { handle: string; type: "answer" | "compile_result" | "continue"; requestHash: string },
    signal?: AbortSignal,
  ): Promise<void> {
    await this.store.update(profile, sessionId, turnId, current => {
      const pending = current.pendingResume
      if (!pending || pending.requestHash !== request.requestHash || pending.resumeHandle !== request.handle || pending.type !== request.type) return current
      return { ...current, pendingResume: undefined }
    }, signal)
  }

  private async submitResume(
    identity: { profile: string; sessionId: string; turnId: string },
    request: { handle: string; type: "answer" | "compile_result" | "continue"; requestHash: string; expectedStatus: AiTurnSummary["status"]; questionId?: string },
    buildBody: (record: StoredAiTurn, summary: AiTurnSummary, recovery: ReturnType<typeof parseRecovery>) => Promise<AgentRequest>,
    signal?: AbortSignal,
  ): Promise<AiTurnSummary> {
    return this.store.withSubmissionLock(identity.profile, identity.sessionId, identity.turnId, async () => {
      const recovered = await this.readOrHydrate(identity.profile, identity.sessionId, identity.turnId, signal)
      const { record, summary } = recovered
      const prior = record.resumeReceipts?.find(receipt => receipt.resumeHandle === request.handle)
      if (prior) {
        if (prior.requestHash !== request.requestHash || prior.type !== request.type) {
          throw new RuntimeError("OPERATION_ID_REUSED", "This AI resume handle was already used with different arguments.")
        }
        return prior.summary
      }

      const pending = record.pendingResume
      if (pending && (pending.requestHash !== request.requestHash || pending.resumeHandle !== request.handle || pending.type !== request.type)) {
        throw new RuntimeError("OPERATION_ID_REUSED", "A different AI resume request is already being recovered for this turn.")
      }
      if (!this.resumeIsActive(record, summary, request)) {
        if (pending) return this.saveResumeReceipt(identity.profile, identity.sessionId, identity.turnId, request, summary, signal)
        throw new RuntimeError("INVALID_INPUT", "This AI resume handle is no longer active.")
      }

      let claimed = record
      if (!pending) {
        claimed = await this.store.update(identity.profile, identity.sessionId, identity.turnId, current => {
          if (current.pendingResume) {
            const active = current.pendingResume.requestHash === request.requestHash
              && current.pendingResume.resumeHandle === request.handle
              && current.pendingResume.type === request.type
            if (!active) throw new RuntimeError("OPERATION_ID_REUSED", "A different AI resume request is already being recovered for this turn.")
            return current
          }
          if (current.resumeHandle !== request.handle || !current.resumeToken) {
            throw new RuntimeError("INVALID_INPUT", "This AI resume handle is no longer active.")
          }
          return {
            ...current,
            pendingResume: { requestHash: request.requestHash, resumeHandle: request.handle, type: request.type },
          }
        }, signal)
      }
      let body: AgentRequest
      try {
        body = await buildBody(claimed, summary, recovered.recovery)
      } catch (cause) {
        // Preserve an existing claim for recovery after an uncertain POST.
        if (!pending) {
          try {
            await this.clearPendingResume(identity.profile, identity.sessionId, identity.turnId, request)
          } catch (cleanupCause) {
            throw new RuntimeError("STORAGE_UNAVAILABLE", "The rejected AI resume request could not be released for retry.", { cause: cleanupCause })
          }
        }
        throw cause
      }
      try {
        await postAgentRequest(this.options.auth, this.fetchPort, identity.profile, body, signal)
      } catch (error) {
        // The server can consume a one-shot token even when the response is lost.
        try {
          const latest = await this.readOrHydrate(identity.profile, identity.sessionId, identity.turnId, signal)
          if (!this.resumeIsActive(latest.record, latest.summary, request)) {
            return await this.saveResumeReceipt(identity.profile, identity.sessionId, identity.turnId, request, latest.summary, signal)
          }
          await this.clearPendingResume(identity.profile, identity.sessionId, identity.turnId, request, signal)
        } catch {
          // Leave the pending marker in place so the next request can recover from server state.
        }
        throw error
      }

      const latest = await this.readOrHydrate(identity.profile, identity.sessionId, identity.turnId, signal)
      return this.saveResumeReceipt(identity.profile, identity.sessionId, identity.turnId, request, latest.summary, signal)
    }, signal)
  }

  async answer(request: Parameters<AiServicePort["answer"]>[0], _actor: OperationActor, signal?: AbortSignal): Promise<AiTurnSummary> {
    await this.credential(request.profile, signal)
    if (!request.answer.trim() || request.answer.length > 100_000 || !request.questionId.trim()) throw new RuntimeError("INVALID_INPUT", "Provide a valid answer to the active AI question.")
    const requestHash = await digest({ type: "answer", sessionId: request.sessionId, turnId: request.turnId, handle: request.resumeHandle, questionId: request.questionId, answer: request.answer })
    return this.submitResume({ profile: request.profile, sessionId: request.sessionId, turnId: request.turnId }, {
      handle: request.resumeHandle, type: "answer", requestHash, expectedStatus: "waiting_user", questionId: request.questionId,
    }, async (record) => agentRequestSchema.parse({
      protocolVersion: AGENT_PROTOCOL_VERSION,
      type: "answer",
      sessionId: record.sessionId,
      turnId: record.turnId,
      draftId: record.target.documentId,
      resumeToken: record.resumeToken,
      questionId: request.questionId,
      answer: request.answer,
    }) as AgentRequest, signal)
  }

  async resume(request: Parameters<AiServicePort["resume"]>[0], _actor: OperationActor, signal?: AbortSignal): Promise<AiTurnSummary> {
    await this.credential(request.profile, signal)
    const requestHash = await digest({ type: request.type, sessionId: request.sessionId, turnId: request.turnId, handle: request.resumeHandle, ...(request.type === "compile_result" ? { ok: request.ok, diagnostics: request.diagnostics ?? [] } : {}) })
    return this.submitResume({ profile: request.profile, sessionId: request.sessionId, turnId: request.turnId }, {
      handle: request.resumeHandle,
      type: request.type,
      requestHash,
      expectedStatus: request.type === "continue" ? "waiting_continue" : "waiting_compile",
    }, async (record, summary, recovery) => {
      const token = record.resumeToken
      if (!token) throw new RuntimeError("INVALID_INPUT", "This AI resume handle is no longer active.")
      if (request.type === "continue") {
        return agentRequestSchema.parse({ protocolVersion: AGENT_PROTOCOL_VERSION, type: "continue", sessionId: record.sessionId, turnId: record.turnId, draftId: record.target.documentId, resumeToken: token }) as AgentRequest
      }
      const compiled = await this.compileStaged(record.target, summary, recovery, signal)
      if (compiled.ok !== request.ok) throw new RuntimeError("INVALID_INPUT", "The compile result does not match the local renderer outcome.")
      if (request.diagnostics && canonicalJson(request.diagnostics) !== canonicalJson(compiled.diagnostics)) {
        throw new RuntimeError("INVALID_INPUT", "The compile diagnostics do not match the local renderer output.")
      }
      return agentRequestSchema.parse({ protocolVersion: AGENT_PROTOCOL_VERSION, type: "compile_result", sessionId: record.sessionId, turnId: record.turnId, draftId: record.target.documentId, resumeToken: token, ok: compiled.ok, diagnostics: compiled.diagnostics }) as AgentRequest
    }, signal)
  }

  private async compileStaged(target: Extract<DocumentTarget, { kind: "cloud" }>, summary: AiTurnSummary, recovery: ReturnType<typeof parseRecovery>, signal?: AbortSignal): Promise<{ ok: boolean; diagnostics: string[] }> {
    if (summary.status !== "waiting_compile") throw new RuntimeError("INVALID_INPUT", "Only a turn waiting for compilation can submit a compile result.")
    const state = stagedState(recovery, target.documentId)
    this.assertStagedDigest(recovery)
    const document = makeDocument(target, state)
    const revision = await documentRevision(document)
    const assets = await this.options.captureAssets(document, target, signal)
    const compiled = await (await this.options.render()).render({ target, capture: { document, revision, assets }, format: "pdf" }, { signal })
    const errors = compiled.diagnostics.filter(diagnostic => diagnostic.severity === "error")
    const diagnostics = compiled.diagnostics.slice(0, 100).map(diagnostic => `${diagnostic.code}: ${diagnostic.message}`.slice(0, 10_000))
    return { ok: errors.length === 0, diagnostics }
  }

  private assertStagedDigest(recovery: ReturnType<typeof parseRecovery>): void {
    const staged = recovery.stagedSnapshot
    if (!staged) throw new RuntimeError("BUSY", "This AI turn has no staged document snapshot yet.", { retryable: true })
    const actual = computeAgentDocumentDigest({ title: staged.title, content: staged.content, publishing: staged.publishing, variables: staged.variables })
    if (staged.digest !== actual || recovery.snapshotMetadata.checkpointDigest && recovery.snapshotMetadata.checkpointDigest !== actual) {
      throw new RuntimeError("DOCUMENT_INVALID", "The staged AI snapshot failed its integrity check.")
    }
  }

  async applyTurn(request: Parameters<AiServicePort["applyTurn"]>[0], actor: OperationActor, signal?: AbortSignal): Promise<AiApplyTurnResult> {
    const credential = await this.credential(request.profile, signal)
    if (request.target.kind !== "cloud" || request.target.profile !== request.profile) throw new RuntimeError("WRONG_TARGET", "Apply an AI turn to its original cloud document.")
    const { record, recovery, summary } = await this.readOrHydrate(request.profile, request.sessionId, request.turnId, signal)
    if (!sameCloudTarget(record.target, request.target)) throw new RuntimeError("WRONG_TARGET", "The AI turn belongs to a different cloud document.")
    if (record.expectedRevision && canonicalJson(record.expectedRevision) !== canonicalJson(request.expectedRevision)) throw new RuntimeError("STALE_REVISION", "The apply revision differs from the revision captured for this AI turn.")
    if (request.expectedRevision.serverVersion !== record.baseDraftVersion) throw new RuntimeError("STALE_REVISION", "The cloud document version differs from the version captured for this AI turn.")

    let result = record.appliedOperationId === request.operationId ? record.appliedResult : undefined
    if (record.appliedOperationId && record.appliedOperationId !== request.operationId) throw new RuntimeError("OPERATION_ID_REUSED", "This AI turn was already applied with another operation ID.")
    if (!result) {
      const receipt = await this.options.operations.receipt({ target: request.target, operationId: request.operationId }, signal)
      result = receipt?.result
    }
    if (!result) {
      if (summary.status !== "completed") throw new RuntimeError("BUSY", "Only a completed AI turn can be applied.", { retryable: true })
      if (recovery.acknowledged) throw new RuntimeError("CONFLICT", "This AI turn was acknowledged before its local operation receipt was recovered.")
      if (recovery.stagedSnapshot?.cloudVersion !== request.expectedRevision.serverVersion) throw new RuntimeError("STALE_REVISION", "The staged AI snapshot does not match the requested cloud version.")
      this.assertStagedDigest(recovery)
      const state = stagedState(recovery, request.target.documentId)
      if (record.baseDigest && recovery.stagedSnapshot) {
        const initial = {
          title: recovery.stagedSnapshot.initialTitle ?? recovery.stagedSnapshot.title,
          content: recovery.stagedSnapshot.initialContent ?? recovery.stagedSnapshot.content,
          publishing: recovery.stagedSnapshot.initialPublishing ?? recovery.stagedSnapshot.publishing,
          variables: recovery.stagedSnapshot.initialVariables ?? recovery.stagedSnapshot.variables,
        }
        if (computeAgentDocumentDigest(initial) !== record.baseDigest) throw new RuntimeError("STALE_REVISION", "The staged AI snapshot no longer matches its original document capture.")
      }
      const envelope = {
        apiVersion: 1,
        operationId: request.operationId,
        target: request.target,
        expectedRevision: request.expectedRevision,
        operations: [{ name: "replaceDocumentState", args: { state } }],
      }
      result = OPERATION_RESULT_SCHEMA.parse(await this.options.operations.apply(envelope, asOperationActor(actor, credential), signal))
    }

    if (result.ok) {
      await this.store.update(record.profile, record.sessionId, record.turnId, current => ({
        ...current,
        appliedOperationId: request.operationId,
        appliedResult: result,
      }), signal)
      await this.options.auth.request(request.profile, `${operationUrl(request.sessionId, request.turnId)}`, ackSchema, { method: "POST", signal })
    }
    const latest = await this.summaryAfter(record, signal)
    const response = AI_APPLY_TURN_RESULT_SCHEMA.safeParse({ turn: latest, operation: result })
    if (!response.success) throw new RuntimeError("INTERNAL", "The applied AI turn did not match the runtime contract.", { details: { issues: response.error.issues } })
    return response.data
  }

}

export function createNodeAiService(options: NodeAiServiceOptions): AiServicePort {
  return new NodeAiService(options)
}
