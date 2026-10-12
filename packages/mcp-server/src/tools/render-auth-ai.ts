import { randomUUID } from "node:crypto"
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { AGENT_SCOPES, agentScopeSchema } from "@underleaf/contracts/auth/agent"
import { DOCUMENT_TARGET_SCHEMA } from "@underleaf/contracts/agent/targets"
import { AGENT_POLICY } from "@underleaf/contracts/config/policy"
import type { UnderleafAgentRuntime } from "@underleaf/application-core/runtime"
import type { RuntimeJsonValue } from "@underleaf/application-core/runtime-workflows"
import { AI_ANSWER_REQUEST_SCHEMA, AI_RESUME_REQUEST_SCHEMA } from "@underleaf/application-core/runtime-workflows"
import { z } from "zod"
import { resolveProjectPath } from "@underleaf/runtime-node/files/paths"
import { actorForMcp, registerMcpTool } from "./common"

const READ_ONLY = { readOnlyHint: true, openWorldHint: false } as const
const MUTATION = { readOnlyHint: false, openWorldHint: false } as const
const RUNTIME_JSON_VALUE_SCHEMA: z.ZodType<RuntimeJsonValue> = z.lazy(() => z.union([
  z.null(), z.boolean(), z.number().finite(), z.string(),
  z.array(RUNTIME_JSON_VALUE_SCHEMA), z.record(z.string(), RUNTIME_JSON_VALUE_SCHEMA),
]))
const RUNTIME_JSON_RECORD_SCHEMA = z.record(z.string(), RUNTIME_JSON_VALUE_SCHEMA)
const RENDER_FORMAT_SCHEMA = z.enum(["pdf", "png", "typst", "html", "markdown", "docx"])
const CLOUD_DOCUMENT_TARGET_SCHEMA = z.object({
  kind: z.literal("cloud"),
  profile: z.string().trim().min(1).max(64),
  documentId: z.string().trim().min(1).max(500),
}).strict()

export function registerRenderAuthAiTools(server: McpServer, runtime: UnderleafAgentRuntime, projectRoot: string): void {
  const context = { runtime, actor: actorForMcp(runtime) }

  registerMcpTool(server, context, "underleaf_render_start", "Render or export a bounded native document capture into an asynchronous job.", z.object({
    target: DOCUMENT_TARGET_SCHEMA,
    operationId: z.string().trim().min(1).max(128).optional(),
    format: RENDER_FORMAT_SCHEMA,
    options: RUNTIME_JSON_RECORD_SCHEMA.optional(),
    pages: z.array(z.number().int().positive()).max(100).optional(),
    ppi: z.number().int().min(72).max(600).optional(),
  }).strict().superRefine((request, validation) => {
    if (request.pages && new Set(request.pages).size !== request.pages.length) validation.addIssue({ code: "custom", path: ["pages"], message: "Page numbers must be unique." })
  }), ({ target, operationId, format, options, pages, ppi }, { runtime: service }, signal) => service.render.start({
    target,
    ...(operationId ? { operationId } : {}),
    format,
    ...(options ? { options } : {}),
    ...(pages ? { pages } : {}),
    ...(ppi === undefined ? {} : { ppi }),
  }, { signal }), MUTATION)

  registerMcpTool(server, context, "underleaf_job_status", "Read the status and available artifact handles for a render or AI job.", z.object({
    jobId: z.string().trim().min(1).max(256),
  }).strict(), ({ jobId }, { runtime: service }, signal) => service.jobs.status({ jobId }, signal), READ_ONLY)

  registerMcpTool(server, context, "underleaf_job_wait", "Wait for a job for a bounded interval and return its current status.", z.object({
    jobId: z.string().trim().min(1).max(256),
    timeoutMs: z.number().int().min(0).max(10 * 60_000).default(60_000),
  }).strict(), ({ jobId, timeoutMs }, { runtime: service }, signal) => service.jobs.wait({ jobId, timeoutMs }, signal), READ_ONLY)

  registerMcpTool(server, context, "underleaf_job_cancel", "Cancel a cancellable render or AI job.", z.object({
    jobId: z.string().trim().min(1).max(256),
  }).strict(), ({ jobId }, { runtime: service }, signal) => service.jobs.cancel({ jobId }, signal), { ...MUTATION, destructiveHint: true })

  registerMcpTool(server, context, "underleaf_artifact_read", "Read artifact metadata without returning its binary contents.", z.object({
    artifactId: z.string().trim().min(1).max(256),
  }).strict(), ({ artifactId }, { runtime: service }, signal) => service.jobs.artifact({ artifactId }, signal), READ_ONLY)

  registerMcpTool(server, context, "underleaf_artifact_export", "Write a job artifact to a path inside the configured local project directory.", z.object({
    artifactId: z.string().trim().min(1).max(256),
    destinationPath: z.string().trim().min(1).max(4096),
    overwrite: z.boolean().default(false),
  }).strict(), async ({ artifactId, destinationPath, overwrite }, { runtime: service }, signal) => {
    const output = await resolveProjectPath(projectRoot, destinationPath, true)
    return service.jobs.writeArtifact({ artifactId, destinationPath: output, overwrite }, signal)
  }, MUTATION)

  registerMcpTool(server, context, "underleaf_auth_profiles", "List configured API profiles and report connection status without exposing credentials.", z.object({}).strict(), ({}, { runtime: service }) => service.auth.listProfiles(), READ_ONLY)

  registerMcpTool(server, context, "underleaf_auth_begin", "Start device authorization for an Underleaf profile and return the user-facing verification challenge.", z.object({
    profile: z.object({ name: z.string().trim().min(1).max(64), apiUrl: z.string().url().max(2048) }).strict(),
    scopes: z.array(agentScopeSchema).min(1).max(AGENT_SCOPES.length).default(["documents:read"]),
    clientName: z.string().trim().min(1).max(100).default("Underleaf MCP"),
  }).strict(), ({ profile, scopes, clientName }, { runtime: service }, signal) => service.auth.beginLogin({ profile, scopes, clientName }, signal), MUTATION)

  registerMcpTool(server, context, "underleaf_auth_complete", "Complete a pending device authorization by polling its opaque login handle.", z.object({
    loginId: z.string().trim().min(1).max(256),
  }).strict(), ({ loginId }, { runtime: service }, signal) => service.auth.completeLogin({ loginId }, signal), MUTATION)

  registerMcpTool(server, context, "underleaf_auth_cancel", "Cancel a pending device authorization challenge.", z.object({
    loginId: z.string().trim().min(1).max(256),
  }).strict(), ({ loginId }, { runtime: service }) => {
    service.auth.cancelLogin({ loginId })
    return { loginId, cancelled: true }
  }, MUTATION)

  registerMcpTool(server, context, "underleaf_auth_status", "Read the connected account status for one configured profile.", z.object({
    profile: z.string().trim().min(1).max(64),
  }).strict(), ({ profile }, { runtime: service }) => service.auth.status({ profile }), READ_ONLY)

  registerMcpTool(server, context, "underleaf_auth_logout", "Disconnect and remove saved credentials for one profile.", z.object({
    profile: z.string().trim().min(1).max(64),
  }).strict(), async ({ profile }, { runtime: service }, signal) => {
    await service.auth.logout({ profile }, signal)
    return { profile, disconnected: true }
  }, { ...MUTATION, destructiveHint: true })

  registerMcpTool(server, context, "underleaf_profile_set_default", "Choose the configured profile used by operations that request a default connection.", z.object({
    profile: z.string().trim().min(1).max(64),
  }).strict(), async ({ profile }, { runtime: service }) => {
    await service.auth.setDefaultProfile({ profile })
    return { profile, isDefault: true }
  }, MUTATION)

  registerMcpTool(server, context, "underleaf_ai_run", "Run Underleaf AI against an explicitly selected native document using account policy and operation receipts.", z.object({
    target: CLOUD_DOCUMENT_TARGET_SCHEMA,
    prompt: z.string().trim().min(1).max(AGENT_POLICY.maxMessageCharacters),
    operationId: z.string().trim().min(1).max(128).optional(),
    sessionId: z.string().trim().min(1).max(256).optional(),
    options: RUNTIME_JSON_RECORD_SCHEMA.optional(),
  }).strict(), ({ target, prompt, operationId, sessionId, options }, { runtime: service, actor }, signal) => service.ai.run({
    target,
    prompt,
    operationId: operationId ?? randomUUID(),
    ...(sessionId ? { sessionId } : {}),
    ...(options ? { options } : {}),
  }, actor, signal), MUTATION)

  registerMcpTool(server, context, "underleaf_ai_sessions", "List AI sessions for one authenticated profile.", z.object({
    profile: z.string().trim().min(1).max(64),
    cursor: z.string().max(1024).optional(),
    limit: z.number().int().min(1).max(100).default(20),
  }).strict(), ({ profile, cursor, limit }, { runtime: service }, signal) => service.ai.listSessions({ profile, ...(cursor ? { cursor } : {}), limit }, signal), READ_ONLY)

  registerMcpTool(server, context, "underleaf_ai_session_read", "Read a bounded page of messages from one AI session.", z.object({
    profile: z.string().trim().min(1).max(64),
    sessionId: z.string().trim().min(1).max(256),
    cursor: z.string().max(1024).optional(),
    limit: z.number().int().min(1).max(100).default(50),
  }).strict(), ({ profile, sessionId, cursor, limit }, { runtime: service }, signal) => service.ai.readSession({ profile, sessionId, ...(cursor ? { cursor } : {}), limit }, signal), READ_ONLY)

  registerMcpTool(server, context, "underleaf_ai_session_export", "Export a bounded, portable JSON page of sanitized AI session messages.", z.object({
    profile: z.string().trim().min(1).max(64),
    sessionId: z.string().trim().min(1).max(256),
    cursor: z.string().max(1024).optional(),
    limit: z.number().int().min(1).max(100).default(50),
    maxBytes: z.number().int().min(1_024).max(1_000_000).default(250_000),
  }).strict(), ({ profile, sessionId, cursor, limit, maxBytes }, { runtime: service }, signal) => service.ai.exportSession({
    profile, sessionId, ...(cursor ? { cursor } : {}), limit, maxBytes,
  }, signal), READ_ONLY)

  registerMcpTool(server, context, "underleaf_ai_get_turn", "Read one bounded page of turn messages plus sanitized status, resume handle, and staged snapshot metadata.", z.object({
    profile: z.string().trim().min(1).max(64),
    sessionId: z.string().trim().min(1).max(256),
    turnId: z.string().trim().min(1).max(256),
    cursor: z.string().max(1024).optional(),
    limit: z.number().int().min(1).max(100).default(50),
  }).strict(), ({ profile, sessionId, turnId, cursor, limit }, { runtime: service }, signal) => service.ai.readTurn({
    profile, sessionId, turnId, ...(cursor ? { cursor } : {}), limit,
  }, signal), READ_ONLY)

  registerMcpTool(server, context, "underleaf_ai_answer", "Answer the pending Underleaf AI question identified by its opaque resume handle.", AI_ANSWER_REQUEST_SCHEMA, (request, { runtime: service, actor }, signal) => service.ai.answer(request, actor, signal), MUTATION)

  registerMcpTool(server, context, "underleaf_ai_resume", "Resume an AI turn after compilation or continue an interrupted turn using its opaque handle.", AI_RESUME_REQUEST_SCHEMA, (request, { runtime: service, actor }, signal) => service.ai.resume(request, actor, signal), MUTATION)

  registerMcpTool(server, context, "underleaf_ai_apply_turn", "Apply a completed AI snapshot to its cloud document using the observed revision, then acknowledge it to the server.", z.object({
    target: CLOUD_DOCUMENT_TARGET_SCHEMA,
    sessionId: z.string().trim().min(1).max(256),
    turnId: z.string().trim().min(1).max(256),
    expectedRevision: z.object({ revision: z.string().trim().min(1).max(1000), serverVersion: z.number().int().positive() }).strict(),
    operationId: z.string().trim().min(1).max(128).optional(),
  }).strict(), ({ target, sessionId, turnId, expectedRevision, operationId }, { runtime: service, actor }, signal) => service.ai.applyTurn({
    profile: target.profile,
    sessionId,
    turnId,
    target,
    expectedRevision,
    operationId: operationId ?? randomUUID(),
  }, actor, signal), MUTATION)

  registerMcpTool(server, context, "underleaf_ai_steer", "Send a follow-up message to an existing AI session with an idempotent operation ID.", z.object({
    profile: z.string().trim().min(1).max(64),
    sessionId: z.string().trim().min(1).max(256),
    message: z.string().trim().min(1).max(AGENT_POLICY.maxMessageCharacters),
    operationId: z.string().trim().min(1).max(128).optional(),
  }).strict(), ({ profile, sessionId, message, operationId }, { runtime: service, actor }, signal) => service.ai.steer({
    profile, sessionId, message, operationId: operationId ?? randomUUID(),
  }, actor, signal), MUTATION)

  registerMcpTool(server, context, "underleaf_ai_cancel", "Cancel an active AI session.", z.object({
    profile: z.string().trim().min(1).max(64),
    sessionId: z.string().trim().min(1).max(256),
  }).strict(), ({ profile, sessionId }, { runtime: service }, signal) => service.ai.cancel({ profile, sessionId }, signal), { ...MUTATION, destructiveHint: true })
}
