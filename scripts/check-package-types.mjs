import { readdir, access } from "node:fs/promises"
import { spawn } from "node:child_process"
import path from "node:path"

const root = process.cwd()
const packages = (await readdir(path.join(root, "packages"), { withFileTypes: true })).filter(entry => entry.isDirectory()).sort((a, b) => a.name.localeCompare(b.name))
for (const entry of packages) {
  const config = path.join("packages", entry.name, "tsconfig.json")
  try { await access(config) } catch { throw new Error(`Workspace ${entry.name} needs a strict typecheck configuration`) }
  const status = await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["node_modules/typescript/bin/tsc", "-p", config, "--noEmit"], { cwd: root, stdio: "inherit" })
    child.once("error", reject)
    child.once("exit", (code, signal) => resolve(code ?? (signal ? 1 : 0)))
  })
  if (status !== 0) { process.exitCode = Number(status); break }
}
