import path from "node:path"
import { watch } from "node:fs"
import { z } from "zod"
import { spawn } from "node:child_process"
import { createPreviewWriter, previewPathFor } from "@underleaf/runtime-node/render/preview-writer"
import { startLivePreviewServer } from "@underleaf/runtime-node/render/preview-server"
import type { RenderFormat } from "@underleaf/application-core/render"
import type { CliCommandHandler } from "../context"
import { CliInputError, flagBoolean, flagValue, numericFlag, requiredFlag } from "../arguments"
import { parseDocumentTarget, readJsonInput, resolveCliOutputPath } from "../helpers"

const RENDER_FORMAT_SCHEMA = z.enum(["pdf", "png", "html", "markdown", "docx", "latex", "web", "slides", "email"])

export const renderCommands: Readonly<Record<string, CliCommandHandler>> = {
  export: async ({ runtime, args, signal, io }) => startRender(runtime, args, signal, io.writeStderr.bind(io), "pdf"),
  render: async ({ runtime, args, signal, io }) => flagBoolean(args, "watch")
    ? watchRender(runtime, args, signal, io.writeStderr.bind(io))
    : startRender(runtime, args, signal, io.writeStderr.bind(io), "pdf"),
  preview: async ({ runtime, args, signal, io }) => flagBoolean(args, "watch")
    ? livePreview(runtime, args, signal, io)
    : startRender(runtime, args, signal, io.writeStderr.bind(io), "png"),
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
  if (!format.success) throw new CliInputError("Format must be pdf, png, html, markdown, docx, latex, web, slides, or email.")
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

/**
 * Re-render a local document's PDF whenever the file changes, until
 * interrupted. Agents start this in the background; PDF viewers reload the
 * replaced file on their own.
 */
async function watchRender(
  runtime: Parameters<CliCommandHandler>[0]["runtime"],
  args: Parameters<CliCommandHandler>[0]["args"],
  signal: AbortSignal | undefined,
  writeProgress: (message: string) => void,
) {
  const target = parseDocumentTarget(args)
  if (target.kind !== "local") throw new CliInputError("'--watch' needs a local file target.")
  const requestedOutputPath = flagValue(args, "out")
  const outputPath = requestedOutputPath ? await resolveCliOutputPath(args, requestedOutputPath) : previewPathFor(target.path)
  const previews = createPreviewWriter(runtime, { debounceMs: 300, outputPath: () => outputPath })
  const report = (state: { error?: string }) => writeProgress(state.error ? `Render failed: ${state.error}\n` : `Rendered ${outputPath}\n`)
  report(await previews.renderNow(target.path))
  let finish!: () => void
  const stopped = new Promise<void>((resolve) => { finish = resolve })
  let timer: ReturnType<typeof setTimeout> | undefined
  const watcher = watch(path.dirname(target.path), (_event, name) => {
    if (name && name.toString() !== path.basename(target.path)) return
    clearTimeout(timer)
    timer = setTimeout(() => { void previews.renderNow(target.path).then(report) }, 300)
  })
  const stop = () => finish()
  process.once("SIGINT", stop)
  process.once("SIGTERM", stop)
  signal?.addEventListener("abort", stop, { once: true })
  try {
    await stopped
  } finally {
    clearTimeout(timer)
    watcher.close()
    previews.close()
    process.off("SIGINT", stop)
    process.off("SIGTERM", stop)
  }
  return { target, output: outputPath, watching: false }
}

/**
 * Serve a live preview on localhost: the rendered pages update in the browser
 * every time the file changes, for watching an agent build a document without
 * opening the editor. Also keeps `<name>.pdf` beside the file up to date.
 */
async function livePreview(
  runtime: Parameters<CliCommandHandler>[0]["runtime"],
  args: Parameters<CliCommandHandler>[0]["args"],
  signal: AbortSignal | undefined,
  io: Parameters<CliCommandHandler>[0]["io"],
) {
  const target = parseDocumentTarget(args)
  if (target.kind !== "local") throw new CliInputError("'preview --watch' needs a local file target.")
  const requestedPort = flagValue(args, "port")
  const port = requestedPort === undefined ? undefined : numericFlag(args, "port", 0, { min: 0, max: 65535 })
  const previews = createPreviewWriter(runtime, { debounceMs: 300 })
  let server
  try {
    server = await startLivePreviewServer({ previews, ...(port === undefined ? {} : { port, strictPort: true }) })
  } catch (error) {
    previews.close()
    throw new CliInputError(`Could not start the live preview on port ${port}: ${error instanceof Error ? error.message : String(error)}`)
  }
  const url = server.track(target.path)
  io.writeStderr(`Live preview of ${target.path} at ${url}\nIt updates every time the file changes. Press Ctrl+C to stop.\n`)
  if (io.isTTY && !flagBoolean(args, "no-launch")) void openInBrowser(url).catch(() => undefined)
  const report = (state: { error?: string }) => { if (state.error) io.writeStderr(`Render failed: ${state.error}\n`) }
  void previews.renderNow(target.path).then(report)
  let finish!: () => void
  const stopped = new Promise<void>((resolve) => { finish = resolve })
  let timer: ReturnType<typeof setTimeout> | undefined
  const watcher = watch(path.dirname(target.path), (_event, name) => {
    if (name && name.toString() !== path.basename(target.path)) return
    clearTimeout(timer)
    timer = setTimeout(() => { void previews.renderNow(target.path).then(report) }, 300)
  })
  const stop = () => finish()
  process.once("SIGINT", stop)
  process.once("SIGTERM", stop)
  signal?.addEventListener("abort", stop, { once: true })
  try {
    await stopped
  } finally {
    clearTimeout(timer)
    watcher.close()
    previews.close()
    await server.close()
    process.off("SIGINT", stop)
    process.off("SIGTERM", stop)
  }
  return { target, url, watching: false }
}

function openInBrowser(location: string): Promise<void> {
  const [command, commandArgs] = process.platform === "darwin"
    ? ["open", [location]]
    : process.platform === "win32"
      ? ["explorer.exe", [location]]
      : ["xdg-open", [location]]
  return new Promise((resolve, reject) => {
    const child = spawn(command as string, commandArgs as string[], { detached: true, stdio: "ignore", windowsHide: true })
    child.once("error", reject)
    child.once("spawn", () => {
      child.unref()
      resolve()
    })
  })
}

function parsePages(value: string | undefined): readonly number[] | undefined {
  if (value === undefined) return undefined
  const pages = value.split(",").map((part) => Number(part.trim()))
  if (pages.length === 0 || pages.length > 100 || pages.some((page) => !Number.isSafeInteger(page) || page < 1) || new Set(pages).size !== pages.length) {
    throw new CliInputError("Pages must be a comma-separated list of up to 100 unique positive integers.")
  }
  return pages
}
