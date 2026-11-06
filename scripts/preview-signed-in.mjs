#!/usr/bin/env node
/**
 * Screenshot signed-in app pages (home, trash, help, ...) without a backend.
 *
 * The home and trash pages need an account, and `bun run dev:frontend` has no
 * API behind it. This script drives Chromium against the Vite dev server and
 * answers every `/api/*` request with a fake signed-in user and a handful of
 * sample documents, so the pages render exactly as they would for a real
 * account.
 *
 *   bun run dev:frontend                         # in one terminal
 *   node scripts/preview-signed-in.mjs           # screenshots to tmp/preview
 *   node scripts/preview-signed-in.mjs /home /trash --out tmp/shots --width 390
 *   node scripts/preview-signed-in.mjs --empty   # a new account with no documents
 *   node scripts/preview-signed-in.mjs --headed  # leave a browser open to click around
 *
 * Set CHROMIUM_PATH to use a Chromium other than the one Playwright installed.
 */
import { mkdirSync } from "node:fs"
import { join } from "node:path"
import { chromium } from "playwright"

const args = process.argv.slice(2)
const flag = (name) => args.includes(name)
const option = (name, fallback) => {
  const index = args.indexOf(name)
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback
}
const optionNames = new Set(["--out", "--base", "--width", "--height"])
const paths = args.filter((arg, index) => arg.startsWith("/") && !optionNames.has(args[index - 1]))
const routes = paths.length > 0 ? paths : ["/home", "/trash", "/help", "/help/getting-started"]
const outDir = option("--out", "tmp/preview")
const base = option("--base", "http://localhost:5173")
const width = Number(option("--width", "1440"))
const height = Number(option("--height", "900"))
const empty = flag("--empty")
const headed = flag("--headed")

const now = Date.now()
const minutes = (n) => now - n * 60_000
const user = {
  id: "preview-user",
  email: "ada@example.com",
  name: "Ada Lovelace",
  avatar_url: null,
  plan: "premium",
  onboarding_completed_at: now - 86_400_000,
}

const sampleContent = (title) => [
  { id: "h1", type: "h1", children: [{ text: title }] },
  { id: "p1", type: "p", children: [{ text: "We study how structured blocks let agents produce typeset documents with fewer edits and fewer tokens than raw markup." }] },
  { id: "h2", type: "h2", children: [{ text: "Method" }] },
  { id: "p2", type: "p", children: [{ text: "Each run starts from the same brief and is scored on layout, references and figures." }] },
]

let drafts = empty ? [] : [
  { id: "d1", title: "Agent-native documents: a benchmark", updatedAt: minutes(4), nodeCount: 182, starred: true },
  { id: "d2", title: "Resume — 2026", updatedAt: minutes(55), nodeCount: 64 },
  { id: "d3", title: "Q4 product review", updatedAt: minutes(60 * 5), nodeCount: 97 },
  { id: "d4", title: "Thesis chapter 3: Typesetting at scale", updatedAt: minutes(60 * 26), nodeCount: 340 },
  { id: "d5", title: "Cover letter for Figma", updatedAt: minutes(60 * 24 * 3), nodeCount: 21 },
  { id: "d6", title: "Lecture notes — Linear algebra", updatedAt: minutes(60 * 24 * 9), nodeCount: 210 },
  { id: "d7", title: "Untitled document", updatedAt: minutes(60 * 24 * 20), nodeCount: 0 },
  { id: "t1", title: "Old draft of the proposal", updatedAt: minutes(60 * 24 * 4), nodeCount: 40, trashed: true, trashedAt: minutes(60 * 24 * 2) },
  { id: "t2", title: "Scratch", updatedAt: minutes(60 * 24 * 12), nodeCount: 3, trashed: true, trashedAt: minutes(60 * 24 * 6) },
]

const json = (route, body, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) })

async function handleApi(route) {
  const request = route.request()
  const url = new URL(request.url())
  const path = url.pathname
  const method = request.method()

  if (path === "/api/auth/me") return json(route, { user })
  if (path === "/api/drafts/shared") return json(route, { documents: [] })
  if (path === "/api/drafts" && method === "GET") {
    const trashOnly = url.searchParams.get("trash") === "only"
    const includeTrash = url.searchParams.get("includeTrash") === "true"
    const list = drafts.filter((draft) => trashOnly ? draft.trashed : includeTrash || !draft.trashed)
    return json(route, { drafts: list })
  }
  if (path.startsWith("/api/drafts") && method !== "GET") {
    const body = request.postDataJSON?.() ?? {}
    const ids = Array.isArray(body?.ids) ? body.ids : []
    if (ids.length > 0) {
      drafts = drafts.flatMap((draft) => {
        if (!ids.includes(draft.id)) return [draft]
        if (method === "DELETE") return []
        return [{
          ...draft,
          ...(body.starred === undefined ? {} : { starred: body.starred }),
          ...(body.trashed === undefined ? {} : { trashed: body.trashed, trashedAt: body.trashed ? now : null }),
        }]
      })
    }
    return json(route, { ok: true })
  }
  const single = path.match(/^\/api\/drafts\/([^/]+)$/)
  if (single) {
    const draft = drafts.find((item) => item.id === single[1])
    if (!draft) return json(route, { error: "not found" }, 404)
    return json(route, { ...draft, version: 2, schemaRevision: 2, content: draft.nodeCount ? sampleContent(draft.title) : [], publishing: {}, variables: [] })
  }
  if (path === "/api/changes") return json(route, { changes: [], nextCursor: "preview", hasMore: false, resetRequired: false })
  if (path.startsWith("/api/templates")) return json(route, { templates: [], nextCursor: null })
  if (path.startsWith("/api/usage")) return json(route, {})
  return json(route, { ok: true })
}

mkdirSync(outDir, { recursive: true })
const browser = await chromium.launch({ headless: !headed, executablePath: process.env.CHROMIUM_PATH || undefined })
const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2 })
await context.route((url) => url.pathname.startsWith("/api/"), handleApi)
const page = await context.newPage()
page.on("pageerror", (error) => console.warn(`[page error] ${error.message}`))

for (const route of routes) {
  await page.goto(base + route, { waitUntil: "networkidle" })
  // The first visit makes Vite compile the route, so wait for React to mount.
  await page.waitForFunction(() => (document.getElementById("root")?.childElementCount ?? 0) > 0, null, { timeout: 60_000 })
  await page.waitForTimeout(1_500)
  const file = join(outDir, `${route.replace(/^\//, "").replace(/\//g, "-") || "root"}${empty ? "-empty" : ""}-${width}.png`)
  await page.screenshot({ path: file })
  console.log(file)
}

if (headed) {
  console.log("Browser left open. Press Ctrl+C to quit.")
} else {
  await browser.close()
}
