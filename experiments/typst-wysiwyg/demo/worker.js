// Runs Typst (the frame reader built to WASM) off the main thread. Requests
// that arrive while a layout is running are coalesced: only the newest is laid
// out, so the page never waits behind stale keystrokes.
import init, { FrameEngine } from "./pkg/frames.js";
import { layoutText, typstSource } from "./typst-source.js";

const FONTS = ["regular", "bold", "italic", "bold-italic"];
let engine;
let pending = null;
let busy = false;

const ready = (async () => {
  const t0 = performance.now();
  await init();
  const initMs = performance.now() - t0;
  engine = new FrameEngine();
  for (const f of FONTS) {
    const res = await fetch(`/fonts/source-serif-4/${f}.ttf`);
    engine.addFont(new Uint8Array(await res.arrayBuffer()));
  }
  postMessage({ type: "ready", initMs: Math.round(initMs) });
})();

async function run() {
  if (busy || !pending) return;
  busy = true;
  const req = pending;
  pending = null;
  await ready;
  try {
    if (req.type === "layout") {
      const t0 = performance.now();
      const source = typstSource(req.blocks, req.justify);
      const t1 = performance.now();
      const pages = engine.layout(source);
      const t2 = performance.now();
      const blocks = JSON.parse(engine.read(JSON.stringify(req.blocks.map((b) => ({ id: b.id, text: layoutText(b.text) })))));
      const t3 = performance.now();
      postMessage({ type: "layout", seq: req.seq, pages, blocks, sourceMs: t1 - t0, layoutMs: t2 - t1, readMs: t3 - t2 });
    } else if (req.type === "pdf") {
      const t0 = performance.now();
      engine.layout(typstSource(req.blocks, req.justify));
      const pdf = engine.pdf();
      postMessage({ type: "pdf", pdf, ms: performance.now() - t0 }, [pdf.buffer]);
    }
  } catch (e) {
    postMessage({ type: "error", seq: req.seq, message: String(e?.message ?? e) });
  }
  busy = false;
  setTimeout(run, 0);
}

onmessage = (e) => {
  // A PDF request is never dropped; a layout request replaces an older one.
  if (pending?.type === "pdf" && e.data.type === "layout") return setTimeout(() => onmessage(e), 5);
  pending = e.data;
  setTimeout(run, 0);
};
