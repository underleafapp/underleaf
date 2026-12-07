// Spike: can the browser editor show Typst's layout exactly?
// Usage: bun run.ts [--justify]
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildCorpus } from "./corpus";
import { measureDom } from "./dom-measure";
import { BASE, FONT_DIR, textWidthPt } from "./layout-spec";
import { makeCompiler, typstLayout, typstSource } from "./typst-layout";

const justify = process.argv.includes("--justify");
// --frames: lay out with the Rust frame reader (Typst 0.15, variable fonts, opsz = size in pt)
// instead of typst.ts (Typst 0.14, default font instance). The browser then matches with
// "opsz" set in pt. --opsz: Chromium's own optical sizing, to show the mismatch.
const frames = process.argv.includes("--frames");
const opticalSizing = process.argv.includes("--opsz") ? "auto" : frames ? "pt" : "none";
const spec = { ...BASE, justify, opticalSizing } as const;
const out = join(import.meta.dir, "out", (frames ? "frames-" : "") + (justify ? "justified" : "ragged") + (opticalSizing === "auto" ? "-opsz" : ""));
mkdirSync(out, { recursive: true });

const blocks = buildCorpus();
const compiler = makeCompiler();
const typst = frames ? framesLayout() : await typstLayout(compiler, blocks, spec);

function framesLayout() {
  const source = typstSource(blocks, spec).split("\n").filter((l) => !l.includes("<ul-pos>")).join("\n");
  const input = join(out, "input.json");
  writeFileSync(input, JSON.stringify({ source, fontDir: FONT_DIR, blocks: blocks.map(({ id, text }) => ({ id, text })) }));
  const r = JSON.parse(execFileSync(join(import.meta.dir, "frames/target/release/frames"), [input], { maxBuffer: 1 << 28 }).toString());
  return { blocks: r.blocks, compileMs: r.coldCompileMs, pdfMs: NaN, pages: r.pages, source };
}
writeFileSync(join(out, "doc.typ"), typst.source);
const dom = await measureDom(blocks, typst.blocks, spec, out);

const W = textWidthPt(spec);
const q = (xs: number[], p: number) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(p * xs.length))];
const eq = (a: number[], b: number[]) => a.length === b.length && a.every((x, i) => x === b[i]);

let typLines = 0;
let sameBlocks = 0;
let multiLineBlocks = 0;
let sameMulti = 0;
let lineCountDiff = 0;
let forcedOk = 0;
const deltas: number[] = [];
const overflow: number[] = [];
const edgeErr: number[] = [];
const mismatches: string[] = [];

for (const [i, b] of blocks.entries()) {
  const t = typst.blocks[i];
  const starts = t.lines.map((l) => l.start);
  typLines += starts.length;
  const nat = dom.natural[b.id];
  if (eq(starts, nat)) sameBlocks++;
  else if (mismatches.length < 8) mismatches.push(`${b.id} (${b.kind}) typst ${starts.length} lines [${starts.slice(0, 6)}] vs dom ${nat.length} [${nat.slice(0, 6)}]`);
  if (starts.length > 1) {
    multiLineBlocks++;
    if (eq(starts, nat)) sameMulti++;
  }
  if (starts.length !== nat.length) lineCountDiff++;
  if (eq(starts, dom.forced[b.id])) forcedOk++;
  const avail = W - (b.kind === "li" ? spec.listIndentEm * spec.bodyPt : 0);
  t.lines.forEach((l, k) => {
    const dw = dom.lineWidths[b.id][k];
    if (!justify) deltas.push(dw - l.width);
    if (dw > avail) overflow.push(dw - avail);
    const lastLine = k === t.lines.length - 1;
    if (justify && !lastLine && !l.hyphen) edgeErr.push(Math.abs(dom.rightEdges[b.id][k] - avail));
  });
}

const f = (x: number) => x.toFixed(3);
const abs = deltas.map(Math.abs);
const report = {
  mode: justify ? "justified (Typst: optimized breaks + hyphenation)" : "ragged right (Typst: simple breaks)",
  engine: frames ? "Typst 0.15.1 frame reader (Rust)" : "typst.ts 0.7 (Typst 0.14.2), PDF extraction",
  browserOpticalSizing: opticalSizing,
  corpus: { blocks: blocks.length, pages: typst.pages, typstLines: typLines },
  typst: { compileMs: Math.round(typst.compileMs), pdfMs: Math.round(typst.pdfMs) },
  naturalBreaks: {
    blocksIdentical: `${sameBlocks}/${blocks.length}`,
    multiLineBlocksIdentical: `${sameMulti}/${multiLineBlocks}`,
    blocksWithDifferentLineCount: lineCountDiff,
  },
  forcedBreaks: { blocksReproducingTypstExactly: `${forcedOk}/${blocks.length}` },
  lineWidthDeltaPt: justify
    ? undefined
    : { mean: f(deltas.reduce((a, b) => a + b, 0) / deltas.length), p50abs: f(q(abs, 0.5)), p99abs: f(q(abs, 0.99)), maxAbs: f(Math.max(...abs)) },
  overflowPastMargin: { lines: overflow.length, maxPt: overflow.length ? f(Math.max(...overflow)) : "0" },
  justifiedRightEdgeErrorPt: justify ? { p50: f(q(edgeErr, 0.5)), p99: f(q(edgeErr, 0.99)), max: f(Math.max(...edgeErr)) } : undefined,
  sampleNaturalMismatches: mismatches,
};
writeFileSync(join(out, "report.json"), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
