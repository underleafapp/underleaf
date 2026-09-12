import { handleCheckout } from "../payments/create-checkout"
import { handlePortal } from "../payments/portal"
import { handleSubscription } from "../payments/subscription"
import * as webhook from "../payments/webhook"
import { createRouter, honoHandler, registerRoute, withDatabase } from "./route"

export const paymentsRouter = createRouter()

const subscription = withDatabase<Parameters<typeof handleSubscription>[1]>(
  ({ request, env, sessionUser }) => handleSubscription(request, env, sessionUser),
)

const checkoutHandler = withDatabase<Parameters<typeof handleCheckout>[1]>(
  ({ request, env, sessionUser, logger }) => handleCheckout(request, env, sessionUser, logger),
)

const portalHandler = withDatabase<Parameters<typeof handlePortal>[1]>(
  ({ request, env, sessionUser, logger }) => handlePortal(request, env, sessionUser, logger),
)

registerRoute(paymentsRouter, "/payments/create-checkout", { POST: checkoutHandler })
registerRoute(paymentsRouter, "/payments/portal", { POST: portalHandler })
registerRoute(paymentsRouter, "/payments/subscription", { GET: subscription })
registerRoute(paymentsRouter, "/payments/webhook", { POST: honoHandler(webhook.onRequestPost) })
