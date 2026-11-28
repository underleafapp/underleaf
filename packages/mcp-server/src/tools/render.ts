import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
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

export function registerRenderTools(server: McpServer, runtime: UnderleafAgentRuntime, projectRoot: string): void {
  const context = { runtime, actor: actorForMcp(runtime) }
  const JOB_ID = z.string().trim().min(1).max(256)
  const ARTIFACT_ID = z.string().trim().min(1).max(256)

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
}
