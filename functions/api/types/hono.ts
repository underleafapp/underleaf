import type { Context, Handler, Hono } from "hono"
import type { ApiContextData, ApiRequestContext } from "./context"
import type { CoreEnv, AiEnv, AdminEnv, DatabaseEnv, OptionalObjectStorageEnv, OptionalPaymentsEnv, SessionStoreEnv } from "./environment"
import type { Logger } from "../utils/logger"
import type { Span } from "../utils/trace"
import type { AgentPrincipal } from "../auth/agent-service"

/**
 * The complete set of bindings that can be present at the API edge. Individual
 * handlers still declare the narrower environment they require; this is only
 * the root router's transport boundary.
 */
export type ApiBindings = CoreEnv &
  Partial<DatabaseEnv & SessionStoreEnv & OptionalObjectStorageEnv & AiEnv & AdminEnv & OptionalPaymentsEnv> & {
    GOOGLE_CLIENT_ID?: string
    GOOGLE_CLIENT_SECRET?: string
    GOOGLE_REDIRECT_URI?: string
    DODO_USD_MONTHLY_PRODUCT_ID?: string
    DODO_WEBHOOK_SECRET?: string
    AGENT_TOKEN_PEPPER?: string
    RATE_LIMITER_DRAFTS?: import("../utils/rate-limit").CloudflareRateLimiter
  }

export interface ApiVariables {
  data: ApiContextData
  requestContext: ApiRequestContext<ApiBindings>
  logger: Logger
  user: import("../utils/auth").User | null
  agentPrincipal: AgentPrincipal | null
  requestStart: number
  rootSpan: Span
}

export type ApiHonoEnv = {
  Bindings: ApiBindings
  Variables: ApiVariables
}

export type ApiContext = Context<ApiHonoEnv>
export type ApiHandler = Handler<ApiHonoEnv>
export type ApiRouter = Hono<ApiHonoEnv>

/** A Pages handler kept as a source-compatible seam for the characterization tests. */
export type PagesRouteHandler<Env extends object = ApiBindings, Params extends string = string> =
  PagesFunction<Env, Params, ApiContextData>
