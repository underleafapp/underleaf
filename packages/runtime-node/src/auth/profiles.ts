import { homedir } from "node:os"
import path from "node:path"
import { z } from "zod"
import { mkdir } from "node:fs/promises"
import { readBoundedFile, publishFileUnderLock } from "../files/io"
import { withFileLock } from "../files/lock"
import { hasErrorCode, RuntimeError } from "../errors"

export const profileSchema = z.object({ name: z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/), apiUrl: z.string().url() }).strict()
export type ConnectionProfile = z.infer<typeof profileSchema>
const configSchema = z.object({ version: z.literal(1), profiles: z.array(profileSchema).max(100), defaultProfile: z.string().optional() }).strict()
export function defaultConfigDirectory(): string {
  return process.env.UNDERLEAF_CONFIG_DIR ?? path.join(homedir(), ".config", "underleaf")
}
export function validateApiUrl(input: string): string {
  const url = new URL(input)
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
  if (url.username || url.password || url.search || url.hash || url.pathname !== "/" || (url.protocol !== "https:" && !(local && url.protocol === "http:"))) {
    throw new RuntimeError("INVALID_INPUT", "Use an HTTPS Underleaf origin, or HTTP localhost for development.")
  }
  return url.origin
}
export class ProfileStore {
  constructor(readonly directory = defaultConfigDirectory()) {}
  private file() { return path.join(this.directory, "profiles.json") }
  private async configuration(): Promise<z.infer<typeof configSchema>> {
    try {
      const parsed = configSchema.safeParse(JSON.parse(new TextDecoder().decode(await readBoundedFile(this.file(), 256_000))))
      if (!parsed.success) throw new RuntimeError("STORAGE_UNAVAILABLE", "Connection profiles are invalid. Preserve the configuration before repairing it.")
      return { ...parsed.data, profiles: parsed.data.profiles.map(p => ({ ...p, apiUrl: validateApiUrl(p.apiUrl) })) }
    } catch (error) { if (hasErrorCode(error, "ENOENT")) return { version: 1, profiles: [] }; if (error instanceof RuntimeError) throw error; throw new RuntimeError("STORAGE_UNAVAILABLE", "Unable to read connection profiles.", { cause: error }) }
  }
  async list(): Promise<ConnectionProfile[]> { return (await this.configuration()).profiles }
  async defaultProfile(): Promise<string | undefined> { return (await this.configuration()).defaultProfile }
  async setDefault(name: string): Promise<void> {
    await this.get(name)
    await withFileLock(this.file(), async () => {
      await publishFileUnderLock(this.file(), new TextEncoder().encode(JSON.stringify({ ...await this.configuration(), defaultProfile: name }, null, 2)), { overwrite: true })
    })
  }
  async get(name: string): Promise<ConnectionProfile> {
    const profile = (await this.list()).find(p => p.name === name)
    if (!profile) throw new RuntimeError("AUTH_REQUIRED", `Connection '${name}' is not configured. Run underleaf auth login --profile ${name}.`)
    return profile
  }
  async save(profile: ConnectionProfile): Promise<void> {
    if (profile.name === "local") throw new RuntimeError("INVALID_INPUT", "'local' is reserved for templates kept on this computer. Choose another profile name.")
    const parsed = profileSchema.parse({ ...profile, apiUrl: validateApiUrl(profile.apiUrl) })
    await mkdir(this.directory, { recursive: true, mode: 0o700 })
    await withFileLock(this.file(), async () => {
      const configuration = await this.configuration()
      const profiles = configuration.profiles.filter(p => p.name !== parsed.name)
      await publishFileUnderLock(this.file(), new TextEncoder().encode(JSON.stringify({ ...configuration, profiles: [...profiles, parsed] }, null, 2)), { overwrite: true })
    })
  }
}
