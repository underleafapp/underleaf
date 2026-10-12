import { Logger } from "../utils/logger"
import type { User } from "../utils/auth"
import type { AgentActor } from "../auth/agent-service"
import type { ApiEnv } from "./environment"

export type ContextSessionUser = { user: User; actor?: AgentActor }

/**
 * Explicit use-case input assembled once by edge middleware. Domain code can
 * depend on this value in tests without reaching into a Hono/Pages context or
 * reading request headers and bindings itself.
 */
export interface ApiRequestContext<Env extends object = ApiEnv> {
  readonly request: Request
  readonly env: Env
  readonly logger: Logger
  readonly traceId?: string
  readonly clock: { now(): number }
  readonly waitUntil: (promise: Promise<unknown>) => void
  principal: User | null
}

/** Data installed by the shared Pages middleware before a route runs. */
export interface ApiContextData extends Record<string, unknown> {
  logger?: Logger
  traceId?: string
  sessionUser?: Promise<ContextSessionUser | null>
  requestContext?: ApiRequestContext<object>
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

export function getRequestContext(context: ContextWithData): ApiRequestContext<object> | undefined {
  return context.data.requestContext
}

export interface RequestContextInput<Env extends object = ApiEnv> {
  request: Request
  env: Env
  logger: Logger
  traceId?: string
  waitUntil?: (promise: Promise<unknown>) => void
  clock?: { now(): number }
  principal?: User | null
}

export function createRequestContext<Env extends object>(input: RequestContextInput<Env>): ApiRequestContext<Env> {
  return {
    request: input.request,
    env: input.env,
    logger: input.logger,
    traceId: input.traceId,
    waitUntil: input.waitUntil ?? ((promise) => { void promise }),
    clock: input.clock ?? { now: () => Date.now() },
    principal: input.principal ?? null,
  }
}
