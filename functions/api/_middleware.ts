import { handleMiddleware } from "hono/cloudflare-pages"
import { app } from "./[[route]]"

// Pages executes _middleware before sibling function files. Dispatching from
// here makes Hono authoritative while the small existing handlers remain as
// compatibility adapters behind its route table.
export const onRequest = handleMiddleware(async (c) => {
  return await app.fetch(c.req.raw, c.env, c.executionCtx)
})
