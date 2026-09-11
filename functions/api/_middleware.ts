import { handleMiddleware } from "hono/cloudflare-pages"
import { app } from "./[[route]]"

// Pages executes _middleware before sibling function files. Forwarding to the
// single Hono app here keeps production and local Pages requests on the same
// route/middleware lifecycle; the catch-all export is retained for runtimes
// that invoke the sibling function directly.
export const onRequest = handleMiddleware(async (c) => {
  return await app.fetch(c.req.raw, c.env, c.executionCtx)
})
