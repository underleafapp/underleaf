import { z } from "zod"
import type { RenderFormat } from "@underleaf/application-core/render"
import type { CliCommandHandler } from "../context"
import { CliInputError, flagBoolean, flagValue, numericFlag, requiredFlag } from "../arguments"
import { parseDocumentTarget, readJsonInput, resolveCliOutputPath } from "../helpers"

const RENDER_FORMAT_SCHEMA = z.enum(["pdf", "png", "typst", "html", "markdown", "docx"])

export const renderCommands: Readonly<Record<string, CliCommandHandler>> = {
  export: async ({ runtime, args, signal, io }) => startRender(runtime, args, signal, io.writeStderr.bind(io), "pdf"),
  render: async ({ runtime, args, signal, io }) => startRender(runtime, args, signal, io.writeStderr.bind(io), "pdf"),
  preview: async ({ runtime, args, signal, io }) => startRender(runtime, args, signal, io.writeStderr.bind(io), "png"),
  "jobs status": async ({ runtime, args, signal }) => runtime.jobs.status({ jobId: requiredFlag(args, "job-id") }, signal),
  "jobs cancel": async ({ runtime, args, signal }) => runtime.jobs.cancel({ jobId: requiredFlag(args, "job-id") }, signal),
  "jobs artifact": async ({ runtime, args, signal }) => {
    const artifactId = requiredFlag(args, "artifact-id")
    const destinationPath = flagValue(args, "out")
    return destinationPath
      ? runtime.jobs.writeArtifact({ artifactId, destinationPath, overwrite: flagBoolean(args, "overwrite") }, signal)
      : runtime.jobs.artifact({ artifactId }, signal)
  },
}

async function startRender(
  runtime: Parameters<CliCommandHandler>[0]["runtime"],
  args: Parameters<CliCommandHandler>[0]["args"],
  signal: AbortSignal | undefined,
  writeProgress: (message: string) => void,
  defaultFormat: RenderFormat,
) {
  const target = parseDocumentTarget(args)
  const formatInput = flagValue(args, "format") ?? defaultFormat
  const format = RENDER_FORMAT_SCHEMA.safeParse(formatInput)
  if (!format.success) throw new CliInputError("Format must be pdf, png, typst, html, markdown, or docx.")
  const optionsFile = flagValue(args, "options")
  const options = optionsFile ? await readJsonInput(optionsFile) : undefined
  if (options !== undefined && (!options || typeof options !== "object" || Array.isArray(options))) throw new CliInputError("Render options must be a JSON object.")
  const pages = parsePages(flagValue(args, "pages"))
  const ppi = flagValue(args, "ppi") === undefined ? undefined : numericFlag(args, "ppi", 144, { min: 72, max: 600 })
  const renderOperationId = flagValue(args, "operation-id")
  const requestedOutputPath = flagValue(args, "out")
  const outputPath = requestedOutputPath ? await resolveCliOutputPath(args, requestedOutputPath) : undefined
  const timeoutMs = numericFlag(args, "timeout-ms", 30 * 60_000, { min: 1000, max: 24 * 60 * 60_000 })
  const waits = flagBoolean(args, "wait") || outputPath !== undefined
  const started = await runtime.render.start({
    target,
    ...(renderOperationId === undefined ? {} : { operationId: renderOperationId }),
    format: format.data,
    ...(options === undefined ? {} : { options: options as Readonly<Record<string, unknown>> }),
    ...(pages === undefined ? {} : { pages }),
    ...(ppi === undefined ? {} : { ppi }),
  }, {
    signal,
    attached: waits,
    onProgress: (progress) => writeProgress(`${progress.completed}/${progress.total}${progress.message ? ` ${progress.message}` : ""}\n`),
  })
  if (!waits) return started
  const completed = await runtime.jobs.wait({ jobId: started.jobId, timeoutMs }, signal)
  if (completed.status !== "succeeded" || !outputPath) return completed
  const artifact = completed.artifacts[0]
  if (!artifact) throw new CliInputError("The completed render job did not produce an artifact.")
  const written = await runtime.jobs.writeArtifact({ artifactId: artifact.id, destinationPath: outputPath, overwrite: flagBoolean(args, "overwrite") }, signal)
  return { job: completed, output: written }
}

function parsePages(value: string | undefined): readonly number[] | undefined {
  if (value === undefined) return undefined
  const pages = value.split(",").map((part) => Number(part.trim()))
  if (pages.length === 0 || pages.length > 100 || pages.some((page) => !Number.isSafeInteger(page) || page < 1) || new Set(pages).size !== pages.length) {
    throw new CliInputError("Pages must be a comma-separated list of up to 100 unique positive integers.")
  }
  return pages
}
