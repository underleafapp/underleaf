// Films each stageshow scene (stage/scenes) frame by frame into a transparent
// PNG sequence for the Remotion composition: public/clips/<scene>/0000.png...
//
//   node scripts/record.mjs [scene ...]
//
// The page installs stageshow's virtual clock (?record); this steps it one
// video frame at a time, so every frame is deterministic and on the 30 fps grid.
import { createRequire } from "node:module"
import { mkdir, rm, readFile } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import path from "node:path"
import { createServer } from "vite"

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const config = JSON.parse(await readFile(path.join(root, "scenes.json"), "utf8"))
const require = createRequire(import.meta.url)
let chromium
try {
  ;({ chromium } = require("playwright"))
} catch {
  ;({ chromium } = require("playwright-core"))
}

const wanted = process.argv.slice(2)
const names = wanted.length ? wanted : Object.keys(config.scenes)

const server = await createServer({ configFile: path.join(root, "stage/vite.config.ts"), server: { port: 5199, strictPort: false }, logLevel: "error" })
await server.listen()
const url = server.resolvedUrls.local[0]
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {})

for (const name of names) {
  const seconds = config.scenes[name]
  const frames = Math.round(seconds * config.fps)
  const out = path.join(root, "public/clips", name)
  await rm(out, { recursive: true, force: true })
  await mkdir(out, { recursive: true })
  const page = await browser.newPage({ viewport: { width: 440, height: 660 }, deviceScaleFactor: config.scale })
  page.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") console.log(`[${name}] ${m.type()}: ${m.text()}`) })
  page.on("pageerror", (e) => console.log(`[${name}] pageerror: ${e.message}`))
  await page.goto(`${url}?scene=${name}&record`)
  // Poll from here: the page's own timers and animation frames are virtual
  // (they only move when stepped), so in-page waits would never fire.
  for (let t = 0; !(await page.evaluate(() => window.__promoReady === true)); t += 1) {
    if (t > 600) throw new Error(`${name}: scene never mounted`)
    await new Promise((r) => setTimeout(r, 100))
  }
  await page.evaluate(() => window.__stageshow.clock.settle())
  for (let i = 0; i < frames; i += 1) {
    await page.screenshot({ path: path.join(out, `${String(i).padStart(4, "0")}.png`), omitBackground: true })
    await page.evaluate(() => window.__stageshow.clock.step(1))
  }
  await page.close()
  console.log(`${name}: ${frames} frames`)
}

await browser.close()
await server.close()
