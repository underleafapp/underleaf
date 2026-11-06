import { isMainThread } from "node:worker_threads"
import { prepareStandaloneSharp, registerStandaloneAssets, takeStandaloneRole, type StandaloneAssets } from "@underleaf/runtime-node/standalone"
import { defaultCacheDirectory } from "@underleaf/runtime-node/cache-directory"

/**
 * Entry point of the single-file executable (`bun run build:cli-binary`).
 *
 * The executable is also every worker: a process or thread started with a
 * worker role imports only that worker module. Everything else runs the CLI.
 * Worker modules start themselves when imported.
 */
export async function runStandalone(assets: StandaloneAssets): Promise<void> {
  registerStandaloneAssets(assets)
  const role = takeStandaloneRole()
  if (role !== undefined && !isMainThread) {
    switch (role) {
      case "docx-worker": await import("@underleaf/runtime-node/import/docx-worker"); return
      case "pdf-worker": await import("@underleaf/runtime-node/import/pdf-worker"); return
      case "html-worker": await import("@underleaf/runtime-node/import/html-worker"); return
      case "image-worker":
        await prepareStandaloneSharp(defaultCacheDirectory())
        await import("@underleaf/runtime-node/import/image-worker")
        return
    }
  }
  if (role === "compiler-worker") { await import("@underleaf/runtime-node/render/compiler-worker"); return }
  if (role === "job-worker") { await import("@underleaf/runtime-node/jobs/job-worker"); return }
  if (role === "playwright-install" || role === "playwright-download") {
    const { runPlaywrightRole } = await import("@underleaf/runtime-node/render/playwright-roles")
    await runPlaywrightRole(role)
    return
  }
  if (role !== undefined) throw new Error(`The '${role}' worker must run in a worker thread.`)

  const { runCli } = await import("./runner")
  try {
    process.exitCode = await runCli()
  } catch (error) {
    const message = error instanceof Error ? error.message : "The command failed unexpectedly."
    process.stderr.write(`${message}\n`)
    process.exitCode = 5
  }
}
