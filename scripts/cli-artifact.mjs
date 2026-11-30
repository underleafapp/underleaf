import path from "node:path"
import os from "node:os"
import { createReadStream } from "node:fs"
import { createHash } from "node:crypto"
import { mkdtemp, readFile, rm } from "node:fs/promises"
import { execFile } from "node:child_process"
import { promisify } from "node:util"
import { verifyRelease } from "./cli-installation.mjs"

const run = promisify(execFile)
const SAFE_RELEASE = /^underleaf-[a-zA-Z0-9][a-zA-Z0-9._-]{0,100}$/

async function sha256(file) {
  const hash = createHash("sha256")
  for await (const chunk of createReadStream(file)) hash.update(chunk)
  return hash.digest("hex")
}

async function verifyChecksum(archive) {
  const checksumFile = `${archive}.sha256`
  const text = await readFile(checksumFile, "utf8")
  const match = /^([a-f0-9]{64})  ([^\r\n]+)\r?\n?$/.exec(text)
  if (!match || match[2] !== path.basename(archive)) throw new Error("The release archive checksum file is invalid.")
  if (await sha256(archive) !== match[1]) throw new Error("The release archive checksum does not match.")
}

// GNU tar (Git Bash on Windows) reads "D:\..." as host:path, so name the archive relative to its folder.
function tarOptions(archive) {
  return { cwd: path.dirname(archive), maxBuffer: 32 * 1024 * 1024 }
}

async function listSafeArchiveMembers(archive, expectedRelease) {
  const { stdout } = await run("tar", ["-tzf", path.basename(archive)], tarOptions(archive))
  const members = stdout.split(/\r?\n/)
  if (members.at(-1) === "") members.pop()
  if (!members.length) throw new Error("The release archive is empty.")

  const seen = new Set()
  for (const raw of members) {
    if (!raw || raw.includes("\\") || raw.includes("\0") || raw.startsWith("/")) throw new Error("The release archive contains an unsafe path.")
    const directory = raw.endsWith("/")
    const member = directory ? raw.slice(0, -1) : raw
    const parts = member.split("/")
    if (parts.some(part => !part || part === "." || part === "..") || !SAFE_RELEASE.test(parts[0]) || parts[0] !== expectedRelease) {
      throw new Error("The release archive contains an unsafe or unexpected path.")
    }
    const normalized = parts.join("/")
    if (seen.has(normalized)) throw new Error("The release archive contains duplicate paths.")
    seen.add(normalized)
  }
}

/** Verify a packaged CLI archive, extract it to a private temporary directory, and validate its file manifest. */
export async function extractVerifiedReleaseArchive(archive, { expectedRelease } = {}) {
  archive = path.resolve(archive)
  const expected = expectedRelease ?? path.basename(archive).replace(/\.tar\.gz$/, "")
  if (!SAFE_RELEASE.test(expected) || !archive.endsWith(".tar.gz")) throw new Error("Provide an Underleaf CLI .tar.gz release archive.")
  await verifyChecksum(archive)
  await listSafeArchiveMembers(archive, expected)

  const temporaryRoot = await mkdtemp(path.join(os.tmpdir(), "underleaf-release-"))
  let cleaned = false
  const cleanup = async () => {
    if (cleaned) return
    await rm(temporaryRoot, { recursive: true, force: true })
    cleaned = true
  }
  try {
    await run("tar", ["-xzf", path.basename(archive), "-C", temporaryRoot], tarOptions(archive))
    const directory = path.join(temporaryRoot, expected)
    await verifyRelease(directory)
    return { directory, cleanup }
  } catch (error) {
    await cleanup()
    throw error
  }
}
