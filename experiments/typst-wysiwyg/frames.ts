// Times the editor's loop with the Rust frame reader (frames/): one keystroke is
// an incremental edit of the Typst source, a relayout, and a read of every
// block's lines and positions from the frames. Types into a paragraph on page 1,
// in the middle and on the last page.
// Usage: bun frames.ts [--justify]   (build first: cargo build --release in frames/)
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildCorpus } from "./corpus";
import { BASE, FONT_DIR } from "./layout-spec";
import { typstSource } from "./typst-layout";

const justify = process.argv.includes("--justify");
const spec = { ...BASE, justify };
const out = join(import.meta.dir, "out", justify ? "frames-justified" : "frames-ragged");
mkdirSync(out, { recursive: true });

const blocks = buildCorpus();
const source = typstSource(blocks, spec).split("\n").filter((l) => !l.includes("<ul-pos>")).join("\n");
const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
const typed = " and then some more words typed by hand";
const bin = join(import.meta.dir, "frames/target/release/frames");
const med = (xs: number[]) => [...xs].sort((a, b) => a - b)[xs.length >> 1];
const p95 = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length * 0.95)];

const long = blocks.map((b, i) => [b, i] as const).filter(([b]) => b.kind === "p" && b.text.length > 300);
const report: Record<string, unknown> = { mode: justify ? "justified" : "ragged", engine: "Typst 0.15.1 (native)" };
for (const [label, [b, block]] of [
  ["page 1", long[0]],
  ["middle", long[Math.floor(long.length / 2)]],
  ["last page", long[long.length - 1]],
] as const) {
  const at = 120;
  const lit = `#"${esc(b.text)}"`;
  const idx = source.indexOf(lit);
  if (idx < 0 || source.indexOf(lit, idx + 1) >= 0) throw new Error("literal not unique");
  const sourceByte = Buffer.byteLength(source.slice(0, idx + 2 + esc(b.text.slice(0, at)).length));
  const input = join(out, "input.json");
  writeFileSync(input, JSON.stringify({ source, fontDir: FONT_DIR, blocks: blocks.map(({ id, text }) => ({ id, text })), typing: { block, sourceByte, at, typed } }));
  const r = JSON.parse(execFileSync(bin, [input], { maxBuffer: 1 << 28 }).toString());
  report.pages = r.pages;
  report.coldLayoutMs = Math.round(r.coldCompileMs);
  report[`typing on ${label}`] = {
    keystrokes: typed.length,
    layoutMedianMs: +med(r.typingCompileMs).toFixed(1),
    layoutP95Ms: +p95(r.typingCompileMs).toFixed(1),
    readFramesMedianMs: +med(r.typingReadMs).toFixed(2),
  };
}
writeFileSync(join(out, "latency.json"), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
