// Drives the demo in Chromium: types into a paragraph on page 1 and one in the
// middle, ragged and justified, records the page's own per-keystroke timings
// (Typst WASM in a Web Worker under V8), and checks every block's browser line
// breaks against Typst's. Start the server first: bun demo/serve.ts
// Usage: bun demo/bench.ts [--delay ms]
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";

const url = process.env.DEMO_URL ?? "http://127.0.0.1:5178/";
const delayArg = process.argv.indexOf("--delay");
const delay = delayArg > 0 ? Number(process.argv[delayArg + 1]) : 120; // ms between keys
const out = join(import.meta.dir, "../out/demo");
mkdirSync(out, { recursive: true });

const browser = await chromium.launch({ args: ["--font-render-hinting=none"] });
const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
const errors: string[] = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
const t0 = Date.now();
await page.goto(url);
await page.waitForFunction(() => (window as any).__ready, null, { timeout: 120_000 });
const loadMs = Date.now() - t0;

const typed = " and then some more words typed by hand";
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[xs.length >> 1];
const p95 = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length * 0.95)];

async function settle() {
  await page.waitForFunction(() => (window as any).__idle(), null, { timeout: 60_000 });
  await page.waitForTimeout(300);
}

async function placeCaret(which: "first" | "middle") {
  await page.evaluate((which) => {
    const long = [...document.querySelectorAll<HTMLElement>(".blk.p")].filter((el) => el.textContent!.length > 300);
    const el = which === "first" ? long[0] : long[Math.floor(long.length / 2)];
    el.scrollIntoView({ block: "center" });
    document.getElementById("flow")!.focus();
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let left = 120;
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (left <= n.textContent!.length) return getSelection()!.collapse(n, left);
      left -= n.textContent!.length;
    }
  }, which);
}

async function typeInto(which: "first" | "middle") {
  await placeCaret(which);
  const before = await page.evaluate(() => (window as any).__stats.length);
  await page.keyboard.type(typed, { delay });
  await settle();
  const s = await page.evaluate((n) => (window as any).__stats.slice(n), before);
  return {
    layouts: s.length,
    layoutMedianMs: +median(s.map((x: any) => x.layoutMs)).toFixed(1),
    layoutP95Ms: +p95(s.map((x: any) => x.layoutMs)).toFixed(1),
    readMedianMs: +median(s.map((x: any) => x.readMs)).toFixed(1),
    keystrokeToPageMedianMs: +median(s.map((x: any) => x.totalMs)).toFixed(1),
    keystrokeToPageP95Ms: +p95(s.map((x: any) => x.totalMs)).toFixed(1),
  };
}

const verify = () => page.evaluate(() => (window as any).__verify());
const report: Record<string, unknown> = { url, keyDelayMs: delay, loadToFirstLayoutMs: loadMs };
report.initialBreaks = await verify();
report["ragged: typing on page 1"] = await typeInto("first");
report["ragged: typing in the middle"] = await typeInto("middle");
report.raggedBreaksAfterTyping = await verify();
await page.screenshot({ path: join(out, "ragged.png"), clip: { x: 0, y: 0, width: 1400, height: 1000 } });

await page.check("#justify");
await settle();
report.justifiedBreaks = await verify();
report["justified: typing on page 1"] = await typeInto("first");
report.justifiedBreaksAfterTyping = await verify();
await page.check("#lines");
await page.evaluate(() => window.scrollTo(0, 0));
await page.waitForTimeout(200);
await page.screenshot({ path: join(out, "justified-with-typst-lines.png"), clip: { x: 0, y: 0, width: 1400, height: 1000 } });

// Enter splits a paragraph, Backspace joins it again.
await placeCaret("first");
await page.keyboard.press("Enter");
await settle();
const afterEnter = await verify();
await page.keyboard.press("Backspace");
await settle();
report.enterThenBackspace = { afterEnter, afterBackspace: await verify() };

const [download] = await Promise.all([page.waitForEvent("download"), page.click("#pdf")]);
await download.saveAs(join(out, "typst.pdf"));
report.pdfStatus = await page.textContent("#status");
report.pageErrors = errors;

writeFileSync(join(out, "bench.json"), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
await browser.close();
