import path from "node:path"
import { randomUUID } from "node:crypto"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import { z } from "zod"

/**
 * Anonymous usage analytics: on by default, off with `underleaf telemetry off`,
 * `UNDERLEAF_TELEMETRY=0` or `DO_NOT_TRACK=1`. Events carry a random install
 * id and the CLI version; never document content, file names or paths.
 */
const SETTINGS_SCHEMA = z.object({
  version: z.literal(1),
  enabled: z.boolean(),
  installId: z.uuid(),
  /** The first-run notice was printed. */
  noticeShown: z.boolean().default(false),
}).strict()
type TelemetryFile = z.infer<typeof SETTINGS_SCHEMA>

export interface TelemetryStatus {
  enabled: boolean
  /** What decided `enabled`. */
  source: "environment" | "settings" | "default"
  installId: string
  /** True the first time this is read on this computer (and analytics are on), so the notice is shown once. */
  showNotice: boolean
  file: string
}

const FILE_NAME = "telemetry.json"

function environmentChoice(env: NodeJS.ProcessEnv): boolean | undefined {
  const flag = (value: string | undefined) => value !== undefined && value !== "" && !/^(?:0|false|no|off)$/i.test(value.trim())
  if (flag(env.DO_NOT_TRACK)) return false
  const own = env.UNDERLEAF_TELEMETRY
  if (own !== undefined && own !== "") return flag(own)
  if (flag(env.CI)) return false
  return undefined
}

async function readSettings(file: string): Promise<TelemetryFile | undefined> {
  try { return SETTINGS_SCHEMA.parse(JSON.parse(await readFile(file, "utf8"))) } catch { return undefined }
}

async function writeSettings(file: string, settings: TelemetryFile): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true, mode: 0o700 })
  await writeFile(file, `${JSON.stringify(settings, null, 2)}\n`, { mode: 0o600 })
}

/** The current choice; creates the settings file (with a new install id) on first use. */
export async function telemetryStatus(configDirectory: string, env: NodeJS.ProcessEnv = process.env): Promise<TelemetryStatus> {
  const file = path.join(configDirectory, FILE_NAME)
  let settings = await readSettings(file)
  const firstRun = !settings || !settings.noticeShown
  if (!settings) settings = { version: 1, enabled: true, installId: randomUUID(), noticeShown: false }
  if (firstRun) await writeSettings(file, { ...settings, noticeShown: true }).catch(() => undefined)
  const fromEnvironment = environmentChoice(env)
  return {
    enabled: fromEnvironment ?? settings.enabled,
    source: fromEnvironment !== undefined ? "environment" : firstRun ? "default" : "settings",
    installId: settings.installId,
    showNotice: firstRun && (fromEnvironment ?? settings.enabled),
    file,
  }
}

export async function setTelemetryEnabled(configDirectory: string, enabled: boolean, env: NodeJS.ProcessEnv = process.env): Promise<TelemetryStatus> {
  const file = path.join(configDirectory, FILE_NAME)
  const current = await readSettings(file)
  await writeSettings(file, { version: 1, enabled, installId: current?.installId ?? randomUUID(), noticeShown: true })
  return telemetryStatus(configDirectory, env)
}

export const TELEMETRY_NOTICE = "Underleaf sends anonymous usage analytics (which features are used, never your documents). Turn it off with `underleaf telemetry off` or DO_NOT_TRACK=1."
