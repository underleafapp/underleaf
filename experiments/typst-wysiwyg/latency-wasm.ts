// The editor would run Typst as WASM in a worker. Times the same typing test
// (no position markers) through the WASM build: layout only, no export.
import { readFileSync } from "node:fs";
import init, { TypstCompilerBuilder } from "@myriaddreamin/typst-ts-web-compiler";
import { buildCorpus } from "./corpus";
import { BASE, FONT_DIR } from "./layout-spec";
import { typstSource } from "./typst-layout";

await init();
const b = new TypstCompilerBuilder();
b.set_dummy_access_model();
for (const f of ["regular", "bold", "italic", "bold-italic"]) await b.add_raw_font(new Uint8Array(readFileSync(`${FONT_DIR}/${f}.ttf`)));
const c = await b.build();
const blocks = buildCorpus();
const MAIN = "/main.typ";
const src = () => typstSource(blocks, BASE).split("\n").filter((l) => !l.includes("<ul-pos>")).join("\n");
const run = () => { c.add_source(MAIN, src()); const t = performance.now(); const w = c.snapshot(null, MAIN, null); w.compile(0, 0); const dt = performance.now() - t; w.free(); return dt; };
const cold = run(); run();
const target = blocks.filter((x) => x.kind === "p" && x.text.length > 300)[0];
const orig = target.text; const typed = " and then some more words typed by hand"; const ms: number[] = [];
for (let k = 1; k <= typed.length; k++) { target.text = orig.slice(0, 120) + typed.slice(0, k) + orig.slice(120); ms.push(run()); }
ms.sort((a, b) => a - b);
console.log(`wasm: cold ${cold.toFixed(0)} ms; typing on page 1: median ${ms[ms.length >> 1].toFixed(1)} ms, p95 ${ms[Math.floor(ms.length * 0.95)].toFixed(1)} ms`);
