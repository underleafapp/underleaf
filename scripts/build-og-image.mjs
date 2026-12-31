/**
 * Renders the 1200x630 Open Graph / Twitter preview card (`public/opengraph-image.png`)
 * and refreshes the 256x256 PNG favicon (`public/underleaf-icon.png`) from the current
 * `public/underleaf-app-icon.svg` master, using Electron's bundled Chromium.
 *
 * Run: `./node_modules/.bin/electron scripts/build-og-image.mjs`
 */
import { app, BrowserWindow } from "electron"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

const fontDataUrl = (rel) =>
  `data:font/woff2;base64,${readFileSync(path.join(root, rel)).toString("base64")}`

const svgDataUrl = (rel) =>
  `data:image/svg+xml;base64,${readFileSync(path.join(root, rel)).toString("base64")}`

const ebGaramond = fontDataUrl(
  "node_modules/@fontsource-variable/eb-garamond/files/eb-garamond-latin-wght-normal.woff2",
)
const ebGaramondItalic = fontDataUrl(
  "node_modules/@fontsource-variable/eb-garamond/files/eb-garamond-latin-wght-italic.woff2",
)
const geist = fontDataUrl(
  "node_modules/@fontsource-variable/geist/files/geist-latin-wght-normal.woff2",
)
const appIconSvg = readFileSync(path.join(root, "public/underleaf-app-icon.svg"), "utf8")
const appIconUrl = svgDataUrl("public/underleaf-app-icon.svg")

// Chipi peeking over the edge of the front sheet, glancing left toward the wordmark.
const chipiSvg = `<svg viewBox="0 0 64 64" width="84" height="84" style="display:block;">
  <defs>
    <linearGradient id="chipi-body" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#31302e" />
      <stop offset="1" stop-color="#171614" />
    </linearGradient>
  </defs>
  <rect x="4" y="5" width="56" height="55" rx="19" fill="url(#chipi-body)" />
  <rect x="9" y="8" width="46" height="12" rx="6" fill="#fff" opacity="0.06" />
  <rect x="17" y="19" width="8.5" height="15" rx="4.25" fill="#faf9f6" />
  <rect x="30.5" y="19" width="8.5" height="15" rx="4.25" fill="#faf9f6" />
  <ellipse cx="14" cy="39" rx="4.2" ry="2.4" fill="#d96a2b" opacity="0.48" />
  <ellipse cx="44" cy="39" rx="4.2" ry="2.4" fill="#d96a2b" opacity="0.48" />
</svg>`

const ogHtml = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <style>
    @font-face {
      font-family: "EB Garamond Variable";
      font-weight: 400 800;
      font-style: normal;
      src: url("${ebGaramond}") format("woff2");
    }
    @font-face {
      font-family: "EB Garamond Variable";
      font-weight: 400 800;
      font-style: italic;
      src: url("${ebGaramondItalic}") format("woff2");
    }
    @font-face {
      font-family: "Geist Variable";
      font-weight: 100 900;
      font-style: normal;
      src: url("${geist}") format("woff2");
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body {
      width: 1200px;
      height: 630px;
      overflow: hidden;
      background: #efede7;
      color: #1b1a18;
      -webkit-font-smoothing: antialiased;
    }
    .canvas {
      position: relative;
      width: 1200px;
      height: 630px;
      overflow: hidden;
      background: #efede7;
      background-image:
        radial-gradient(circle, rgba(27, 26, 24, 0.055) 1px, transparent 1px);
      background-size: 24px 24px;
    }
    .left {
      position: absolute;
      left: 88px;
      top: 50%;
      transform: translateY(-50%);
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      max-width: 520px;
    }
    .icon {
      width: 104px;
      height: 104px;
      display: block;
      margin-bottom: 24px;
      filter: drop-shadow(0 10px 20px rgba(0, 0, 0, 0.11));
    }
    .wordmark {
      font-family: "EB Garamond Variable", Georgia, serif;
      font-size: 112px;
      font-weight: 400;
      line-height: 0.9;
      letter-spacing: -0.028em;
      color: #181715;
    }
    .tagline {
      font-family: "Geist Variable", -apple-system, sans-serif;
      font-size: 28px;
      font-weight: 400;
      line-height: 1.25;
      letter-spacing: -0.015em;
      color: #635f58;
      margin-top: 16px;
      white-space: nowrap;
    }
    .stage {
      position: absolute;
      right: -34px;
      top: 66px;
      width: 590px;
      height: 620px;
    }
    .sheet {
      position: absolute;
      width: 470px;
      height: 580px;
      border-radius: 14px;
      border: 1px solid rgba(24, 23, 21, 0.08);
    }
    .sheet-back {
      left: 26px;
      top: 26px;
      background: #f8f6f2;
      transform: rotate(-6deg);
      box-shadow:
        0 20px 44px rgba(24, 23, 21, 0.08),
        0 4px 12px rgba(24, 23, 21, 0.04);
      padding: 46px 42px;
    }
    .sheet-back .ghost-bar {
      height: 7px;
      border-radius: 4px;
      background: #e8e4dc;
      margin-bottom: 14px;
    }
    .sheet-back .ghost-bar.purple {
      width: 42%;
      height: 5px;
      background: #cdc6ea;
      margin-bottom: 22px;
    }
    .sheet-front-wrap {
      position: absolute;
      left: 98px;
      top: 40px;
      width: 470px;
      height: 580px;
      transform: rotate(3.2deg);
    }
    .chipi {
      position: absolute;
      top: -46px;
      right: 76px;
      width: 84px;
      height: 84px;
      transform: rotate(8deg);
      z-index: 1;
      filter: drop-shadow(0 8px 14px rgba(0, 0, 0, 0.14));
    }
    .sheet-front {
      position: relative;
      z-index: 2;
      width: 100%;
      height: 100%;
      border-radius: 14px;
      background: #ffffff;
      border: 1px solid rgba(24, 23, 21, 0.08);
      box-shadow:
        0 26px 60px rgba(24, 23, 21, 0.14),
        0 6px 16px rgba(24, 23, 21, 0.06);
      padding: 44px 44px 0;
    }
    .folio {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 26px;
      padding-bottom: 12px;
      border-bottom: 1px solid #eeebe4;
      font-family: "Geist Variable", -apple-system, sans-serif;
      font-size: 12px;
      font-weight: 500;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: #9e9990;
    }
    .eyebrow {
      width: 44px;
      height: 4px;
      border-radius: 2px;
      background: #d96a2b;
      margin-bottom: 14px;
    }
    .doc-title {
      font-family: "EB Garamond Variable", Georgia, serif;
      font-size: 40px;
      font-weight: 500;
      line-height: 1.08;
      letter-spacing: -0.02em;
      color: #181715;
      margin-bottom: 22px;
    }
    .lines {
      display: flex;
      flex-direction: column;
      gap: 10px;
      margin-bottom: 24px;
    }
    .line {
      height: 7px;
      border-radius: 4px;
      background: #e9e5dd;
    }
    .equation {
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 16px 20px;
      border-radius: 10px;
      background: #f8f6f2;
      border: 1px solid #ece8e0;
      font-family: "EB Garamond Variable", Georgia, serif;
      font-style: italic;
      font-size: 27px;
      letter-spacing: 0.01em;
      color: #2c2a26;
      margin-bottom: 26px;
    }
    .chart {
      border-radius: 10px;
      border: 1px solid #ece8e0;
      background: #fcfbf9;
      padding: 18px 20px 0;
      height: 170px;
      display: flex;
      flex-direction: column;
    }
    .chart-label {
      font-family: "Geist Variable", -apple-system, sans-serif;
      font-size: 11px;
      font-weight: 500;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: #9e9990;
      margin-bottom: 14px;
    }
    .bars {
      flex: 1;
      display: flex;
      align-items: flex-end;
      gap: 14px;
    }
    .bar {
      flex: 1;
      border-radius: 6px 6px 0 0;
      background: #e5e0d7;
    }
    .bar.accent {
      background: #d96a2b;
    }
    .bar.secondary {
      background: #b9afe3;
    }
  </style>
</head>
<body>
  <div class="canvas">
    <div class="left">
      <img class="icon" src="${appIconUrl}" alt="" />
      <div class="wordmark">Underleaf</div>
      <div class="tagline">Document tool for every agent.</div>
    </div>

    <div class="stage">
      <div class="sheet sheet-back">
        <div class="ghost-bar purple"></div>
        <div class="ghost-bar" style="width: 92%;"></div>
        <div class="ghost-bar" style="width: 78%;"></div>
        <div class="ghost-bar" style="width: 86%;"></div>
        <div class="ghost-bar" style="width: 60%;"></div>
      </div>

      <div class="sheet-front-wrap">
        <div class="chipi">${chipiSvg}</div>
        <div class="sheet-front">
          <div class="folio">
            <span>Figure 1</span>
            <span>01</span>
          </div>
          <div class="eyebrow"></div>
          <div class="doc-title">Annual Review</div>
          <div class="lines">
            <div class="line" style="width: 100%;"></div>
            <div class="line" style="width: 91%;"></div>
            <div class="line" style="width: 72%;"></div>
          </div>
          <div class="equation">L(θ) = −∑ log p(yᵢ | xᵢ; θ)</div>
          <div class="chart">
            <div class="chart-label">Results</div>
            <div class="bars">
              <div class="bar" style="height: 36%;"></div>
              <div class="bar" style="height: 54%;"></div>
              <div class="bar secondary" style="height: 46%;"></div>
              <div class="bar" style="height: 70%;"></div>
              <div class="bar accent" style="height: 92%;"></div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</body>
</html>`

const iconHtml = `<!doctype html>
<html>
<head><meta charset="utf-8" /><style>html,body{margin:0;padding:0;width:256px;height:256px;background:transparent;overflow:hidden;}svg{width:256px;height:256px;display:block;}</style></head>
<body>${appIconSvg}</body>
</html>`

const tempDir = mkdtempSync(path.join(os.tmpdir(), "underleaf-og-"))

async function renderPng(name, html, width, height, transparent = false) {
  const file = path.join(tempDir, `${name}.html`)
  writeFileSync(file, html)
  const win = new BrowserWindow({
    show: false,
    width,
    height,
    useContentSize: true,
    transparent,
    frame: false,
    backgroundColor: transparent ? "#00000000" : "#efede7",
    webPreferences: {
      offscreen: true,
      contextIsolation: true,
    },
  })
  await win.loadFile(file)
  await win.webContents.executeJavaScript("document.fonts.ready.then(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))))")
  const image = await win.webContents.capturePage({ x: 0, y: 0, width, height })
  const png = image.resize({ width, height }).toPNG()
  win.close()
  return png
}

app.on("window-all-closed", (event) => {
  event.preventDefault()
})

app.whenReady().then(async () => {
  let exitCode = 0
  try {
    const ogPng = await renderPng("og", ogHtml, 1200, 630, false)
    writeFileSync(path.join(root, "public/opengraph-image.png"), ogPng)
    console.log(`wrote public/opengraph-image.png (${ogPng.length} bytes, 1200x630)`)

    const iconPng = await renderPng("icon", iconHtml, 256, 256, true)
    writeFileSync(path.join(root, "public/underleaf-icon.png"), iconPng)
    console.log(`wrote public/underleaf-icon.png (${iconPng.length} bytes, 256x256)`)
  } catch (err) {
    console.error(err)
    exitCode = 1
  } finally {
    rmSync(tempDir, { recursive: true, force: true })
    app.exit(exitCode)
  }
})
