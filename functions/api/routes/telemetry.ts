import { health, log, logError, logVital, usageHistory } from "../telemetry/handlers"
import { createRouter, registerRoute } from "./route"

export const telemetryRouter = createRouter()

// Telemetry is the reference native Hono family. Handlers receive the typed
// RequestContext installed by middleware and never cross the Pages adapter.
registerRoute(telemetryRouter, "/health", { GET: health })
registerRoute(telemetryRouter, "/log", { POST: log })
registerRoute(telemetryRouter, "/log-error", { POST: logError })
registerRoute(telemetryRouter, "/log-vitals", { POST: logVital })
registerRoute(telemetryRouter, "/usage/history", { GET: usageHistory })
