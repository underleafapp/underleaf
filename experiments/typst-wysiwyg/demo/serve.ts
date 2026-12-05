// Serves the demo: bun demo/serve.ts   (PORT, HOST to change where it listens)
import { join, normalize } from "node:path";
import { buildCorpus } from "../corpus";

const DEMO = import.meta.dir;
const FONTS = join(DEMO, "../../../public/fonts/catalog");
const port = Number(process.env.PORT ?? 5178);
const hostname = process.env.HOST ?? "127.0.0.1";
const doc = JSON.stringify(buildCorpus().map((b) => ({ id: b.id.replace(/^b/, "n"), kind: b.kind, text: b.text })));

const inside = (root: string, rel: string) => {
  const p = normalize(join(root, rel));
  return p.startsWith(root + "/") ? p : null;
};

Bun.serve({
  port,
  hostname,
  async fetch(req) {
    const path = decodeURIComponent(new URL(req.url).pathname);
    if (path === "/") return new Response(Bun.file(join(DEMO, "index.html")));
    if (path === "/doc.json") return new Response(doc, { headers: { "content-type": "application/json" } });
    const file = path.startsWith("/fonts/") ? inside(FONTS, path.slice(7)) : inside(DEMO, path.slice(1));
    if (!file || file.endsWith(".ts")) return new Response("not found", { status: 404 });
    const f = Bun.file(file);
    if (!(await f.exists())) return new Response("not found", { status: 404 });
    const type = file.endsWith(".wasm") ? "application/wasm" : file.endsWith(".js") ? "text/javascript" : f.type;
    return new Response(f, { headers: { "content-type": type, "cache-control": "no-cache" } });
  },
});
console.log(`Typst page view demo: http://${hostname}:${port}/`);
