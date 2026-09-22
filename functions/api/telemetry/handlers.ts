import type { Context } from "hono"
import { z } from "zod"
import { readWorkerConfig } from "../runtime-config"
import { getRequestContext, type ApiRequestContext } from "../types/context"
import type { ApiBindings, ApiHonoEnv } from "../types/hono"
import { isRateLimited } from "../utils/rate-limit"
import { json, problem } from "../utils/response"
import type { Logger } from "../utils/logger"
import { MAX_LOG_BODY, MAX_LOG_CONTEXT, MAX_LOG_EVENTS, MAX_LOG_MESSAGE, readJsonBody, serializedSize, truncate } from "../utils/limits"
import { buildDailyUsageHistory, readEntitlementUsage, type UsageHistoryRow } from "../usage/read-model"
import { listTokenUsage } from "../usage/repository"
import { clientErrorBodySchema, clientLogBodySchema, webVitalBodySchema, type ClientErrorBody, type ClientLogBody, type WebVitalBody } from "./schemas"

type ApiContext = Context<ApiHonoEnv>

function contextFor(c: ApiContext): ApiRequestContext<ApiBindings> {
  const installed = getRequestContext({ data: c.get("data") }) as ApiRequestContext<ApiBindings> | undefined
  return installed ?? {
    request: c.req.raw,
    env: c.env,
    logger: c.get("logger"),
    traceId: c.get("data")?.traceId,
    clock: { now: () => Date.now() },
    waitUntil: (promise) => { void promise },
    principal: c.get("user"),
  }
}

function sanitizedContext(value: unknown): Record<string, unknown> | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined
  const output: Record<string, unknown> = {}
  for (const [key, entry] of Object.entries(value)) {
    const sanitized = typeof entry === "string" ? truncate(entry, 1_000) : entry
    output[key] = sanitized
    if (serializedSize(output) <= MAX_LOG_CONTEXT) continue
    delete output[key]
    break
  }
  return output
}

function writeClientLog(logger: Logger, event: ClientLogBody["events"][number], attrs: Record<string, unknown>): void {
  const message = truncate(event.message, MAX_LOG_MESSAGE)
  if (event.level === "error") {
    logger.error(message, attrs)
  } else if (event.level === "warn") {
    logger.warn(message, attrs)
  } else {
    logger.info(message, attrs)
  }
}

function utcDateKey(timestamp: number): string {
  return new Date(timestamp).toISOString().slice(0, 10)
}

async function parseBody<T>(c: ApiContext, schema: z.ZodType<T>): Promise<T | Response> {
  const result = await readJsonBody(c.req.raw, MAX_LOG_BODY)
  if (!result.ok) return result.response
  const parsed = schema.safeParse(result.body)
  return parsed.success ? parsed.data : problem("Invalid request body", 400, "INVALID_REQUEST", undefined, parsed.error.issues)
}

function rateLimit(c: ApiContext, context: ApiRequestContext<ApiBindings>, type: string): Promise<Response | null> {
  if (!context.env.DB) return Promise.resolve(problem("Database unavailable", 503, "DATABASE_UNAVAILABLE"))
  const ip = c.req.header("CF-Connecting-IP") ?? "unknown"
  return isRateLimited(context.env.DB, ip, 60, 60, type).then((result) => {
    if (!result.limited) return null
    return json({ error: "Rate limit exceeded", code: "RATE_LIMITED", retryAfter: result.retryAfter }, 429, {
      "Retry-After": String(result.retryAfter ?? 60),
    })
  })
}

export function health(c: ApiContext): Response {
  const config = readWorkerConfig({ APP_ENV: c.env.APP_ENV, FRONTEND_URL: c.env.FRONTEND_URL })
  return json({
    status: "ok",
    name: "underleaf",
    version: "1.0.0",
    timestamp: new Date().toISOString(),
    environment: config.environment,
    uptime: performance.now(),
  }, 200, { "Cache-Control": "no-store" })
}

export async function log(c: ApiContext): Promise<Response> {
  const context = contextFor(c)
  const limited = await rateLimit(c, context, "log")
  if (limited) return limited
  const body = await parseBody(c, clientLogBodySchema)
  if (body instanceof Response) return body
  for (const event of body.events.slice(0, MAX_LOG_EVENTS)) {
    writeClientLog(context.logger, event, {
      clientTimestamp: event.timestamp,
      clientUrl: truncate(event.url, 1_000),
      clientUserAgent: truncate(event.userAgent, 1_000),
      clientTraceId: truncate(body.traceId, 200),
      clientEnvironment: truncate(body.environment, 100),
      ...sanitizedContext(event.context),
    })
  }
  return json({ ok: true })
}

export async function logError(c: ApiContext): Promise<Response> {
  const context = contextFor(c)
  const limited = await rateLimit(c, context, "log")
  if (limited) return limited
  const body = await parseBody(c, clientErrorBodySchema)
  if (body instanceof Response) return body
  const value: ClientErrorBody = body
  const ip = c.req.header("CF-Connecting-IP") ?? "unknown"
  context.logger.error(truncate(value.message, MAX_LOG_MESSAGE), {
    name: truncate(value.name, 200), stack: truncate(value.stack, MAX_LOG_MESSAGE), cause: truncate(value.cause, MAX_LOG_MESSAGE),
    componentStack: truncate(value.componentStack, MAX_LOG_MESSAGE), url: truncate(value.url, 1_000), userAgent: truncate(value.userAgent, 1_000),
    clientTimestamp: value.timestamp, clientTraceId: truncate(value.traceId, 200), ip: ip === "unknown" ? undefined : ip,
    cfRay: c.req.header("cf-ray") ?? undefined,
  })
  return json({ ok: true })
}

export async function logVital(c: ApiContext): Promise<Response> {
  const context = contextFor(c)
  const limited = await rateLimit(c, context, "log")
  if (limited) return limited
  const body = await parseBody(c, webVitalBodySchema)
  if (body instanceof Response) return body
  const value: WebVitalBody = body
  context.logger.info("web-vital", {
    vitalName: truncate(value.name, 200), vitalValue: value.value, vitalRating: truncate(value.rating, 20), vitalDelta: value.delta,
    vitalId: truncate(value.id, 200), vitalRoute: truncate(value.route, 80), url: truncate(value.url, 500), userAgent: truncate(value.userAgent, 500),
  })
  return json({ ok: true })
}

export async function usageHistory(c: ApiContext): Promise<Response> {
  const context = contextFor(c)
  const user = c.get("user")
  if (!user) return problem("Authentication required", 401, "AUTH_REQUIRED")
  if (!context.env.DB) return problem("Database unavailable", 503, "DATABASE_UNAVAILABLE")
  const limited = await isRateLimited(context.env.DB, user.id, 30, 60, "api")
  if (limited.limited) return json({ error: "Rate limit exceeded", code: "RATE_LIMITED", retryAfter: limited.retryAfter }, 429, { "Retry-After": String(limited.retryAfter ?? 60) })
  const since = utcDateKey(context.clock.now() - 29 * 24 * 60 * 60 * 1_000)
  const rows = await listTokenUsage(context.env.DB, since)
  const history = buildDailyUsageHistory(rows, user.id)
  const entitlement = await readEntitlementUsage({ DB: context.env.DB }, user.id, user.plan)
  return json({ history, today: entitlement.today })
}
