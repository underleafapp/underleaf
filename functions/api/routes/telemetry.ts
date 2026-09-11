import * as health from "../health"
import * as log from "../log"
import * as logError from "../log-error"
import * as logVitals from "../log-vitals"
import * as usageHistory from "../usage/history"
import { createRouter, honoHandler, registerRoute } from "./route"

export const telemetryRouter = createRouter()

registerRoute(telemetryRouter, "/health", { GET: honoHandler(health.onRequest) })
registerRoute(telemetryRouter, "/log", { POST: honoHandler(log.onRequest) })
registerRoute(telemetryRouter, "/log-error", { POST: honoHandler(logError.onRequest) })
registerRoute(telemetryRouter, "/log-vitals", { POST: honoHandler(logVitals.onRequest) })
registerRoute(telemetryRouter, "/usage/history", { GET: honoHandler(usageHistory.onRequestGet) })

