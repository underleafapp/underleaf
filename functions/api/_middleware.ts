import { Logger } from "./utils/logger"
import { getSessionUser } from "./utils/auth"
import { generateTraceId, parseTraceparent, formatTraceparent } from "./utils/trace"

export async function onRequest(context: {
  request: Request
  env: Record<string, unknown>
  data: Record<string, unknown>
  waitUntil: (promise: Promise<unknown>) => void
  next: () => Promise<Response>
}) {
  const start = Date.now()
  const url = new URL(context.request.url)

  const incomingTraceparent = context.request.headers.get("traceparent")
  const parsed = parseTraceparent(incomingTraceparent)
  const traceId = parsed?.traceId || generateTraceId()

  const appEnv = (context.env.APP_ENV as string) || "development"
  const baseDataset = (context.env.AXIOM_DATASET as string) || "underleaf-logs"
  const dataset = appEnv === "production" || appEnv === "development" ? baseDataset : `${baseDataset}-${appEnv}`

  const logger = new Logger({
    dataset,
    token: context.env.AXIOM_API_TOKEN as string | undefined,
    apiUrl: context.env.AXIOM_API_URL as string | undefined,
    waitUntil: context.waitUntil,
    request: {
      method: context.request.method,
      path: url.pathname,
      cfRay: context.request.headers.get("cf-ray") ?? undefined,
      userAgent: context.request.headers.get("user-agent") ?? undefined,
      ip: context.request.headers.get("CF-Connecting-IP") ?? undefined,
    },
    environment: appEnv,
  })
  logger.traceId(traceId)

  const rootSpan = logger.startSpan(`${context.request.method} ${url.pathname}`, {
    "http.method": context.request.method,
    "http.url": url.href,
    "http.target": url.pathname,
    "http.cf_ray": context.request.headers.get("cf-ray") ?? undefined,
    "http.user_agent": context.request.headers.get("user-agent") ?? undefined,
    "http.ip": context.request.headers.get("CF-Connecting-IP") ?? undefined,
  })

  context.data.logger = logger
  context.data.traceId = traceId
  // Authentication is shared by handlers through context.data. Avoid even
  // starting the D1 query for anonymous/public requests with no session.
  if (context.request.headers.get("Cookie")?.includes("__session=")) {
    context.data.sessionUser = getSessionUser(context.request, { DB: context.env.DB as D1Database }).catch(() => null)
  }

  logger.info("request started", {
    path: url.pathname,
    method: context.request.method,
  })

  let response: Response
  try {
    response = await context.next()
  } catch (err) {
    logger.error("request error", {
      error: err,
      durationMs: Date.now() - start,
    })
    logger.endSpan("error", { error: err, "http.duration_ms": Date.now() - start })
    throw err
  }

  const durationMs = Date.now() - start
  logger.info("request completed", {
    statusCode: response.status,
    durationMs,
  })

  logger.endSpan(response.status >= 400 ? "error" : "ok", {
    "http.status_code": response.status,
    "http.duration_ms": durationMs,
  })

  const newHeaders = new Headers(response.headers)
  newHeaders.set("x-trace-id", traceId)
  newHeaders.set("traceparent", formatTraceparent(traceId, rootSpan.spanId))
  newHeaders.set("Server-Timing", `total;dur=${durationMs}`)

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers: newHeaders,
  })
}
