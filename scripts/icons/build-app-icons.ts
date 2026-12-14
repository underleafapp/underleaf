/**
 * Draws the app's icons from their SVG masters with the Chromium Playwright ships:
 * `public/underleaf-app-icon-mac.svg` (light, the default) and `public/underleaf-app-icon-mac-dark.svg`
 * (the dark icon people can pick in Settings), both on Apple's icon grid (an 824 px tile on 1024).
 * Writes `apps/desktop/icons/` (PNGs, `icon.icns`, `icon.ico`, `icon-dark.png`) and the launcher's
 * `public/underleaf-app-icon{,-dark}-512.png`. Run: `bun scripts/icons/build-app-icons.ts`.
 */
import { readFile, writeFile } from "node:fs/promises"
import path from "node:path"
import { chromium } from "playwright"

const root = path.resolve(import.meta.dir, "../..")
const icons = path.join(root, "apps/desktop/icons")

const browser = await chromium.launch()
const page = await browser.newPage({ deviceScaleFactor: 1 })

async function draw(svgFile: string, size: number): Promise<Buffer> {
  const svg = (await readFile(path.join(root, svgFile), "utf8")).replace(/width="\d+" height="\d+"/, `width="${size}" height="${size}"`)
  await page.setViewportSize({ width: size, height: size })
  await page.setContent(`<html><body style="margin:0;background:transparent">${svg}</body></html>`)
  return page.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } })
}

/** An `.icns` of PNG entries (macOS 10.7 and later read PNG in every slot used here). */
function icns(entries: [type: string, png: Buffer][]): Buffer {
  const parts = entries.map(([type, png]) => {
    const head = Buffer.alloc(8)
    head.write(type, 0, "ascii")
    head.writeUInt32BE(png.length + 8, 4)
    return Buffer.concat([head, png])
  })
  const head = Buffer.alloc(8)
  head.write("icns", 0, "ascii")
  head.writeUInt32BE(8 + parts.reduce((sum, part) => sum + part.length, 0), 4)
  return Buffer.concat([head, ...parts])
}

/** An `.ico` of PNG entries (Windows Vista and later). */
function ico(entries: [size: number, png: Buffer][]): Buffer {
  const header = Buffer.alloc(6)
  header.writeUInt16LE(0, 0)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(entries.length, 4)
  let offset = 6 + 16 * entries.length
  const directory = entries.map(([size, png]) => {
    const entry = Buffer.alloc(16)
    entry.writeUInt8(size >= 256 ? 0 : size, 0)
    entry.writeUInt8(size >= 256 ? 0 : size, 1)
    entry.writeUInt16LE(1, 4)
    entry.writeUInt16LE(32, 6)
    entry.writeUInt32LE(png.length, 8)
    entry.writeUInt32LE(offset, 12)
    offset += png.length
    return entry
  })
  return Buffer.concat([header, ...directory, ...entries.map(([, png]) => png)])
}

const light = "public/underleaf-app-icon-mac.svg"
const dark = "public/underleaf-app-icon-mac-dark.svg"
const sizes = [16, 24, 32, 48, 64, 128, 256, 512, 1024]
const png = new Map<number, Buffer>()
for (const size of sizes) png.set(size, await draw(light, size))
const at = (size: number) => png.get(size)!

const files: Record<string, Buffer> = {
  "icon.png": at(512),
  "icon-dark.png": await draw(dark, 512),
  "32x32.png": at(32),
  "64x64.png": at(64),
  "128x128.png": at(128),
  "128x128@2x.png": at(256),
  "icon.icns": icns([["ic11", at(32)], ["ic12", at(64)], ["ic07", at(128)], ["ic08", at(256)], ["ic13", at(512)], ["ic09", at(512)], ["ic14", at(1024)], ["ic10", at(1024)]]),
  "icon.ico": ico([16, 24, 32, 48, 64, 128, 256].map((size) => [size, at(size)])),
}
for (const size of [30, 44, 71, 89, 107, 142, 150, 284, 310]) files[`Square${size}x${size}Logo.png`] = await draw(light, size)
files["StoreLogo.png"] = await draw(light, 50)
for (const [name, data] of Object.entries(files)) await writeFile(path.join(icons, name), data)
await writeFile(path.join(root, "public/underleaf-app-icon-512.png"), at(512))
await writeFile(path.join(root, "public/underleaf-app-icon-dark-512.png"), await draw(dark, 512))
await browser.close()
console.log(`wrote ${Object.keys(files).length} files to ${path.relative(root, icons)}`)
