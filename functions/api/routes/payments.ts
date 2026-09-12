import { handleCheckout } from "../payments/create-checkout"
import { handlePortal } from "../payments/portal"
import { handleSubscription } from "../payments/subscription"
import * as webhook from "../payments/webhook"
import { createRouter, honoHandler, registerRoute } from "./route"
import type { ApiHandler } from "../types/hono"
import { problem } from "../utils/response"

export const paymentsRouter = createRouter()

const subscription: ApiHandler = (c) => {
  if (!c.env.DB) return problem("Database unavailable", 503, "DATABASE_UNAVAILABLE")
  const user = c.get("user")
  return handleSubscription(c.req.raw, c.env as Parameters<typeof handleSubscription>[1], user ? { user } : null)
}

const checkoutHandler: ApiHandler = (c) => {
  if (!c.env.DB) return problem("Database unavailable", 503, "DATABASE_UNAVAILABLE")
  const user = c.get("user")
  return handleCheckout(
    c.req.raw,
    c.env as Parameters<typeof handleCheckout>[1],
    user ? { user } : null,
    c.get("logger"),
  )
}

const portalHandler: ApiHandler = (c) => {
  if (!c.env.DB) return problem("Database unavailable", 503, "DATABASE_UNAVAILABLE")
  const user = c.get("user")
  return handlePortal(
    c.req.raw,
    c.env as Parameters<typeof handlePortal>[1],
    user ? { user } : null,
    c.get("logger"),
  )
}

registerRoute(paymentsRouter, "/payments/create-checkout", { POST: checkoutHandler })
registerRoute(paymentsRouter, "/payments/portal", { POST: portalHandler })
registerRoute(paymentsRouter, "/payments/subscription", { GET: subscription })
registerRoute(paymentsRouter, "/payments/webhook", { POST: honoHandler(webhook.onRequestPost) })
