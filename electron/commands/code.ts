import { randomUUID } from "node:crypto"
import path from "node:path"
import { formatRunCommand, sanitizeFileName } from "../runner.ts"
import { slugifyFileName } from "../../src/lib/code-runners.ts"
import type { CommandContext } from "../command-context.ts"

export const DEFAULT_RUN_TIMEOUT_MS = 60_000

export interface RunCodeBlockOutcome {
  run_id: string
  file_path: string
  command: string
}

function runWorkspaceFor(
  ctx: CommandContext,
  draftId: unknown,
  blockId: string,
): { dir: string; name: string } {
  if (typeof draftId !== "string" || draftId.trim() === "") throw new Error('Missing or invalid "draftId" argument')
  const draftSlug = slugifyFileName(draftId.trim())
  const name = slugifyFileName(blockId)
  return { dir: path.join(ctx.runsDir, draftSlug, name), name }
}

export function runCodeBlock(
  ctx: CommandContext,
  args: Record<string, unknown> | undefined,
): RunCodeBlockOutcome {
  if (typeof args?.blockId !== "string" || args.blockId.trim() === "") throw new Error('Missing or invalid "blockId" argument')
  const blockId = sanitizeFileName(args.blockId)
  const code = args?.code
  const language = args?.language
  const argString = args?.args
  if (typeof code !== "string" || typeof language !== "string" || typeof argString !== "string") {
    throw new Error('Missing or invalid "code"/"language"/"args" arguments')
  }

  const workspace = runWorkspaceFor(ctx, args?.draftId, blockId)
  const { filePath, command } = formatRunCommand(language, code, argString, workspace.dir, workspace.name)
  const runId = randomUUID()
  const runs = ctx.codeRuns ?? ctx.runs
  runs.start({
    runId,
    cwd: workspace.dir,
    command,
    shell: ctx.system.shell,
    timeoutMs: DEFAULT_RUN_TIMEOUT_MS,
    onOutput: (chunk) => {
      ctx.send("run-output", { run_id: runId, data: Buffer.from(chunk, "utf8").toString("base64") })
    },
    onResult: async (result) => {
      // The result already contains self-contained artifact data URLs. Clean
      // the private execution directory before reporting completion so a
      // closed editor, navigation, or another run cannot leave source files
      // and generated artifacts behind. Waiting also prevents a new run for
      // this block from racing an old recursive removal.
      await cleanupCodeBlock(ctx, { draftId: args?.draftId, blockId })
      ctx.send("run-result", { run_id: runId, language, ...result })
    },
  })
  return { run_id: runId, file_path: filePath, command }
}

export function killCodeBlockRun(ctx: CommandContext): void {
  if (ctx.codeRuns) {
    ctx.codeRuns.kill()
  } else {
    ctx.runs.kill()
  }
}

export async function cleanupCodeBlock(
  ctx: CommandContext,
  args: Record<string, unknown> | undefined,
): Promise<void> {
  if (typeof args?.blockId !== "string" || args.blockId.trim() === "") throw new Error('Missing or invalid "blockId" argument')
  const blockId = sanitizeFileName(args.blockId)
  const blockDir = runWorkspaceFor(ctx, args?.draftId, blockId).dir
  try {
    await ctx.fs.rm(blockDir, { recursive: true, force: true })
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : String(err)
    throw new Error(`Failed to clean up code block: ${errorMessage}`)
  }
}
