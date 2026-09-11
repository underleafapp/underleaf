import { Logger } from "../utils/logger"
import type { User } from "../utils/auth"
import type { ApiEnv } from "./environment"

export type ContextSessionUser = { user: User }

/** Data installed by the shared Pages middleware before a route runs. */
export interface ApiContextData extends Record<string, unknown> {
  logger?: Logger
  traceId?: string
  sessionUser?: Promise<ContextSessionUser | null>
}

export type ApiFunction<Env extends ApiEnv = ApiEnv, Params extends string = string> =
  PagesFunction<Env, Params, ApiContextData>

type ContextWithData = { data: ApiContextData }

// Pages middleware always supplies a logger in production. A silent fallback
// keeps direct function invocation (including unit tests) safe while retaining
// the same fully typed Logger surface for callers.
const fallbackLogger = new Logger({ enabled: false })

export function getLogger(context: ContextWithData): Logger {
  return context.data.logger ?? fallbackLogger
}

export function getTraceId(context: ContextWithData): string | undefined {
  return context.data.traceId
}

export function getSessionPromise(context: ContextWithData): Promise<ContextSessionUser | null> | undefined {
  return context.data.sessionUser
}
