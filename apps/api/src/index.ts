import { serve } from "@hono/node-server"
import { Hono } from "hono"
import { cors } from "hono/cors"
import { compileRoute } from "./routes/compile.js"

const app = new Hono()

app.use("/*", cors())

app.route("/api", compileRoute)

app.get("/health", (c) => c.json({ status: "ok" }))

serve(
  {
    fetch: app.fetch,
    port: 3001,
  },
  (info) => {
    console.log(`talex api running on http://localhost:${info.port}`)
  }
)
