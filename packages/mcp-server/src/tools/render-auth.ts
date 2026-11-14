import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { AGENT_SCOPES, agentScopeSchema } from "@underleaf/contracts/auth/agent"
import { DOCUMENT_TARGET_SCHEMA } from "@underleaf/contracts/agent/targets"
import type { UnderleafAgentRuntime } from "@underleaf/application-core/runtime"
import type { RuntimeJsonValue } from "@underleaf/application-core/runtime-workflows"
import { z } from "zod"
import { resolveProjectPath } from "@underleaf/runtime-node/files/paths"
import { action, registerActionTool, registerSimpleTool } from "./action-tool"
import { actorForMcp } from "./common"

const RUNTIME_JSON_VALUE_SCHEMA: z.ZodType<RuntimeJsonValue> = z.lazy(() => z.union([
  z.null(), z.boolean(), z.number().finite(), z.string(),
  z.array(RUNTIME_JSON_VALUE_SCHEMA), z.record(z.string(), RUNTIME_JSON_VALUE_SCHEMA),
]))
const RUNTIME_JSON_RECORD_SCHEMA = z.record(z.string(), RUNTIME_JSON_VALUE_SCHEMA)
const RENDER_FORMAT_SCHEMA = z.enum(["pdf", "png", "html", "markdown", "docx", "latex", "web", "slides", "email"])

export function registerRenderAuthTools(server: McpServer, runtime: UnderleafAgentRuntime, projectRoot: string): void {
  const context = { runtime, actor: actorForMcp(runtime) }
  const JOB_ID = z.string().trim().min(1).max(256)
  const ARTIFACT_ID = z.string().trim().min(1).max(256)
  const LOGIN_ID = z.string().trim().min(1).max(256)
  const PROFILE = z.string().trim().min(1).max(64)

  registerSimpleTool(server, context, "underleaf_render",
    "Render or export a document revision (pdf, png, html, markdown, docx; latex = .zip with main.tex, references.bib, figures/; web = responsive web page, slides = slide deck, email = email-ready HTML, all HTML files). With out (a path in the project) it waits and saves the file in one call; without, it returns a job for underleaf_read job_wait.", action({
      schema: z.object({
        target: DOCUMENT_TARGET_SCHEMA,
        operationId: z.string().trim().min(1).max(128).optional(),
        format: RENDER_FORMAT_SCHEMA,
        out: z.string().trim().min(1).max(4096).optional(),
        options: RUNTIME_JSON_RECORD_SCHEMA.optional(),
        pages: z.array(z.number().int().positive()).max(100).optional(),
        ppi: z.number().int().min(72).max(600).optional(),
      }).strict().superRefine((request, validation) => {
        if (request.pages && new Set(request.pages).size !== request.pages.length) validation.addIssue({ code: "custom", path: ["pages"], message: "Page numbers must be unique." })
      }),
      run: async ({ target, operationId, format, options, pages, ppi, out }, { runtime: service }, signal) => {
        const job = await service.render.start({
          target,
          ...(operationId ? { operationId } : {}),
          format,
          ...(options ? { options } : {}),
          ...(pages ? { pages } : {}),
          ...(ppi === undefined ? {} : { ppi }),
        }, { signal })
        if (out === undefined) return job
        // One call instead of render, job_wait and artifact export.
        const destination = await resolveProjectPath(projectRoot, out, true)
        const done = await service.jobs.wait({ jobId: job.jobId, timeoutMs: 5 * 60_000 }, signal)
        if (done.status !== "succeeded") return done
        const [artifact, ...rest] = done.artifacts
        if (!artifact) return done
        const saved = await service.jobs.writeArtifact({ artifactId: artifact.id, destinationPath: destination, overwrite: true }, signal)
        return { jobId: done.jobId, status: done.status, diagnostics: done.diagnostics, path: saved.path, byteLength: artifact.byteLength, ...(rest.length ? { otherArtifacts: rest.map((item) => item.id) } : {}) }
      },
    }))

  registerActionTool(server, context, "underleaf_job", "Cancel an asynchronous render job (status and wait: underleaf_read job_status, job_wait).", {
    status: action({
      schema: z.object({ jobId: JOB_ID }).strict(),
      readOnly: true,
      note: "status and artifact handles",
      run: ({ jobId }, { runtime: service }, signal) => service.jobs.status({ jobId }, signal),
    }),
    wait: action({
      schema: z.object({ jobId: JOB_ID, timeoutMs: z.number().int().min(1).max(10 * 60_000).default(60_000) }).strict(),
      readOnly: true,
      run: ({ jobId, timeoutMs }, { runtime: service }, signal) => service.jobs.wait({ jobId, timeoutMs }, signal),
    }),
    cancel: action({
      schema: z.object({ jobId: JOB_ID }).strict(),
      destructive: true,
      run: ({ jobId }, { runtime: service }, signal) => service.jobs.cancel({ jobId }, signal),
    }),
  })

  registerActionTool(server, context, "underleaf_artifact", "Save a render artifact produced by a job into the project (metadata: underleaf_read artifact_read).", {
    read: action({
      schema: z.object({ artifactId: ARTIFACT_ID }).strict(),
      readOnly: true,
      note: "metadata only, no bytes",
      run: ({ artifactId }, { runtime: service }, signal) => service.jobs.artifact({ artifactId }, signal),
    }),
    export: action({
      schema: z.object({
        artifactId: ARTIFACT_ID,
        destinationPath: z.string().trim().min(1).max(4096),
        overwrite: z.boolean().default(false),
      }).strict(),
      note: "writes inside the project root",
      run: async ({ artifactId, destinationPath, overwrite }, { runtime: service }, signal) => {
        const output = await resolveProjectPath(projectRoot, destinationPath, true)
        return service.jobs.writeArtifact({ artifactId, destinationPath: output, overwrite }, signal)
      },
    }),
  })

  registerActionTool(server, context, "underleaf_auth", "Manage Underleaf profile connections via device authorization; credentials are never returned.", {
    profiles: action({
      schema: z.object({}).strict(),
      readOnly: true,
      note: "configured profiles and connection status",
      run: (_input, { runtime: service }) => service.auth.listProfiles(),
    }),
    status: action({
      schema: z.object({ profile: PROFILE }).strict(),
      readOnly: true,
      run: ({ profile }, { runtime: service }) => service.auth.status({ profile }),
    }),
    begin: action({
      schema: z.object({
        profile: z.object({ name: z.string().trim().min(1).max(64), apiUrl: z.string().url().max(2048) }).strict(),
        scopes: z.array(agentScopeSchema).min(1).max(AGENT_SCOPES.length).default(["documents:read"]),
        clientName: z.string().trim().min(1).max(100).default("Underleaf MCP"),
      }).strict(),
      note: "profile={name,apiUrl}; scopes=" + AGENT_SCOPES.join("|") + "; returns a verification challenge for the user",
      run: ({ profile, scopes, clientName }, { runtime: service }, signal) => service.auth.beginLogin({ profile, scopes, clientName }, signal),
    }),
    complete: action({
      schema: z.object({ loginId: LOGIN_ID }).strict(),
      run: ({ loginId }, { runtime: service }, signal) => service.auth.completeLogin({ loginId }, signal),
    }),
    cancel: action({
      schema: z.object({ loginId: LOGIN_ID }).strict(),
      run: ({ loginId }, { runtime: service }) => {
        service.auth.cancelLogin({ loginId })
        return { loginId, cancelled: true }
      },
    }),
    logout: action({
      schema: z.object({ profile: PROFILE }).strict(),
      destructive: true,
      note: "removes saved credentials",
      run: async ({ profile }, { runtime: service }, signal) => {
        await service.auth.logout({ profile }, signal)
        return { profile, disconnected: true }
      },
    }),
    set_default_profile: action({
      schema: z.object({ profile: PROFILE }).strict(),
      run: async ({ profile }, { runtime: service }) => {
        await service.auth.setDefaultProfile({ profile })
        return { profile, isDefault: true }
      },
    }),
  })
}
