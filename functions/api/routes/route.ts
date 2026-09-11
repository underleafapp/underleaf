import { Hono, type Hono as HonoType } from "hono"
import { methodNotAllowed } from "../utils/response"
import type { ApiBindings, ApiHonoEnv, ApiHandler, ApiRouter, PagesRouteHandler } from "../types/hono"

type RouteMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE"

export type PageRouteDefinition = Partial<Record<RouteMethod, ApiHandler>>

interface RouteRegistration {
  path: string
  methods: RouteMethod[]
}

const routeRegistrations: RouteRegistration[] = []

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

/** Register a route with an explicit method set for root metadata discovery. */
export function registerRoute(
  router: HonoType<ApiHonoEnv>,
  path: string,
  handlers: PageRouteDefinition,
): void {
  const methods = (Object.keys(handlers) as RouteMethod[]).filter((method) => Boolean(handlers[method]))
  routeRegistrations.push({ path, methods })
  for (const method of methods) {
    const handler = handlers[method]
    if (handler) router.on(method, path, handler)
  }
}

function normalizedSegments(path: string): string[] {
  const normalized = path.replace(/\/+/g, "/").replace(/\/$/, "") || "/"
  return normalized === "/" ? [] : normalized.split("/").filter(Boolean)
}

function routePathMatches(pattern: string, path: string): boolean {
  const patternSegments = normalizedSegments(pattern)
  const pathSegments = normalizedSegments(path)
  if (patternSegments.length !== pathSegments.length) return false
  return patternSegments.every((segment, index) => {
    return segment.startsWith(":") || segment === "*" || segment === pathSegments[index]
  })
}

function allowedMethods(path: string, prefix: string): RouteMethod[] {
  const matches = routeRegistrations
    .filter(({ path: routePath }) => routePathMatches(`${prefix}${routePath}`, path))
    .map((registration) => ({
      ...registration,
      specificity: normalizedSegments(registration.path).filter(
        (segment) => !segment.startsWith(":") && segment !== "*",
      ).length,
    }))
  const highestSpecificity = Math.max(-1, ...matches.map(({ specificity }) => specificity))
  return [
    ...new Set(
      matches
        .filter(({ specificity }) => specificity === highestSpecificity)
        .flatMap(({ methods }) => methods),
    ),
  ]
}

/**
 * Install the one root fallback for unsupported methods. Hono's router only
 * matches the requested method, so the fallback consults the registration
 * metadata to distinguish a known path (405 + Allow) from a true 404 while
 * preserving static-before-dynamic route precedence.
 */
export function methodNotAllowedHandler(prefix = "/api"): ApiHandler {
  return async (c, next) => {
    const methods = allowedMethods(c.req.path, prefix)
    if (methods.some((method) => method === c.req.method)) {
      await next()
      return
    }
    if (methods.length > 0) return methodNotAllowed(methods.join(", "))
    // Keep this fallback composable for characterization tests and legacy
    // mounts that register an additional route after the root is assembled.
    await next()
  }
}

/** A typed alias for subrouters, useful to prevent accidental broad contexts. */
export function createRouter(): ApiRouter {
  // Hono's constructor has no runtime dependency on the binding shape. The
  // helper exists so route modules share one context contract.
  return new Hono<ApiHonoEnv>()
}

export type { ApiBindings }
