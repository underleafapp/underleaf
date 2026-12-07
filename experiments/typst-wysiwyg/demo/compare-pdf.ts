// Overlays page 1 of Typst's PDF on a screenshot of the same page in the
// editable demo: blue = ink only in the editor, red = ink only in the PDF,
// dark = both. Writes out/demo/overlay-<mode>.png and prints how much of the
// ink overlaps. Start the server first: bun demo/serve.ts
// Usage: bun demo/compare-pdf.ts [--justify]
import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { chromium } from "playwright";
import { rasterizePdfPages } from "../../../packages/runtime-node/src/render/rasterize-pdf";

const justify = process.argv.includes("--justify");
const url = process.env.DEMO_URL ?? "http://127.0.0.1:5178/";
const out = join(import.meta.dir, "../out/demo");
mkdirSync(out, { recursive: true });

const browser = await chromium.launch({ args: ["--font-render-hinting=none"] });
const page = await browser.newPage({ viewport: { width: 1400, height: 1300 }, deviceScaleFactor: 2 });
await page.goto(url);
await page.waitForFunction(() => (window as any).__ready, null, { timeout: 120_000 });
if (justify) {
  await page.evaluate(() => document.getElementById("justify")!.click());
}
await page.evaluate(() => (document.getElementById("hud")!.style.display = "none"));
await page.waitForFunction(() => (window as any).__idle(), null, { timeout: 60_000 });
await page.waitForTimeout(300);
await page.evaluate(() => getSelection()!.removeAllRanges());
const box = (await page.locator(".sheet").first().boundingBox())!;
const shot = await page.screenshot({ clip: box });
const pdf = await page.evaluate(
  (justify) =>
    new Promise<number[]>((resolve) => {
      const w = new Worker("/worker.js", { type: "module" });
      w.onmessage = (e) => {
        if (e.data.type === "ready") w.postMessage({ type: "pdf", justify, blocks: (window as any).__blocks() });
        if (e.data.type === "pdf") resolve([...new Uint8Array(e.data.pdf)]);
      };
    }),
  justify,
);
await browser.close();
writeFileSync(join(out, `typst-${justify ? "justified" : "ragged"}.pdf`), Uint8Array.from(pdf));

const raster = await rasterizePdfPages(Uint8Array.from(pdf), [1], 192);
const require = createRequire(import.meta.url);
const { createCanvas, loadImage } = require(require.resolve("@napi-rs/canvas", { paths: [require.resolve("pdfjs-dist/legacy/build/pdf.mjs")] }));
const pdfImg = await loadImage(Buffer.from(raster.pages[0].bytes));
const domImg = await loadImage(shot);
const W = pdfImg.width;
const H = pdfImg.height;
const ink = (img: any) => {
  const c = createCanvas(W, H);
  const g = c.getContext("2d");
  g.fillStyle = "#fff";
  g.fillRect(0, 0, W, H);
  g.drawImage(img, 0, 0, W, H);
  return g.getImageData(0, 0, W, H).data as Uint8ClampedArray;
};
const a = ink(domImg);
const b = ink(pdfImg);
const outCanvas = createCanvas(W, H);
const og = outCanvas.getContext("2d");
const img = og.createImageData(W, H);
let both = 0;
let onlyDom = 0;
let onlyPdf = 0;
for (let i = 0; i < W * H * 4; i += 4) {
  const da = a[i] < 140; // dark pixel = ink
  const db = b[i] < 140;
  const [r, g2, bl] = da && db ? [40, 40, 40] : da ? [30, 90, 255] : db ? [235, 40, 40] : [255, 255, 255];
  if (da && db) both++;
  else if (da) onlyDom++;
  else if (db) onlyPdf++;
  img.data.set([r, g2, bl, 255], i);
}
og.putImageData(img, 0, 0);
const file = join(out, `overlay-${justify ? "justified" : "ragged"}.png`);
writeFileSync(file, outCanvas.toBuffer("image/png"));
const total = both + onlyDom + onlyPdf;
console.log(JSON.stringify({ file, size: `${W}x${H}`, inkPixels: total, overlap: `${((100 * both) / total).toFixed(1)}%`, onlyEditor: onlyDom, onlyPdf }, null, 2));
