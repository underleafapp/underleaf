import { Hono } from "hono"
import { cors } from "hono/cors"
import { compileRoute } from "./routes/compile.js"
import "./queue/worker.js"

const app = new Hono()

app.use("/*", cors())

app.route("/api", compileRoute)

app.get("/health", (c) => c.json({ status: "ok" }))

const port = parseInt(process.env.PORT || "3001")

console.log(`talex api running on http://localhost:${port}`)

Bun.serve({
  port,
  fetch: app.fetch,
})
