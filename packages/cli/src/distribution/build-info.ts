/** Replaced by `scripts/build-cli-binary.mjs` (Bun `define`) in released executables. */
declare const __UNDERLEAF_BUILD__: { version: string; npmPackage: string } | undefined

export interface BuildInfo {
  /** The released version, or `0.0.0-dev` when running from source. */
  version: string
  /** The npm package that carries this executable, e.g. `underleaf-darwin-arm64`. Absent from source. */
  npmPackage?: string
  /** How this copy was installed: `npm` (through the `underleaf` launcher), `standalone` (install script), or `source`. */
  installMethod: "npm" | "standalone" | "source"
}

export const NPM_MAIN_PACKAGE = "underleaf"

export function buildInfo(env: NodeJS.ProcessEnv = process.env): BuildInfo {
  const build = typeof __UNDERLEAF_BUILD__ === "undefined" ? undefined : __UNDERLEAF_BUILD__
  if (!build) return { version: "0.0.0-dev", installMethod: "source" }
  return { version: build.version, npmPackage: build.npmPackage, installMethod: env.UNDERLEAF_INSTALL_METHOD === "npm" ? "npm" : "standalone" }
}

/** Compare dotted versions (`1.2.10` > `1.2.9`); a prerelease sorts before its release. */
export function compareVersions(left: string, right: string): number {
  const split = (value: string) => {
    const [core = "", prerelease] = value.replace(/^v/, "").split("-", 2)
    return { parts: core.split(".").map(part => Number.parseInt(part, 10) || 0), prerelease }
  }
  const a = split(left), b = split(right)
  for (let index = 0; index < Math.max(a.parts.length, b.parts.length); index += 1) {
    const difference = (a.parts[index] ?? 0) - (b.parts[index] ?? 0)
    if (difference !== 0) return Math.sign(difference)
  }
  if (a.prerelease === b.prerelease) return 0
  if (a.prerelease === undefined) return 1
  if (b.prerelease === undefined) return -1
  return a.prerelease < b.prerelease ? -1 : 1
}
