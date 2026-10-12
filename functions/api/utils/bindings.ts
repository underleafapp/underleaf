import type { DatabaseEnv } from "../types/environment"

/** Narrow the optional D1 binding exposed by the root Pages router. */
export function databaseBinding(env: Partial<DatabaseEnv>): D1Database | undefined {
  return env.DB
}
