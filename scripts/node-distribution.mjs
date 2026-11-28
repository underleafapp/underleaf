import path from "node:path"
import { mkdir, readFile, writeFile, cp, rename, rm, open } from "node:fs/promises"
import { execFile } from "node:child_process"
import { promisify } from "node:util"
import { randomUUID } from "node:crypto"
import { digestFile } from "./release-files.mjs"
import JSZip from "jszip"

const run = promisify(execFile)
export const NODE_VERSION = "24.21.0"
// Pinned from https://nodejs.org/dist/v24.21.0/SHASUMS256.txt; no host package-manager runtime is copied.
const CHECKSUMS = {
  "darwin-arm64": "bed7eea5325e1108f32ce5228ddd6a5f0f08a499ee42aa7442aea583702f6057",
  "darwin-x64": "1462cb3b3046b815cf8ea436d3da450ec1a9f11dac7e5a46b0ada5305d7e8097",
  "linux-x64": "6e1db87ef58b8819e5d5402eff1536491b18edd8eb7bee5ef7897876e88dc5ff",
  "win32-x64": "158f7685b44de51f6c0df1d153526cbcd3e1bc739a8dfc607721cef75de9e541",
}

export async function copyNodeDistribution(destination, cache, target = `${process.platform}-${process.arch}`) {
  if (!CHECKSUMS[target]) throw new Error(`No verified Node distribution for ${target}`)
  await mkdir(cache, { recursive: true })
  const platform = target.replace("win32", "win")
  const name = `node-v${NODE_VERSION}-${platform}`
  const filename = `${name}.${target.startsWith("win32") ? "zip" : "tar.gz"}`
  const archive = path.join(cache, filename)
  let cached = false
  try { cached = await digestFile(archive) === CHECKSUMS[target] } catch (error) { if (error.code !== "ENOENT") throw error }
  if (!cached) {
    const response = await fetch(`https://nodejs.org/dist/v${NODE_VERSION}/${filename}`, { signal: AbortSignal.timeout(60_000) })
    if (!response.ok) throw new Error(`Cannot download the pinned Node runtime (${response.status}).`)
    const temporary = `${archive}.${randomUUID()}.tmp`
    try {
      if (!response.body) throw new Error("The Node distribution response has no body.")
      const reader = response.body.getReader()
      const output = await open(temporary, "wx", 0o600)
      let byteLength = 0
      try {
        for (;;) {
          const chunk = await reader.read()
          if (chunk.done) break
          byteLength += chunk.value.byteLength
          if (byteLength > 150 * 1024 * 1024) throw new Error("The Node distribution exceeds its size limit.")
          let written = 0
          while (written < chunk.value.byteLength) {
            const result = await output.write(chunk.value, written, chunk.value.byteLength - written)
            if (result.bytesWritten === 0) throw new Error("Cannot write the Node distribution archive.")
            written += result.bytesWritten
          }
        }
      } finally { await reader.cancel(); await output.close() }
      if (await digestFile(temporary) !== CHECKSUMS[target]) throw new Error("The Node distribution checksum does not match the pinned release.")
      await rename(temporary, archive)
    } finally { await rm(temporary, { force: true }) }
  }
  const extracted = path.join(cache, `extract-${randomUUID()}`)
  await mkdir(extracted)
  try {
    if (filename.endsWith(".zip")) {
      const zip = await JSZip.loadAsync(await readFile(archive))
      for (const entry of Object.values(zip.files)) {
        if (entry.name.startsWith("/") || entry.name.includes("\\") || entry.name.split("/").some(part => part === "..")) throw new Error("The Node ZIP contains an unsafe path.")
        const output = path.join(extracted, entry.name)
        if (entry.dir) await mkdir(output, { recursive: true })
        else { await mkdir(path.dirname(output), { recursive: true }); await writeFile(output, await entry.async("nodebuffer")) }
      }
    } else await run("tar", ["-xf", archive, "-C", extracted])
    const source = path.join(extracted, name)
    await mkdir(destination, { recursive: true })
    await cp(path.join(source, target.startsWith("win32") ? "node.exe" : "bin/node"), path.join(destination, target.startsWith("win32") ? "node.exe" : "node"))
    return { version: NODE_VERSION, license: await readFile(path.join(source, "LICENSE"), "utf8") }
  } finally { await rm(extracted, { recursive: true, force: true }) }
}
