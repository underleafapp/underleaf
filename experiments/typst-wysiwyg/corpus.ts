// Builds a test corpus of plain-text blocks (paragraphs, headings, list items)
// from the repo's own Markdown, so the spike measures real prose.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

export type Block = { id: string; kind: "p" | "h1" | "h2" | "li"; text: string };

const ROOT = join(import.meta.dir, "../..");
// The marketplace templates' Markdown: real document prose that stays in the repo.
const SOURCES = readdirSync(join(ROOT, "templates/marketplace")).map((id) => `templates/marketplace/${id}/template.md`);

function plain(s: string): string {
  return s
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/(^|\W)[*_]([^*_]+)[*_](?=\W|$)/g, "$1$2")
    .replace(/<[^>]+>/g, "")
    // Emoji and symbols the body font lacks fall back to other fonts; keep the
    // comparison to one font.
    .replace(/[\u{1F000}-\u{1FFFF}\u{2190}-\u{2BFF}️]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function buildCorpus(maxWords = 15000): Block[] {
  const blocks: Block[] = [];
  let words = 0;
  let n = 0;
  const push = (kind: Block["kind"], raw: string) => {
    const text = plain(raw);
    if (text.length < 2) return;
    blocks.push({ id: `b${n++}`, kind, text });
    words += text.split(" ").length;
  };
  for (const file of SOURCES) {
    const lines = readFileSync(join(ROOT, file), "utf8").split("\n");
    let para: string[] = [];
    let inFence = false;
    const flush = () => {
      if (para.length) push("p", para.join(" "));
      para = [];
    };
    for (const line of lines) {
      if (line.startsWith("```")) {
        flush();
        inFence = !inFence;
        continue;
      }
      if (inFence) continue;
      const t = line.trim();
      if (!t || t.startsWith("|") || t.startsWith("<") || t === "---") {
        flush();
        continue;
      }
      const h = /^(#{1,6})\s+(.*)$/.exec(t);
      if (h) {
        flush();
        push(h[1].length <= 1 ? "h1" : "h2", h[2]);
        continue;
      }
      const li = /^(?:[-*]|\d+\.)\s+(.*)$/.exec(t);
      if (li) {
        flush();
        push("li", li[1]);
        continue;
      }
      if (/^\s{2,}\S/.test(line) && blocks.at(-1)?.kind === "li" && !para.length) {
        // continuation of a list item
        const last = blocks.at(-1)!;
        last.text = plain(`${last.text} ${t}`);
        continue;
      }
      para.push(t);
    }
    flush();
    if (words >= maxWords) break;
  }
  return blocks;
}
