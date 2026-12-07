// How long does Typst take to lay the whole document out again after one edit?
// Simulates typing: one character at a time into a paragraph near the start,
// in the middle, and at the end, recompiling after each keystroke.
// Usage: bun latency.ts [--justify]
import { buildCorpus } from "./corpus";
import { BASE } from "./layout-spec";
import { makeCompiler, typstSource } from "./typst-layout";

const justify = process.argv.includes("--justify");
const spec = { ...BASE, justify };
const blocks = buildCorpus();
const compiler = makeCompiler();
const MAIN = `${import.meta.dir}/out/main.typ`; // virtual: added with addSource, never written

const time = (src: string) => {
  compiler.addSource(MAIN, src);
  const t0 = performance.now();
  const r = compiler.compile({ mainFilePath: MAIN });
  const compileMs = performance.now() - t0;
  if (r.hasError()) throw new Error("compile failed");
  const t1 = performance.now();
  compiler.query(r.result!, { selector: "<ul-pos>", field: "value" });
  return { compileMs, queryMs: performance.now() - t1, pages: r.result!.numOfPages };
};

const cold = time(typstSource(blocks, spec));
const warm = time(typstSource(blocks, spec));
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const p95 = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length * 0.95)];

const results: Record<string, unknown> = {
  mode: justify ? "justified" : "ragged",
  pages: cold.pages,
  coldMs: Math.round(cold.compileMs),
  unchangedRecompileMs: +warm.compileMs.toFixed(1),
};
const paragraphs = blocks.map((b, i) => [b, i] as const).filter(([b]) => b.kind === "p" && b.text.length > 300);
for (const [label, [target]] of [
  ["page 1", paragraphs[0]],
  ["middle", paragraphs[Math.floor(paragraphs.length / 2)]],
  ["last page", paragraphs[paragraphs.length - 1]],
] as const) {
  const original = target.text;
  const typed = " and then some more words typed by hand";
  const compile: number[] = [];
  const query: number[] = [];
  for (let k = 1; k <= typed.length; k++) {
    target.text = original.slice(0, 120) + typed.slice(0, k) + original.slice(120);
    const t = time(typstSource(blocks, spec));
    compile.push(t.compileMs);
    query.push(t.queryMs);
  }
  target.text = original;
  results[`typing on ${label}`] = {
    keystrokes: typed.length,
    compileMedianMs: +median(compile).toFixed(1),
    compileP95Ms: +p95(compile).toFixed(1),
    positionQueryMedianMs: +median(query).toFixed(1),
  };
}
console.log(JSON.stringify(results, null, 2));
