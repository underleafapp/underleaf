import { Hono, type Hono as HonoType } from "hono"
import { methodNotAllowed } from "../utils/response"
import type { ApiBindings, ApiHonoEnv, ApiHandler, ApiRouter, PagesRouteHandler } from "../types/hono"

type RouteMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE"

export type PageRouteDefinition = Partial<Record<RouteMethod, ApiHandler>>

/**
 * Run an existing Pages handler at the Hono edge.
 *
 * Endpoint modules retain their direct `onRequest*` exports for focused
 * contract tests and for a safe rollback. Production dispatch is explicit and
 * Hono-native: the adapter is created once per route registration, not by a
 * reflective module/method mount table.
 */
export function honoHandler<Env extends object, Params extends string = string>(
  handler: PagesRouteHandler<Env, Params>,
): ApiHandler {
  return async (c) => {
    let waitUntil: (promise: Promise<unknown>) => void = (promise) => { void promise }
    try {
      const executionContext = c.executionCtx
      if (executionContext?.waitUntil) {
        waitUntil = (promise) => executionContext.waitUntil(promise)
      }
    } catch {
      // Hono's in-memory test client has no execution context.
    }

    const next = async () => c.notFound()
    const params = c.req.param() as Record<string, string | string[]>
    return handler({
      request: c.req.raw as Parameters<PagesRouteHandler<Env, Params>>[0]["request"],
      functionPath: c.req.path,
      waitUntil,
      passThroughOnException: () => undefined,
      next,
      env: c.env as Env & { ASSETS: { fetch: typeof fetch } },
      params: params as Parameters<PagesRouteHandler<Env, Params>>[0]["params"],
      data: c.get("data"),
    })
  }
}

/**
 * Register a route with an explicit method set and one shared 405 fallback.
 * Keeping the Allow value beside the route makes unsupported methods
 * deterministic without repeating catchalls inside endpoint files.
 */
export function registerRoute(
  router: HonoType<ApiHonoEnv>,
  path: string,
  handlers: PageRouteDefinition,
): void {
  const methods = (Object.keys(handlers) as RouteMethod[]).filter((method) => Boolean(handlers[method]))
  for (const method of methods) {
    const handler = handlers[method]
    if (handler) router.on(method, path, handler)
  }
  const allow = methods.join(", ")
  router.all(path, () => methodNotAllowed(allow))
}

/** A typed alias for subrouters, useful to prevent accidental broad contexts. */
export function createRouter(): ApiRouter {
  // Hono's constructor has no runtime dependency on the binding shape. The
  // helper exists so route modules share one context contract.
  return new Hono<ApiHonoEnv>()
}

export type { ApiBindings }
