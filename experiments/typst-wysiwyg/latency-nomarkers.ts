// Same as latency.ts, but without the per-block position markers, to see what
// Typst's introspection pass costs.
import { buildCorpus } from "./corpus";
import { BASE } from "./layout-spec";
import { makeCompiler, typstSource } from "./typst-layout";
const blocks = buildCorpus();
const c = makeCompiler();
const MAIN = `${import.meta.dir}/out/main.typ`;
const src = () => typstSource(blocks, BASE).split("\n").filter((l) => !l.includes("<ul-pos>")).join("\n");
const run = () => { c.addSource(MAIN, src()); const t = performance.now(); const r = c.compile({ mainFilePath: MAIN }); if (r.hasError()) throw 0; return performance.now() - t; };
run(); run();
const target = blocks.filter((b) => b.kind === "p" && b.text.length > 300)[0];
const orig = target.text; const typed = " and then some more words typed by hand"; const ms: number[] = [];
for (let k = 1; k <= typed.length; k++) { target.text = orig.slice(0, 120) + typed.slice(0, k) + orig.slice(120); ms.push(run()); }
ms.sort((a, b) => a - b);
console.log(`no markers, typing on page 1: median ${ms[ms.length >> 1].toFixed(1)} ms, p95 ${ms[Math.floor(ms.length * 0.95)].toFixed(1)} ms`);
