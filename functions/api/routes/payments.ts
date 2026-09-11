import * as checkout from "../payments/create-checkout"
import * as portal from "../payments/portal"
import * as subscription from "../payments/subscription"
import * as webhook from "../payments/webhook"
import { createRouter, honoHandler, registerRoute } from "./route"

export const paymentsRouter = createRouter()

registerRoute(paymentsRouter, "/payments/create-checkout", { POST: honoHandler(checkout.onRequestPost) })
registerRoute(paymentsRouter, "/payments/portal", { POST: honoHandler(portal.onRequestPost) })
registerRoute(paymentsRouter, "/payments/subscription", { GET: honoHandler(subscription.onRequestGet) })
registerRoute(paymentsRouter, "/payments/webhook", { POST: honoHandler(webhook.onRequestPost) })

