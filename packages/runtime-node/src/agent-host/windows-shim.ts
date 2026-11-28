import { readFile, stat } from "node:fs/promises"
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
