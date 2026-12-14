/**
 * Builds Explorer's thumbnail handler for Underleaf documents (apps/desktop/native/windows) with MSVC:
 * `UnderleafThumbnails.dll` beside the app, and, with `--test`, the check that loads it.
 * Uses `cl` from the PATH (a Developer Command Prompt), else finds Visual Studio's build tools with vswhere.
 *
 *   bun scripts/build-windows-thumbnails.ts --out <dir> [--test]
 */
import { execFile } from "node:child_process"
import { existsSync } from "node:fs"
import { copyFile, mkdir, writeFile } from "node:fs/promises"
import path from "node:path"
import { parseArgs, promisify } from "node:util"

const run = promisify(execFile)
const root = path.resolve(import.meta.dir, "..")
const sources = path.join(root, "apps/desktop/native/windows")

/** A batch file that sets up MSVC's environment (when `cl` is not already on the PATH) and runs `command`. */
async function msvc(command: string, cwd: string): Promise<void> {
  const onPath = await run("where", ["cl"]).then(() => true, () => false)
  let setup = ""
  if (!onPath) {
    const vswhere = path.join(process.env["ProgramFiles(x86)"] ?? "C:\\Program Files (x86)", "Microsoft Visual Studio", "Installer", "vswhere.exe")
    if (!existsSync(vswhere)) throw new Error("Visual Studio's C++ build tools are needed for the thumbnail handler (no cl, no vswhere).")
    const { stdout } = await run(vswhere, ["-latest", "-products", "*", "-requires", "Microsoft.VisualStudio.Component.VC.Tools.x86.x64", "-property", "installationPath"])
    const vcvars = path.join(stdout.trim(), "VC", "Auxiliary", "Build", process.arch === "arm64" ? "vcvarsarm64.bat" : "vcvars64.bat")
    if (!existsSync(vcvars)) throw new Error(`No ${vcvars}.`)
    setup = `call "${vcvars}" >nul || exit /b 1\r\n`
  }
  const script = path.join(cwd, "build.cmd")
  await writeFile(script, `@echo off\r\n${setup}${command}\r\n`)
  const { stdout } = await run("cmd.exe", ["/d", "/c", script], { cwd, maxBuffer: 10_000_000 }).catch((error: { stdout?: string; stderr?: string }) => {
    throw new Error(`MSVC failed:\n${error.stdout ?? ""}${error.stderr ?? ""}`)
  })
  if (process.env.UNDERLEAF_VERBOSE) process.stdout.write(stdout)
}

const FLAGS = "/nologo /O2 /EHsc /std:c++17 /permissive- /W3 /DUNICODE /D_UNICODE /MT"

/** Builds the DLL to `dll`. */
export async function buildWindowsThumbnails(dll: string): Promise<void> {
  const work = path.join(root, "target", "windows-thumbnails")
  await mkdir(work, { recursive: true })
  const source = path.join(sources, "thumbnails.cpp")
  const def = path.join(sources, "thumbnails.def")
  // Built in the work folder (with its .lib and .exp), then only the DLL is copied beside the app.
  await msvc(`cl ${FLAGS} /LD "${source}" /Fe:UnderleafThumbnails.dll /link /DEF:"${def}" shlwapi.lib ole32.lib gdi32.lib user32.lib shell32.lib || exit /b 1`, work)
  const built = path.join(work, "UnderleafThumbnails.dll")
  if (!existsSync(built)) throw new Error("The thumbnail handler was not built.")
  await copyFile(built, dll)
}

/** Builds the check (thumbnail-test.exe) to `exe`. */
export async function buildThumbnailTest(exe: string): Promise<void> {
  const work = path.join(root, "target", "windows-thumbnails")
  await mkdir(work, { recursive: true })
  await msvc(`cl ${FLAGS} "${path.join(sources, "thumbnail-test.cpp")}" /Fe:"${exe}" /link shlwapi.lib ole32.lib gdi32.lib user32.lib shell32.lib || exit /b 1`, work)
}

if (import.meta.main) {
  const { values } = parseArgs({ options: { out: { type: "string" }, test: { type: "boolean" } } })
  const out = path.resolve(values.out ?? path.join(root, "target", "windows-thumbnails"))
  await mkdir(out, { recursive: true })
  await buildWindowsThumbnails(path.join(out, "UnderleafThumbnails.dll"))
  if (values.test) await buildThumbnailTest(path.join(out, "thumbnail-test.exe"))
  process.stdout.write(`Built ${out}\n`)
}
