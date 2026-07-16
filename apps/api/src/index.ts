import { existsSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { Hono } from "hono"
import { cors } from "hono/cors"
import { compileRoute } from "./routes/compile.js"
import "./queue/worker.js"

for (const dir of ["/usr/local/texlive", "/Library/TeX"]) {
  if (!existsSync(dir)) continue
  for (const sub of readdirSync(dir)) {
    const bin = join(dir, sub, "bin/universal-darwin")
    if (existsSync(bin)) {
      process.env.PATH = `${bin}:${process.env.PATH}`
      console.log(`texlive found: ${bin}`)
    }
  }
}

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
