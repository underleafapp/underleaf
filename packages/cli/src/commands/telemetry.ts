import type { ParsedArguments } from "../arguments"
import { defaultConfigDirectory } from "@underleaf/runtime-node/cache-directory"
import { setTelemetryEnabled, telemetryStatus } from "@underleaf/runtime-node/telemetry/settings"

/** `underleaf telemetry [on|off]`: show or change the anonymous usage analytics choice. */
export async function runTelemetry(args: ParsedArguments): Promise<Record<string, unknown>> {
  const directory = defaultConfigDirectory()
  const choice = args.command[1]
  const status = choice === "on" || choice === "off"
    ? await setTelemetryEnabled(directory, choice === "on")
    : await telemetryStatus(directory)
  return {
    enabled: status.enabled,
    source: status.source,
    ...(status.source === "environment" ? { note: "DO_NOT_TRACK, UNDERLEAF_TELEMETRY or CI is set and overrides the saved choice." } : {}),
    collects: "Which features are used, the CLI version and a random install id. Never document content, titles, file names or paths.",
  }
}
