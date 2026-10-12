/**
 * Canonical Cloudflare Pages API entrypoint.
 *
 * Hono owns the API route table and middleware lifecycle. Domain routers keep
 * the entrypoint intentionally small; endpoint files still expose their
 * direct Pages functions so focused contract tests and rollback remain safe
 * during the migration.
 */
import { Hono } from "hono"
import { handle } from "hono/cloudflare-pages"
import { agentRouter } from "./routes/agent"
import { authRouter } from "./routes/auth"
import { draftsRouter } from "./routes/drafts"
import { miscRouter } from "./routes/misc"
import { paymentsRouter } from "./routes/payments"
import { sessionsRouter } from "./routes/sessions"
import { templatesRouter } from "./routes/templates"
import { telemetryRouter } from "./routes/telemetry"
import { methodNotAllowedHandler } from "./routes/route"
import { cors } from "./middleware/cors"
import { optionalUser } from "./middleware/auth"
import { agentBearerAuth } from "./middleware/agent-bearer"
import { observability } from "./middleware/observability"
import { notFound, onError } from "./middleware/errors"
import type { ApiHonoEnv } from "./types/hono"

const app = new Hono<ApiHonoEnv>({ strict: false })

// Middleware is installed once for every API request. OPTIONS is answered by
// CORS before it reaches a domain route, while errors and 404s are normalized
// by the root handlers and retain the request trace lifecycle.
app.use("*", observability)
app.use("*", optionalUser)
app.use("*", agentBearerAuth)
app.use("*", cors)
// Hono does not dispatch a 405 when another method's dynamic route matches
// the same path. Check registration metadata before route dispatch so static
// routes continue to shadow broader dynamic patterns.
app.use("*", methodNotAllowedHandler("/api"))
app.onError(onError)
app.notFound(notFound)

app.route("/api", authRouter)
app.route("/api", draftsRouter)
app.route("/api", sessionsRouter)
app.route("/api", agentRouter)
app.route("/api", templatesRouter)
app.route("/api", paymentsRouter)
app.route("/api", telemetryRouter)
app.route("/api", miscRouter)

export { app }
export const onRequest = handle(app)
export default app
