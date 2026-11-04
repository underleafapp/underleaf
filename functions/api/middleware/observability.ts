import type { Context, MiddlewareHandler } from "hono"
import { getSessionUser } from "../utils/auth"
import { Logger } from "../utils/logger"
import { formatTraceparent, generateTraceId, parseTraceparent, type Span } from "../utils/trace"
import { createRequestContext, type ApiContextData } from "../types/context"
import type { ApiHonoEnv } from "../types/hono"

function withTraceHeaders(response: Response, traceId: string, span: Span, durationMs: number): Response {
  if (response.status === 101) return response
  const headers = new Headers(response.headers)
  headers.set("x-trace-id", traceId)
  headers.set("traceparent", formatTraceparent(traceId, span.spanId))
  headers.set("Server-Timing", `total;dur=${durationMs}`)
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  })
}

function waitUntilFor(c: Context<ApiHonoEnv>): (promise: Promise<unknown>) => void {
  return (promise) => {
    try {
      c.executionCtx.waitUntil(promise)
    } catch {
      void promise
    }
  }
}

/** Install the one request trace/span/logger lifecycle used by all API routes. */
export const observability: MiddlewareHandler<ApiHonoEnv> = async (c, next) => {
  const startedAt = Date.now()
  const url = new URL(c.req.url)
  const parsed = parseTraceparent(c.req.header("traceparent") ?? null)
  const inheritedTraceId = typeof c.get("data")?.traceId === "string" ? c.get("data").traceId : undefined
  const traceId = inheritedTraceId ?? parsed?.traceId ?? generateTraceId()
  const env = c.env
  const appEnv = env.APP_ENV ?? "development"
  const baseDataset = env.AXIOM_DATASET ?? "underleaf-logs"
  const dataset = appEnv === "production" || appEnv === "development" ? baseDataset : `${baseDataset}-${appEnv}`
  const waitUntil = waitUntilFor(c)
  const logger = new Logger({
    dataset,
    token: env.AXIOM_API_TOKEN,
    apiUrl: env.AXIOM_API_URL,
    waitUntil,
    request: {
      method: c.req.method,
      path: url.pathname,
      cfRay: c.req.header("cf-ray"),
      userAgent: c.req.header("user-agent"),
      ip: c.req.header("CF-Connecting-IP"),
    },
    environment: appEnv,
  }).traceId(traceId)
  const rootSpan = logger.startSpan(`${c.req.method} ${url.pathname}`, {
    "http.method": c.req.method,
    "http.url": url.href,
    "http.target": url.pathname,
    "http.cf_ray": c.req.header("cf-ray"),
    "http.user_agent": c.req.header("user-agent"),
    "http.ip": c.req.header("CF-Connecting-IP"),
  })
  const requestContext = createRequestContext({
    request: c.req.raw,
    env,
    logger,
    traceId,
    waitUntil,
    clock: { now: () => Date.now() },
  })
  const data: ApiContextData = { logger, traceId, requestContext }
  if (c.req.header("Cookie")?.includes("__session=") && env.DB) {
    data.sessionUser = getSessionUser(c.req.raw, { DB: env.DB }).catch(() => null)
  }
  c.set("data", data)
  c.set("requestContext", requestContext)
  c.set("logger", logger)
  c.set("user", null)
  c.set("requestStart", startedAt)
  c.set("rootSpan", rootSpan)
  logger.info("request started", { path: url.pathname, method: c.req.method })

  await next()

  const response = c.res
  const durationMs = Date.now() - startedAt
  logger.info("request completed", { statusCode: response.status, durationMs })
  logger.endSpan(response.status >= 400 ? "error" : "ok", {
    "http.status_code": response.status,
    "http.duration_ms": durationMs,
  })
  c.res = withTraceHeaders(response, traceId, rootSpan, durationMs)
}

export function traceResponse(c: Context<ApiHonoEnv>, response: Response): Response {
  const data = c.get("data")
  const traceId = data.traceId ?? ""
  const rootSpan = c.get("rootSpan")
  const startedAt = c.get("requestStart")
  if (!traceId || !rootSpan || startedAt === undefined) return response
  return withTraceHeaders(response, traceId, rootSpan, Date.now() - startedAt)
}
