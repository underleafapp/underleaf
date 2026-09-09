/**
 * Canonical Cloudflare Pages API entrypoint.
 *
 * The individual endpoint modules remain intentionally small and are mounted
 * here through a compatibility adapter while the application moves from the
 * Pages per-file convention to Hono. This keeps the public API (including
 * dynamic params and the Pages event context used by existing helpers) stable
 * during the migration. New routes should be added to this table rather than
 * as another Pages function.
 */
import { Hono } from "hono"
import { handle, type EventContext } from "hono/cloudflare-pages"
import { Logger } from "./utils/logger"
import { getSessionUser } from "./utils/auth"
import { generateTraceId, parseTraceparent, formatTraceparent } from "./utils/trace"

import * as adminCleanup from "./admin/cleanup-draft-versions"
import * as adminMigrate from "./admin/migrate-v2-content"
import * as adminReindex from "./admin/reindex-v2"
import * as agent from "./agent/index"
import * as agentTurnCancel from "./agent/[sessionId]/turns/[turnId]/cancel"
import * as agentTurnSteer from "./agent/[sessionId]/turns/[turnId]/steer"
import * as authCallback from "./auth/callback"
import * as authDelete from "./auth/delete-account"
import * as authDesktopExchange from "./auth/desktop-exchange"
import * as authGoogle from "./auth/google"
import * as authMe from "./auth/me"
import * as authOnboarding from "./auth/onboarding-complete"
import * as authSignout from "./auth/signout"
import * as draft from "./drafts/[id]"
import * as draftMetadata from "./drafts/metadata"
import * as draftSnapshots from "./drafts/[id]/snapshots/index"
import * as drafts from "./drafts/index"
import * as draftMove from "./drafts/move"
import * as docx from "./exports/docx"
import * as fixWithAi from "./fix-with-ai"
import * as folder from "./folders/[id]"
import * as folders from "./folders/index"
import * as health from "./health"
import * as inlineAi from "./inline-ai"
import * as log from "./log"
import * as logError from "./log-error"
import * as logVitals from "./log-vitals"
import * as ocr from "./ocr"
import * as checkout from "./payments/create-checkout"
import * as portal from "./payments/portal"
import * as subscription from "./payments/subscription"
import * as webhook from "./payments/webhook"
import * as session from "./sessions/[id]"
import * as sessionQueue from "./sessions/[id]/queue/index"
import * as sessionQueueItem from "./sessions/[id]/queue/[submissionId]"
import * as sessionQueueReorder from "./sessions/[id]/queue/reorder"
import * as sessionTurn from "./sessions/[id]/turns/[turnId]"
import * as sessions from "./sessions/index"
import * as sessionsMigrate from "./sessions/migrate"
import * as template from "./templates/[id]"
import * as templates from "./templates/index"
import * as marketplaceTemplate from "./templates/marketplace/[id]/index"
import * as marketplaceTemplates from "./templates/marketplace/index"
import * as marketplaceUpvote from "./templates/marketplace/[id]/upvote"
import * as title from "./title"
import * as upload from "./uploads/[key]"
import * as usageHistory from "./usage/history"

type Bindings = Record<string, unknown>
type LegacyContext = EventContext<Bindings> & { data: Record<string, unknown> }
type LegacyHandler = (context: LegacyContext) => Response | Promise<Response>
type LegacyModule = Record<string, unknown>

interface Variables {
  data: Record<string, unknown>
  logger: Logger
}

type AppEnv = {
  Bindings: Bindings & { eventContext?: EventContext<Bindings> }
  Variables: Variables
}

const app = new Hono<AppEnv>({ strict: false })

function getEventContext(c: { env: AppEnv["Bindings"] }): EventContext<Bindings> | undefined {
  return c.env.eventContext
}

function adapt(handler: LegacyHandler): (c: any) => Promise<Response> {
  return async (c: any) => {
    const eventContext = getEventContext(c)
    const env = c.env as AppEnv["Bindings"]
    const data = c.get("data") as Record<string, unknown>
    const waitUntil = eventContext?.waitUntil ?? ((promise: Promise<unknown>) => { void promise })
    const next = eventContext?.next ?? (async () => new Response("Not Found", { status: 404 }))
    const params = c.req.param() as Record<string, string>
    return await handler({
      request: c.req.raw,
      functionPath: eventContext?.functionPath ?? c.req.path,
      waitUntil,
      passThroughOnException: eventContext?.passThroughOnException ?? (() => undefined),
      props: eventContext?.props,
      next,
      env: env as unknown as LegacyContext["env"],
      params,
      data,
    })
  }
}

function moduleHandler(module: LegacyModule, method: string): LegacyHandler | undefined {
  const handler = module[`onRequest${method}`] ?? module.onRequest
  return typeof handler === "function" ? handler as LegacyHandler : undefined
}

function mount(path: string, module: LegacyModule, methods?: string[]): void {
  const selected = methods ?? ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]
  for (const method of selected) {
    const handler = moduleHandler(module, method[0] + method.slice(1).toLowerCase())
    if (!handler) continue
    app.on(method, path, adapt(handler))
  }

  // Pages returns a method error when a function file exists but does not
  // export a handler for the requested verb. Keep that behavior instead of
  // allowing Hono's global 404 to hide a route typo.
  app.all(path, async (c) => {
    const response = new Response("Method Not Allowed", { status: 405 })
    c.res = response
  })
}

// Request observability and session lookup are shared by every mounted route,
// matching the old functions/api/_middleware.ts contract exactly.
app.use("*", async (c, next) => {
  const start = Date.now()
  const url = new URL(c.req.url)
  const incomingTraceparent = c.req.header("traceparent")
  const parsed = parseTraceparent(incomingTraceparent ?? null)
  const env = c.env as AppEnv["Bindings"]
  const eventContext = getEventContext(c)
  const inheritedData = eventContext?.data as Record<string, unknown> | undefined
  const inheritedTraceId = typeof inheritedData?.traceId === "string" ? inheritedData.traceId : undefined
  const traceId = inheritedTraceId || parsed?.traceId || generateTraceId()
  const appEnv = typeof env.APP_ENV === "string" ? env.APP_ENV : "development"
  const baseDataset = typeof env.AXIOM_DATASET === "string" ? env.AXIOM_DATASET : "underleaf-logs"
  const dataset = appEnv === "production" || appEnv === "development" ? baseDataset : `${baseDataset}-${appEnv}`
  const inheritedLogger = inheritedData?.logger
  const logger = inheritedLogger && typeof inheritedLogger === "object"
    ? inheritedLogger as Logger
    : new Logger({
      dataset,
      token: typeof env.AXIOM_API_TOKEN === "string" ? env.AXIOM_API_TOKEN : undefined,
      apiUrl: typeof env.AXIOM_API_URL === "string" ? env.AXIOM_API_URL : undefined,
      waitUntil: eventContext?.waitUntil ?? ((promise: Promise<unknown>) => { void promise }),
      request: {
        method: c.req.method,
        path: url.pathname,
        cfRay: c.req.header("cf-ray"),
        userAgent: c.req.header("user-agent"),
        ip: c.req.header("CF-Connecting-IP"),
      },
      environment: appEnv,
    })
  logger.traceId(traceId)
  const rootSpan = logger.startSpan(`${c.req.method} ${url.pathname}`, {
    "http.method": c.req.method,
    "http.url": url.href,
    "http.target": url.pathname,
    "http.cf_ray": c.req.header("cf-ray"),
    "http.user_agent": c.req.header("user-agent"),
    "http.ip": c.req.header("CF-Connecting-IP"),
  })
  const data: Record<string, unknown> = inheritedData ?? { logger, traceId }
  data.logger = logger
  data.traceId = traceId
  c.set("data", data)
  c.set("logger", logger)

  // Authentication is shared by handlers through context.data. Avoid even
  // starting the D1 query for anonymous/public requests with no session.
  if (c.req.header("Cookie")?.includes("__session=")) {
    data.sessionUser = getSessionUser(c.req.raw, { DB: env.DB as D1Database }).catch(() => null)
  }
  logger.info("request started", { path: url.pathname, method: c.req.method })

  try {
    await next()
  } catch (err) {
    logger.error("request error", { error: err, durationMs: Date.now() - start })
    logger.endSpan("error", { error: err, "http.duration_ms": Date.now() - start })
    throw err
  }

  const response = c.res
  const durationMs = Date.now() - start
  logger.info("request completed", { statusCode: response.status, durationMs })
  logger.endSpan(response.status >= 400 ? "error" : "ok", {
    "http.status_code": response.status,
    "http.duration_ms": durationMs,
  })
  const headers = new Headers(response.headers)
  headers.set("x-trace-id", traceId)
  headers.set("traceparent", formatTraceparent(traceId, rootSpan.spanId))
  headers.set("Server-Timing", `total;dur=${durationMs}`)
  c.res = new Response(response.body, { status: response.status, statusText: response.statusText, headers })
})

// Static routes are registered before parameter routes, including metadata
// before /drafts/:id, so the Hono router cannot interpret "metadata" as an ID.
mount("/api/health", health)
mount("/api/agent/:sessionId/turns/:turnId/cancel", agentTurnCancel, ["POST", "OPTIONS"])
mount("/api/agent/:sessionId/turns/:turnId/steer", agentTurnSteer, ["POST", "OPTIONS"])
mount("/api/agent", agent, ["POST", "OPTIONS"])
mount("/api/auth/callback", authCallback, ["GET"])
mount("/api/auth/delete-account", authDelete, ["POST", "OPTIONS"])
mount("/api/auth/desktop-exchange", authDesktopExchange, ["POST", "OPTIONS"])
mount("/api/auth/google", authGoogle, ["GET"])
mount("/api/auth/me", authMe, ["GET"])
mount("/api/auth/onboarding-complete", authOnboarding, ["POST", "OPTIONS"])
mount("/api/auth/signout", authSignout, ["POST", "OPTIONS"])
mount("/api/drafts/metadata", draftMetadata, ["PATCH", "OPTIONS"])
mount("/api/drafts/move", draftMove, ["POST", "OPTIONS"])
mount("/api/drafts", drafts, ["GET", "DELETE", "OPTIONS"])
mount("/api/drafts/:id/snapshots", draftSnapshots, ["GET", "POST", "DELETE", "OPTIONS"])
mount("/api/drafts/:id", draft, ["GET", "PUT", "DELETE", "OPTIONS"])
mount("/api/exports/docx", docx, ["POST", "OPTIONS"])
mount("/api/folders", folders, ["GET", "POST", "OPTIONS"])
mount("/api/folders/:id", folder, ["GET", "PUT", "DELETE", "OPTIONS"])
mount("/api/fix-with-ai", fixWithAi)
mount("/api/inline-ai", inlineAi)
mount("/api/log", log)
mount("/api/log-error", logError)
mount("/api/log-vitals", logVitals)
mount("/api/ocr", ocr)
mount("/api/payments/create-checkout", checkout, ["POST", "OPTIONS"])
mount("/api/payments/portal", portal, ["POST", "OPTIONS"])
mount("/api/payments/subscription", subscription, ["GET", "OPTIONS"])
mount("/api/payments/webhook", webhook, ["POST"])
mount("/api/sessions/migrate", sessionsMigrate, ["POST"])
mount("/api/sessions/:id/queue/reorder", sessionQueueReorder, ["POST", "OPTIONS"])
mount("/api/sessions/:id/queue/:submissionId", sessionQueueItem, ["PATCH", "DELETE", "POST", "OPTIONS"])
mount("/api/sessions/:id/queue", sessionQueue, ["GET", "POST", "OPTIONS"])
mount("/api/sessions/:id/turns/:turnId", sessionTurn, ["GET", "POST", "OPTIONS"])
mount("/api/sessions/:id", session, ["GET", "DELETE", "PATCH", "OPTIONS"])
mount("/api/sessions", sessions, ["GET", "OPTIONS"])
mount("/api/templates/marketplace/:id/upvote", marketplaceUpvote, ["POST", "OPTIONS"])
mount("/api/templates/marketplace/:id", marketplaceTemplate, ["GET", "PUT", "DELETE", "OPTIONS"])
mount("/api/templates/marketplace", marketplaceTemplates, ["GET", "POST", "OPTIONS"])
mount("/api/templates/:id", template, ["DELETE", "OPTIONS"])
mount("/api/templates", templates, ["GET", "POST", "OPTIONS"])
mount("/api/title", title)
mount("/api/uploads/:key", upload, ["GET", "PUT", "OPTIONS"])
mount("/api/usage/history", usageHistory, ["GET", "OPTIONS"])
mount("/api/admin/cleanup-draft-versions", adminCleanup, ["POST"])
mount("/api/admin/migrate-v2-content", adminMigrate, ["POST"])
mount("/api/admin/reindex-v2", adminReindex, ["POST"])

export { app }
export const onRequest = handle(app)
export default app
