/**
 * The `underleaf` command line, from the app. The command line, the MCP server and the engine are one
 * program (`underleaf-mcp` beside the app's executable; crates/underleaf-mcp/src/cli.rs), so the app
 * puts that same file on the PATH, as VS Code does with `code`: `~/.underleaf/bin/underleaf`, where the
 * install script puts it too. On macOS and Linux it is a link into the app, so updating the app updates
 * the command line; Windows copies it, again at each start after an update.
 */
import { execFile } from "node:child_process"
import { appendFileSync, copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, readlinkSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { app } from "electron"
import { enginePath } from "./engine"

const windows = process.platform === "win32"

export type CommandLineStatus = {
  /** Where `underleaf` is (or would go). */
  path: string
  /** Whether it is there and is this app's program. */
  installed: boolean
  /** Whether new terminals find it: its folder is on the PATH the shell sets up. */
  onPath: boolean
}

function folder(): string {
  return process.env.UNDERLEAF_INSTALL_DIR || path.join(os.homedir(), ".underleaf", "bin")
}

function target(): string {
  return path.join(folder(), windows ? "underleaf.exe" : "underleaf")
}

/** Next to a copied `underleaf.exe`: the app version it came from. */
function stamp(): string {
  return path.join(folder(), ".underleaf-version")
}

function isOurs(file: string): boolean {
  try {
    if (windows) return existsSync(file) && readFileSync(stamp(), "utf8").trim() === app.getVersion()
    return lstatSync(file).isSymbolicLink() && path.resolve(path.dirname(file), readlinkSync(file)) === enginePath()
  } catch {
    return false
  }
}

/** The shell files that set the PATH, as the install script writes them. */
function shellFiles(): string[] {
  const home = os.homedir()
  const shell = path.basename(process.env.SHELL ?? "")
  const files = [".zshrc", ".bashrc", ".bash_profile", ".profile"].map((name) => path.join(home, name)).filter((file) => existsSync(file) || (file.endsWith(".zshrc") && (shell === "zsh" || process.platform === "darwin")))
  return files.length > 0 ? files : [path.join(home, ".profile")]
}

function userPathWindows(): Promise<string> {
  return new Promise((resolve) => {
    execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", "[Environment]::GetEnvironmentVariable('Path','User')"], { windowsHide: true }, (error, stdout) => resolve(error ? "" : stdout.trim()))
  })
}

async function onPath(): Promise<boolean> {
  const dir = folder()
  if (windows) return (await userPathWindows()).split(";").some((entry) => entry.replace(/[\\/]+$/, "").toLowerCase() === dir.toLowerCase())
  // The app started from the Dock or a launcher has a short PATH of its own, so the shell's files are what count.
  if ((process.env.PATH ?? "").split(path.delimiter).includes(dir)) return true
  const fish = path.join(os.homedir(), ".config", "fish", "conf.d", "underleaf.fish")
  return existsSync(fish) || shellFiles().some((file) => existsSync(file) && readFileSync(file, "utf8").includes(dir))
}

export async function status(): Promise<CommandLineStatus> {
  return { path: target(), installed: isOurs(target()), onPath: await onPath() }
}

/** Puts this app's program at `~/.underleaf/bin/underleaf`, replacing what is there by rename so a running copy keeps working. */
function place(): void {
  const dir = folder()
  mkdirSync(dir, { recursive: true })
  const file = target()
  const next = path.join(dir, windows ? ".underleaf.new.exe" : ".underleaf.new")
  rmSync(next, { force: true })
  if (windows) {
    copyFileSync(enginePath(), next)
    // A running underleaf.exe cannot be overwritten, but it can be renamed out of the way.
    if (existsSync(file)) {
      const old = path.join(dir, "underleaf.old.exe")
      rmSync(old, { force: true })
      renameSync(file, old)
    }
    renameSync(next, file)
    writeFileSync(stamp(), app.getVersion())
  } else {
    symlinkSync(enginePath(), next)
    renameSync(next, file)
  }
}

async function addToPath(): Promise<void> {
  if (await onPath()) return
  const dir = folder()
  if (windows) {
    const current = await userPathWindows()
    const next = [current.replace(/;+$/, ""), dir].filter(Boolean).join(";").replace(/'/g, "''")
    await new Promise<void>((resolve, reject) => {
      execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", `[Environment]::SetEnvironmentVariable('Path','${next}','User')`], { windowsHide: true }, (error) => (error ? reject(error) : resolve()))
    })
    return
  }
  const line = `\n# Underleaf\nexport PATH="${dir}:$PATH"\n`
  for (const file of shellFiles()) if (!existsSync(file) || !readFileSync(file, "utf8").includes(dir)) appendFileSync(file, line)
  const fish = path.join(os.homedir(), ".config", "fish")
  if (existsSync(fish)) {
    mkdirSync(path.join(fish, "conf.d"), { recursive: true })
    writeFileSync(path.join(fish, "conf.d", "underleaf.fish"), `fish_add_path "${dir}"\n`)
  }
}

/** Whether the app runs from where it stays: not from a disk image or macOS's temporary copy of a downloaded app. */
function settled(): boolean {
  const exe = process.execPath
  return !exe.includes("/AppTranslocation/") && !exe.startsWith("/Volumes/")
}

/** Settings > General's Install: the program on the PATH. */
export async function install(): Promise<CommandLineStatus> {
  if (!existsSync(enginePath())) throw "This build of Underleaf has no command line beside it."
  if (!settled()) throw "Move Underleaf to your Applications folder first, then install the command line."
  place()
  await addToPath()
  return status()
}

/**
 * At start: a command line that is already installed (by the install script, or Install in Settings)
 * becomes this app's, so it is never older than the app. Nothing is added when there is none.
 */
export function keepCurrent(): void {
  if (!app.isPackaged || process.env.UNDERLEAF_NO_CLI_LINK === "1" || !settled()) return
  const file = target()
  try {
    if (!existsSync(file) && !(lstatSync(file, { throwIfNoEntry: false })?.isSymbolicLink() ?? false)) return
    if (!isOurs(file) && existsSync(enginePath())) place()
  } catch {
    // A command line in use on Windows, or a folder we cannot write: it is tried again at the next start.
  }
}
