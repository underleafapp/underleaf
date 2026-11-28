import { execFile, spawn } from "node:child_process"
import { chmod, rename, rm, writeFile } from "node:fs/promises"
import path from "node:path"
import { promisify } from "node:util"
import { flagBoolean, type ParsedArguments } from "../arguments"
import { buildInfo, compareVersions, NPM_MAIN_PACKAGE, type BuildInfo } from "../distribution/build-info"
import { DistributionError, downloadExecutable, latestVersion, type RegistryOptions } from "../distribution/registry"

const run = promisify(execFile)

export interface UpdateDependencies extends RegistryOptions {
  info?: BuildInfo
  executable?: string
  /** Runs `npm install -g underleaf@<version>` for npm installs. */
  npmInstall?(version: string): Promise<void>
  /** Starts the newly installed executable once, e.g. to refresh skills. */
  runInstalled?(executable: string, args: readonly string[]): Promise<string>
}

export function versionResult(info: BuildInfo = buildInfo()): Record<string, unknown> {
  return { version: info.version, installMethod: info.installMethod, ...(info.npmPackage ? { package: info.npmPackage } : {}), platform: `${process.platform}-${process.arch}` }
}

/**
 * `underleaf update [--check]`: compare with `underleaf@latest` on npm and
 * install it the same way this copy was installed. A standalone executable is
 * replaced in place only after the download matches the registry checksum and
 * the new executable reports the expected version.
 */
export async function runUpdate(args: ParsedArguments, dependencies: UpdateDependencies = {}): Promise<Record<string, unknown>> {
  const info = dependencies.info ?? buildInfo()
  const latest = await latestVersion(dependencies)
  const updateAvailable = compareVersions(latest, info.version) > 0
  const status = { version: info.version, latest, updateAvailable, installMethod: info.installMethod }
  if (flagBoolean(args, "check") || !updateAvailable) return status

  if (info.installMethod === "source") {
    throw new DistributionError("INVALID_INPUT", "This Underleaf runs from a source checkout; update it with git instead.")
  }
  const executable = dependencies.executable ?? process.execPath
  const runInstalled = dependencies.runInstalled ?? (async (file, argv) => (await run(file, [...argv], { maxBuffer: 10_000_000, windowsHide: true })).stdout)

  if (info.installMethod === "npm") {
    await (dependencies.npmInstall ?? npmInstall)(latest)
  } else {
    if (!info.npmPackage) throw new DistributionError("CAPABILITY_UNAVAILABLE", "This build does not know its platform package, so it cannot update itself.")
    const bytes = await downloadExecutable(info.npmPackage, latest, dependencies)
    await replaceExecutable(executable, bytes, latest, runInstalled)
  }

  // Skills ship inside the executable; refresh the copies agents already have.
  let skills: unknown
  try { skills = JSON.parse(await runInstalled(executable, ["setup", "--skills-only", "--json"])) }
  catch { skills = undefined }
  return { ...status, updated: true, from: info.version, to: latest, ...(skills ? { skills } : {}) }
}

/** Write beside the target, verify the new executable runs, then swap it in. */
async function replaceExecutable(target: string, bytes: Uint8Array, version: string, runInstalled: (file: string, args: readonly string[]) => Promise<string>): Promise<void> {
  const directory = path.dirname(target)
  const windows = process.platform === "win32"
  const staged = path.join(directory, windows ? `underleaf-${version}.new.exe` : `.underleaf-${version}.new`)
  const previous = path.join(directory, windows ? "underleaf.old.exe" : ".underleaf.old")
  try {
    await writeFile(staged, bytes, { mode: 0o755 })
    await chmod(staged, 0o755)
    const reported = JSON.parse(await runInstalled(staged, ["version", "--json"])) as { version?: unknown }
    if (reported.version !== version) throw new DistributionError("CAPABILITY_UNAVAILABLE", `The downloaded executable reports version ${String(reported.version)}, not ${version}; nothing was changed.`)
    if (windows) {
      // A running .exe cannot be overwritten but can be renamed out of the way.
      await rm(previous, { force: true }).catch(() => undefined)
      await rename(target, previous)
      try { await rename(staged, target) }
      catch (error) { await rename(previous, target).catch(() => undefined); throw error }
    } else {
      await rename(staged, target)
    }
  } catch (error) {
    await rm(staged, { force: true }).catch(() => undefined)
    if (error instanceof DistributionError) throw error
    throw new DistributionError("CAPABILITY_UNAVAILABLE", `Could not replace ${target}: ${error instanceof Error ? error.message : String(error)}. Check that you can write to that folder.`, { cause: error })
  }
}

function npmInstall(version: string): Promise<void> {
  return new Promise((resolve, reject) => {
    // npm's progress goes to stderr so `--json` stdout stays clean.
    const child = spawn(process.platform === "win32" ? "npm.cmd" : "npm", ["install", "--global", `${NPM_MAIN_PACKAGE}@${version}`], {
      stdio: ["ignore", process.stderr, process.stderr],
      shell: process.platform === "win32",
      windowsHide: true,
    })
    child.once("error", cause => reject(new DistributionError("CAPABILITY_UNAVAILABLE", `Could not run npm to update Underleaf. Run 'npm install -g ${NPM_MAIN_PACKAGE}@${version}' yourself.`, { cause })))
    child.once("close", code => code === 0
      ? resolve()
      : reject(new DistributionError("CAPABILITY_UNAVAILABLE", `npm could not install ${NPM_MAIN_PACKAGE}@${version} (exit ${code}). Run 'npm install -g ${NPM_MAIN_PACKAGE}@${version}' yourself.`)))
  })
}
