import { resolve } from "node:path"
import { isStandaloneBinary } from "@underleaf/runtime-node/standalone"

/**
 * The command that starts this CLI again, as `[executable, ...entry]`, for
 * agents that launch `underleaf mcp serve`. Undefined when it can't be told.
 *
 * `UNDERLEAF_EXECUTABLE` names an installed executable; `UNDERLEAF_MCP_COMMAND`
 * with `UNDERLEAF_MCP_ENTRY` names a runtime and script (e.g. bun and a
 * checkout's `bin.ts`).
 */
export function underleafLauncher(env: NodeJS.ProcessEnv = process.env): string[] | undefined {
  const explicitExecutable = env.UNDERLEAF_EXECUTABLE?.trim()
  const launcherCommand = env.UNDERLEAF_MCP_COMMAND?.trim()
  const launcherEntry = env.UNDERLEAF_MCP_ENTRY?.trim()
  if (explicitExecutable) return [resolve(explicitExecutable)]
  if (launcherCommand && launcherEntry) return [resolve(launcherCommand), resolve(launcherEntry)]
  // The single-file executable is the whole CLI; argv[1] is its embedded entry.
  if (isStandaloneBinary()) return [resolve(process.execPath)]
  const entrypoint = process.argv[1]
  if (!process.execPath || !entrypoint) return undefined
  return [resolve(process.execPath), resolve(entrypoint)]
}
