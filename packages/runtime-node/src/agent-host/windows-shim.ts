import { execFile } from "node:child_process"
import { readFile, readdir, stat } from "node:fs/promises"
import path from "node:path"

/**
 * npm installs a global CLI on Windows as a `.cmd` shim that runs
 * `node "%dp0%\node_modules\<package>\<bin>.js" %*`. Starting a `.cmd` needs
 * `cmd.exe`, which re-parses the arguments (quotes, `%`, `^`, `&`), so the
 * agent host reads the shim and starts Node on the script itself instead.
 */

/** The script an npm `.cmd` shim runs, or undefined when the file is not one. */
export async function npmShimScript(shimPath: string): Promise<string | undefined> {
  let text: string
  try { text = await readFile(shimPath, "utf8") } catch { return undefined }
  // cmd-shim writes `"%dp0%\..."` today and `"%~dp0\..."` in older npm versions.
  const match = /"%~?dp0%?\\([^"%]+\.[cm]?js)"/i.exec(text)
  if (!match?.[1]) return undefined
  const script = path.join(path.dirname(shimPath), ...match[1].split(/[\\/]/))
  return (await isFile(script)) ? script : undefined
}

/**
 * The command line that runs `executable`: itself, or for an npm `.cmd` shim
 * the Node beside the shim (as the shim prefers) or on PATH, plus its script.
 */
export async function launchCommand(
  executable: string,
  findNode: () => Promise<string | undefined>,
): Promise<[string, ...string[]] | undefined> {
  if (!/\.cmd$/i.test(executable)) return [executable]
  const script = await npmShimScript(executable)
  if (!script) return undefined
  const besideShim = path.join(path.dirname(executable), "node.exe")
  const node = (await isFile(besideShim)) ? besideShim : await findNode()
  return node ? [node, script] : undefined
}

async function isFile(candidate: string): Promise<boolean> {
  try { return (await stat(candidate)).isFile() } catch { return false }
}

const REGISTRY_PATHS = [
  ["HKCU\\Environment", "Path"],
  ["HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment", "Path"],
] as const

/**
 * Folders to search on Windows beyond the PATH this process started with,
 * which never changes while it runs: installing Node or `npm install -g` a
 * CLI updates the PATH saved in the registry, which only new processes from
 * Explorer pick up. So the agent host also reads the saved PATH now, and
 * npm's default global folder (`%APPDATA%\npm`) in case PATH lacks it.
 * Version managers that set PATH only in the shell's profile are covered by
 * their own folders (`fnmFolders`).
 */
export async function windowsExtraPath(
  env: NodeJS.ProcessEnv,
  query: (key: string, name: string) => Promise<string | undefined> = queryRegistry,
): Promise<string[]> {
  const saved = await Promise.all(REGISTRY_PATHS.map(([key, name]) => query(key, name)))
  const folders = saved.flatMap((value) => (value ?? "").split(";")).map((folder) => expandWindowsVariables(folder.trim(), env))
  const appData = env.APPDATA ?? env.AppData
  if (appData) folders.push(path.win32.join(appData, "npm"))
  folders.push(...await fnmFolders(env))
  return [...new Set(folders.filter(Boolean))]
}

/**
 * fnm puts the active Node, and every `npm install -g`, in a folder made for
 * each shell (`fnm_multishells\<id>`) that only that shell's PATH holds, so an
 * app opened from the Start menu never sees it. The installs themselves live
 * under fnm's own folder: the default version first, then the others, newest
 * first. Global packages sit beside `node.exe` in each `installation`.
 */
export async function fnmFolders(env: NodeJS.ProcessEnv): Promise<string[]> {
  const variable = (name: string) => {
    const key = Object.keys(env).find((candidate) => candidate.toLowerCase() === name.toLowerCase())
    return key ? env[key] : undefined
  }
  const fnmDir = variable("FNM_DIR")
  const roots = [
    ...(fnmDir ? [fnmDir] : []),
    ...[variable("APPDATA"), variable("LOCALAPPDATA")].filter((folder): folder is string => Boolean(folder)).map((folder) => path.join(folder, "fnm")),
  ]
  const folders: string[] = []
  for (const root of new Set(roots)) {
    if (!(await isDirectory(root))) continue
    folders.push(path.join(root, "aliases", "default"))
    let versions: string[] = []
    try { versions = await readdir(path.join(root, "node-versions")) } catch { /* none installed */ }
    versions.sort(compareVersionsDescending)
    for (const version of versions) folders.push(path.join(root, "node-versions", version, "installation"))
  }
  return folders
}

function compareVersionsDescending(left: string, right: string): number {
  const parts = (name: string) => name.replace(/^v/, "").split(".").map((part) => Number.parseInt(part, 10) || 0)
  const [a, b] = [parts(left), parts(right)]
  for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
    const difference = (b[index] ?? 0) - (a[index] ?? 0)
    if (difference !== 0) return difference
  }
  return 0
}

async function isDirectory(candidate: string): Promise<boolean> {
  try { return (await stat(candidate)).isDirectory() } catch { return false }
}

/** `%NAME%` replaced by its value from `env` (names match case-insensitively, as Windows does). */
export function expandWindowsVariables(value: string, env: NodeJS.ProcessEnv): string {
  return value.replace(/%([^%]+)%/g, (whole, name: string) => {
    const key = Object.keys(env).find((candidate) => candidate.toLowerCase() === name.toLowerCase())
    return key ? env[key] ?? whole : whole
  })
}

/** The value in `reg query <key> /v <name>` output. */
export function parseRegQuery(output: string, name: string): string | undefined {
  for (const line of output.split(/\r?\n/)) {
    const match = /^\s+(\S+)\s+REG_(?:EXPAND_)?SZ\s+(.*)$/.exec(line)
    if (match?.[1]?.toLowerCase() === name.toLowerCase()) return match[2]?.trim()
  }
  return undefined
}

function queryRegistry(key: string, name: string): Promise<string | undefined> {
  return new Promise((resolve) => {
    execFile("reg.exe", ["query", key, "/v", name], { timeout: 3000, windowsHide: true, encoding: "utf8" }, (error, stdout) => {
      resolve(error ? undefined : parseRegQuery(stdout, name))
    })
  })
}
