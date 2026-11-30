import path from "node:path"
import os from "node:os"
import { fileURLToPath } from "node:url"
import { mkdir, mkdtemp, readFile, writeFile, lstat, realpath, rename, rm, rmdir, cp, readdir, unlink, stat } from "node:fs/promises"
import { randomUUID } from "node:crypto"
import { spawn } from "node:child_process"
import { digestFile, releaseFiles } from "./release-files.mjs"

const OWNER = "underleaf-cli-installation-v1"
const SAFE_RELEASE = /^underleaf-[a-zA-Z0-9][a-zA-Z0-9._-]{0,100}$/
const SCHEDULE_WINDOWS_UNINSTALL = Symbol("schedule-windows-uninstall")
const exists = async file => { try { await lstat(file); return true } catch (error) { if (error.code === "ENOENT") return false; throw error } }
const json = async file => JSON.parse(await readFile(file, "utf8"))

async function readState(prefix) {
  const value = await json(path.join(prefix, "installation.json"))
  if (value.owner !== OWNER || !SAFE_RELEASE.test(value.current) || (value.previous !== null && !SAFE_RELEASE.test(value.previous)) || (value.uninstalling !== undefined && value.uninstalling !== true)) throw new Error("This directory is not an Underleaf CLI installation.")
  return value
}

async function atomicWrite(file, content, mode = 0o600) {
  const temporary = `${file}.${randomUUID()}.tmp`
  try { await writeFile(temporary, content, { mode, flag: "wx" }); await rename(temporary, file) }
  finally { await rm(temporary, { force: true }) }
}

async function withInstallationLock(prefix, work) {
  const lock = path.join(prefix, ".install.lock")
  const owner = `owner-${process.pid}-${randomUUID()}`
  const deadline = Date.now() + 5_000
  for (;;) {
    try { await mkdir(lock); break }
    catch (error) {
      if (error.code !== "EEXIST") throw error
      const info = await lstat(lock)
      if (!info.isDirectory() || info.isSymbolicLink()) throw new Error("The installer lock is invalid. Preserve it before repairing this installation.")
      const owners = await readdir(lock)
      for (const entry of owners) {
        const pid = Number(/^owner-(\d+)-/.exec(entry)?.[1])
        if (!Number.isSafeInteger(pid) || pid < 1) continue
        try { process.kill(pid, 0) }
        catch (cause) { if (cause.code === "ESRCH") await unlink(path.join(lock, entry)).catch(error => { if (error.code !== "ENOENT") throw error }) }
      }
      // An empty lock may be between acquisition and owner publication; allow a grace period.
      if (owners.length > 0 || Date.now() - info.mtimeMs > 60_000) await rmdir(lock).catch(error => { if (!["ENOENT", "ENOTEMPTY"].includes(error.code)) throw error })
      if (Date.now() >= deadline) throw new Error("Another installer owns this directory. Complete that installation before retrying.")
      await new Promise(resolve => setTimeout(resolve, 25))
    }
  }
  try {
    await writeFile(path.join(lock, owner), "", { flag: "wx", mode: 0o600 })
    const owners = await readdir(lock)
    if (owners.length !== 1 || owners[0] !== owner) throw new Error("Installer lock ownership changed. Retry the installation.")
    return await work()
  } finally {
    await unlink(path.join(lock, owner)).catch(error => { if (error.code !== "ENOENT") throw error })
    await rmdir(lock).catch(error => { if (!["ENOENT", "ENOTEMPTY"].includes(error.code)) throw error })
  }
}

// Runs in a detached Node process started from a temporary copy of the
// bundled node.exe. The installed bootstrap executable cannot remove itself
// while Windows has it mapped, so the helper waits for the uninstalling
// process to exit, then removes only the files the installer owns. (A
// detached PowerShell helper never ran on GitHub's Windows runners: with no
// console it neither cleaned up nor reported.)
export const WINDOWS_UNINSTALL_HELPER = String.raw`
const { lstat, readdir, rmdir, unlink, writeFile } = require("node:fs/promises")
const path = require("node:path")
const { spawn } = require("node:child_process")
const [root, statusFile, parentPidText, helperDirectory] = process.argv.slice(2)
const parentPid = Number(parentPidText)
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const alive = pid => { try { process.kill(pid, 0); return true } catch (error) { return error.code === "EPERM" } }
const status = (value, error) => writeFile(statusFile, JSON.stringify({ status: value, prefix: root, updatedAt: new Date().toISOString(), ...(error ? { error } : {}) }))
// Windows releases an exited program's image and handles a moment later.
async function retry(work) {
  for (let attempt = 0; ; attempt++) {
    try { return await work() }
    catch (error) {
      if (error.code === "ENOENT") return
      if (attempt >= 50 || !["EBUSY", "EPERM", "EACCES", "ENOTEMPTY"].includes(error.code)) throw error
      await sleep(200)
    }
  }
}
// Links and junctions are removed themselves, never followed.
async function remove(target) {
  let metadata
  try { metadata = await lstat(target) } catch (error) { if (error.code === "ENOENT") return; throw error }
  try {
    if (metadata.isDirectory() && !metadata.isSymbolicLink()) {
      for (const child of await readdir(target)) await remove(path.join(target, child))
      await retry(() => rmdir(target))
    } else await retry(() => unlink(target))
  } catch (error) { throw new Error("Could not remove '" + target + "': " + error.message) }
}
async function main() {
  await status("running")
  const deadline = Date.now() + 60_000
  while (alive(parentPid) && Date.now() < deadline) await sleep(100)
  for (const name of ["versions", "bin", "launcher.mjs"]) await remove(path.join(root, name))
  // Keep the manager, ownership marker and bootstrap until the larger owned trees
  // are gone. If removal fails early, the install can be retried with this runtime.
  await remove(path.join(root, "bootstrap"))
  for (const name of ["installation.json", "release-files.mjs", "manage.mjs", ".underleaf-owner"]) await remove(path.join(root, name))
  try { await rmdir(root) } catch (error) { if (!["ENOTEMPTY", "ENOENT", "EEXIST"].includes(error.code)) throw error }
  await status("completed")
}
main()
  .catch(error => status("failed", error.message).catch(() => undefined))
  .finally(() => {
    // This helper cannot delete its own executable; cmd removes the folder once it exits.
    try {
      spawn(process.env.ComSpec || "cmd.exe", ["/d /q /c \"ping -n 3 127.0.0.1 >nul & rd /s /q \"" + helperDirectory + "\"\""], { detached: true, stdio: "ignore", windowsHide: true, windowsVerbatimArguments: true }).on("error", () => undefined).unref()
    } catch {}
  })
`

async function scheduleWindowsUninstall(prefix) {
  const statusFile = path.join(os.tmpdir(), `underleaf-uninstall-${randomUUID()}.json`)
  await writeFile(statusFile, JSON.stringify({ status: "scheduled", prefix }), { flag: "wx", mode: 0o600 })
  const helperDirectory = await mkdtemp(path.join(os.tmpdir(), "underleaf-uninstall-helper-"))
  try {
    const helperRuntime = path.join(helperDirectory, "node.exe")
    const helperScript = path.join(helperDirectory, "uninstall.cjs")
    await cp(process.execPath, helperRuntime)
    await writeFile(helperScript, WINDOWS_UNINSTALL_HELPER, { mode: 0o600 })
    const child = spawn(helperRuntime, [helperScript, prefix, statusFile, String(process.pid), helperDirectory], {
      cwd: helperDirectory,
      detached: true,
      windowsHide: true,
      stdio: "ignore",
    })
    await new Promise((resolve, reject) => {
      child.once("spawn", resolve)
      child.once("error", reject)
    })
    child.unref()
    return statusFile
  } catch (error) {
    await rm(statusFile, { force: true })
    await rm(helperDirectory, { recursive: true, force: true }).catch(() => undefined)
    throw new Error(`Could not start Windows uninstall cleanup: ${error.message}`)
  }
}

/** Validate every distributed file before publishing a version. Symlinks cannot escape it. */
export async function verifyRelease(directory) {
  const root = await realpath(directory)
  const manifest = await json(path.join(root, "release-manifest.json"))
  if (manifest.version !== 1 || !SAFE_RELEASE.test(manifest.release) || manifest.target !== `${process.platform}-${process.arch}` || !Array.isArray(manifest.files) || manifest.files.length === 0) throw new Error("This release does not support this computer or has an invalid manifest.")
  const seen = new Set()
  for (const entry of manifest.files) {
    if (!entry || typeof entry.path !== "string" || entry.path.includes("\\") || path.posix.isAbsolute(entry.path) || entry.path.split("/").some(part => ["", ".", ".."].includes(part)) || seen.has(entry.path) || !/^[a-f0-9]{64}$/.test(entry.sha256) || !Number.isSafeInteger(entry.byteLength) || entry.byteLength < 0) throw new Error("The release contains an invalid file manifest.")
    seen.add(entry.path)
    const file = await realpath(path.join(root, entry.path))
    if (!file.startsWith(`${root}${path.sep}`)) throw new Error(`The release contains an escaping link: ${entry.path}`)
    if ((await stat(file)).size !== entry.byteLength || await digestFile(file) !== entry.sha256) throw new Error(`The release is damaged: ${entry.path}`)
  }
  for (const required of ["lib/main.js", "lib/installation.json", `runtime/${process.platform === "win32" ? "node.exe" : "node"}`]) if (!seen.has(required)) throw new Error(`The release is missing ${required}.`)
  const actual = await releaseFiles(root, { hash: false })
  if (actual.length !== seen.size || actual.some(entry => !seen.has(entry.path))) throw new Error("The release contains files missing from its manifest.")
  return manifest
}

function quoteShell(value) { return `'${value.replaceAll("'", "'\\''")}'` }
async function writeLaunchers(prefix) {
  await mkdir(path.join(prefix, "bin"), { recursive: true })
  // The state file is the one atomic activation point; old processes retain their version.
  const launcher = path.join(prefix, "launcher.mjs")
  await atomicWrite(launcher, `import { readFileSync } from "node:fs"; import { spawn } from "node:child_process"; import path from "node:path";\nconst root=${JSON.stringify(prefix)}; const state=JSON.parse(readFileSync(path.join(root,"installation.json"),"utf8")); if(state.owner!==${JSON.stringify(OWNER)} || !${SAFE_RELEASE}.test(state.current)) throw new Error("Invalid Underleaf installation"); const version=path.join(root,"versions",state.current); const child=spawn(path.join(version,"runtime",process.platform==="win32"?"node.exe":"node"),[path.join(version,"lib/main.js"),...process.argv.slice(2)],{stdio:"inherit",env:{...process.env,UNDERLEAF_MCP_COMMAND:path.join(root,"bootstrap",process.platform==="win32"?"node.exe":"node"),UNDERLEAF_MCP_ENTRY:path.join(root,"launcher.mjs")}}); child.once("error",error=>{process.stderr.write(error.message+"\\n");process.exitCode=1}); child.once("exit",(code,signal)=>{if(signal) process.kill(process.pid,signal);else process.exitCode=code??1}); for(const signal of ["SIGINT","SIGTERM"])process.on(signal,()=>child.kill(signal));\n`)
  // Use a stable bundled bootstrap runtime so changing versions needs no external Node.
  if (process.platform === "win32") {
    await atomicWrite(path.join(prefix, "bin/underleaf.cmd"), '@echo off\r\nsetlocal DisableDelayedExpansion\r\n"%~dp0..\\bootstrap\\node.exe" "%~dp0..\\launcher.mjs" %*\r\n')
  } else {
    await atomicWrite(path.join(prefix, "bin/underleaf"), `#!/bin/sh\nexec ${quoteShell(path.join(prefix, "bootstrap/node"))} ${quoteShell(launcher)} "$@"\n`, 0o755)
  }
}

export async function manageInstallation({ action = "install", releaseDirectory, prefix = path.join(os.homedir(), ".local/share/underleaf") } = {}) {
  prefix = path.resolve(prefix)
  if ([path.parse(prefix).root, os.homedir(), process.cwd()].includes(prefix)) throw new Error("Choose a dedicated Underleaf installation directory.")
  const alreadyExists = await exists(prefix)
  if (!alreadyExists && action !== "install") throw new Error("Underleaf is not installed in this directory.")
  if (alreadyExists && !(await exists(path.join(prefix, "installation.json"))) && !(await exists(path.join(prefix, ".underleaf-owner")))) throw new Error("The installation directory already contains files. Choose an empty dedicated directory.")
  if (alreadyExists && await exists(path.join(prefix, ".underleaf-owner")) && (await readFile(path.join(prefix, ".underleaf-owner"), "utf8")) !== OWNER) throw new Error("This directory belongs to another application.")
  if (!alreadyExists) { await mkdir(prefix, { recursive: true, mode: 0o700 }); await writeFile(path.join(prefix, ".underleaf-owner"), OWNER, { flag: "wx", mode: 0o600 }) }
  prefix = await realpath(prefix)
  const result = await withInstallationLock(prefix, async () => {
    const state = await exists(path.join(prefix, "installation.json")) ? await readState(prefix) : undefined
    if (action === "status") return { prefix, ...state }
    if (state?.uninstalling && action !== "uninstall") throw new Error("Uninstall cleanup is pending. Retry uninstall or inspect its cleanup status file.")
    if (action === "uninstall") {
      if (!state) throw new Error("There is no completed installation to remove.")
      if (process.platform === "win32") {
        if (!state.uninstalling) await atomicWrite(path.join(prefix, "installation.json"), JSON.stringify({ ...state, uninstalling: true }, null, 2))
        return { [SCHEDULE_WINDOWS_UNINSTALL]: true, prefix, state }
      }
      // Remove only owned program files. Documents, profiles and grants remain untouched.
      for (const entry of ["versions", "bootstrap", "bin", "launcher.mjs", "manage.mjs", "release-files.mjs", "installation.json"]) await rm(path.join(prefix, entry), { recursive: true, force: true })
      return { prefix, uninstalled: true }
    }
    if (action === "rollback") {
      if (!state?.previous) throw new Error("There is no previous release to restore.")
      await verifyRelease(path.join(prefix, "versions", state.previous))
      const next = { owner: OWNER, current: state.previous, previous: state.current }
      await atomicWrite(path.join(prefix, "installation.json"), JSON.stringify(next, null, 2))
      return { prefix, ...next }
    }
    if (action !== "install" || !releaseDirectory) throw new Error("Use install with an extracted release, status, rollback, or uninstall.")
    const manifest = await verifyRelease(releaseDirectory)
    await mkdir(path.join(prefix, "versions"), { recursive: true })
    const destination = path.join(prefix, "versions", manifest.release)
    if (await exists(destination)) {
      const installed = await verifyRelease(destination)
      if (JSON.stringify(installed.files) !== JSON.stringify(manifest.files)) throw new Error("This release name is already installed with different files. Use a new version.")
    }
    else {
      const temporary = `${destination}.${randomUUID()}.tmp`
      try { await cp(await realpath(releaseDirectory), temporary, { recursive: true, dereference: false, verbatimSymlinks: true }); await verifyRelease(temporary); await rename(temporary, destination) }
      finally { await rm(temporary, { recursive: true, force: true }) }
    }
    if (!(await exists(path.join(prefix, "bootstrap")))) {
      const stagedBootstrap = path.join(prefix, `.bootstrap-${randomUUID()}.tmp`)
      try { await cp(path.join(destination, "runtime"), stagedBootstrap, { recursive: true, verbatimSymlinks: true }); await rename(stagedBootstrap, path.join(prefix, "bootstrap")) }
      finally { await rm(stagedBootstrap, { recursive: true, force: true }) }
    }
    await cp(fileURLToPath(import.meta.url), path.join(prefix, "manage.mjs"))
    await cp(fileURLToPath(new URL("release-files.mjs", import.meta.url)), path.join(prefix, "release-files.mjs"))
    await writeLaunchers(prefix)
    const next = { owner: OWNER, current: manifest.release, previous: state?.current !== manifest.release ? state?.current ?? null : state.previous }
    await atomicWrite(path.join(prefix, "installation.json"), JSON.stringify(next, null, 2))
    return { prefix, command: path.join(prefix, "bin", process.platform === "win32" ? "underleaf.cmd" : "underleaf"), ...next }
  })
  if (result[SCHEDULE_WINDOWS_UNINSTALL]) {
    try {
      const statusFile = await scheduleWindowsUninstall(prefix)
      return { prefix, uninstallScheduled: true, statusFile }
    } catch (error) {
      try {
        await withInstallationLock(prefix, async () => {
          const pending = await readState(prefix)
          if (pending.uninstalling) await atomicWrite(path.join(prefix, "installation.json"), JSON.stringify(result.state, null, 2))
        })
      } catch (rollbackError) {
        throw new Error(`${error.message}; the installation remains marked for uninstall and rollback failed: ${rollbackError.message}`)
      }
      throw error
    }
  }
  if (result.uninstalled) { await rm(path.join(prefix, ".underleaf-owner"), { force: true }); try { await rmdir(prefix) } catch (error) { if (error.code !== "ENOTEMPTY") throw error } }
  return result
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2)
  const action = args[0] && !args[0].startsWith("--") ? args.shift() : "install"
  const options = { action, releaseDirectory: path.dirname(fileURLToPath(import.meta.url)) }
  try {
    for (let index = 0; index < args.length; index += 2) { if (args[index] !== "--prefix" || !args[index + 1]) throw new Error("Usage: install.mjs [install|status|rollback|uninstall] [--prefix DIRECTORY]"); options.prefix = args[index + 1] }
    process.stdout.write(`${JSON.stringify(await manageInstallation(options), null, 2)}\n`)
  } catch (error) { process.stderr.write(`${error.message}\n`); process.exitCode = 1 }
}
