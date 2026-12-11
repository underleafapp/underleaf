// Lays the corpus out with Typst and reads back, for every block, where each
// line starts (as an offset into the block's text), each line's width, and the
// page and y position the block starts at.
import { NodeCompiler } from "@myriaddreamin/typst-ts-node-compiler";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import type { Block } from "./corpus";
import { FONT_DIR, FONT_FAMILY, type Spec } from "./layout-spec";

export type TypstLine = { start: number; width: number; hyphen: boolean; page: number; y: number };
export type TypstBlock = { id: string; lines: TypstLine[]; page: number; y: number };

const str = (s: string) => `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;

export function typstSource(blocks: Block[], spec: Spec): string {
  const head = [
    `#set page(width: ${spec.pageWidthMm}mm, height: ${spec.pageHeightMm}mm, margin: ${spec.marginMm}mm)`,
    `#set text(font: "${FONT_FAMILY}", size: ${spec.bodyPt}pt, lang: "en", overhang: false, hyphenate: ${spec.justify ? "auto" : "false"})`,
    `#set par(justify: ${spec.justify}, leading: ${(spec.leading - 1).toFixed(2)}em)`,
    `#set list(indent: 0pt, marker: box(width: ${spec.listIndentEm - 0.5}em)[•], body-indent: 0.5em)`,
    `#show heading.where(level: 1): set text(size: ${spec.h1Pt}pt)`,
    `#show heading.where(level: 2): set text(size: ${spec.h2Pt}pt)`,
    "",
  ];
  const body = blocks.map((b) => {
    const mark = `#context [#metadata((id: "${b.id}", pos: here().position())) <ul-pos>]`;
    if (b.kind === "h1") return `${mark}\n#heading(level: 1, ${str(b.text)})\n`;
    if (b.kind === "h2") return `${mark}\n#heading(level: 2, ${str(b.text)})\n`;
    if (b.kind === "li") return `${mark}\n- #${str(b.text)}\n`;
    return `${mark}\n#${str(b.text)}\n`;
  });
  return head.join("\n") + body.join("\n");
}

export function makeCompiler(): NodeCompiler {
  return NodeCompiler.create({ fontArgs: [{ fontPaths: [FONT_DIR] }] });
}

export function compile(compiler: NodeCompiler, source: string) {
  const res = compiler.compile({ mainFileContent: source });
  if (res.hasError()) {
    res.printErrors();
    throw new Error("typst compile failed");
  }
  return res.result!;
}

type Item = { str: string; x: number; y: number; w: number; page: number };

async function pdfLines(pdf: Buffer): Promise<{ text: string; x: number; w: number; page: number; y: number }[]> {
  const doc = await getDocument({ data: new Uint8Array(pdf), useSystemFonts: false }).promise;
  const lines: { text: string; x: number; w: number; page: number; y: number }[] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const tc = await page.getTextContent();
    const items: Item[] = [];
    for (const it of tc.items as any[]) {
      // Skip list markers and the whitespace items pdf.js synthesizes for gaps.
      if (!it.str.trim() || it.str === "•") continue;
      items.push({ str: it.str, x: it.transform[4], y: Math.round(it.transform[5] * 10) / 10, w: it.width, page: p });
    }
    // Group by baseline; PDF y grows upward, so sort descending.
    const byY = new Map<number, Item[]>();
    for (const it of items) {
      const key = [...byY.keys()].find((k) => Math.abs(k - it.y) < 0.5) ?? it.y;
      if (!byY.has(key)) byY.set(key, []);
      byY.get(key)!.push(it);
    }
    for (const y of [...byY.keys()].sort((a, b) => b - a)) {
      const row = byY.get(y)!.sort((a, b) => a.x - b.x);
      const x0 = row[0].x;
      const x1 = Math.max(...row.map((r) => r.x + r.w));
      lines.push({ text: row.map((r) => r.str).join(""), x: x0, w: x1 - x0, page: p, y });
    }
  }
  return lines;
}

/** Assigns PDF lines to blocks by consuming the blocks' non-space characters in order. */
export async function typstLayout(compiler: NodeCompiler, blocks: Block[], spec: Spec, sourceOverride?: string) {
  const source = sourceOverride ?? typstSource(blocks, spec);
  const t0 = performance.now();
  const doc = compile(compiler, source);
  const compileMs = performance.now() - t0;
  const t1 = performance.now();
  const pdf = compiler.pdf(doc);
  const pdfMs = performance.now() - t1;
  const lines = await pdfLines(pdf);
  const positions = compiler.query(doc, { selector: "<ul-pos>", field: "value" }) as {
    id: string;
    pos: { page: number; y: string };
  }[];
  const posById = new Map(positions.map((p) => [p.id, p.pos]));

  const out: TypstBlock[] = [];
  let li = 0;
  for (const b of blocks) {
    const tb: TypstBlock = { id: b.id, lines: [], page: posById.get(b.id)?.page ?? 0, y: parseFloat(posById.get(b.id)?.y ?? "0") };
    let i = 0; // index into b.text
    const skipSpaces = () => {
      while (i < b.text.length && b.text[i] === " ") i++;
    };
    skipSpaces();
    while (i < b.text.length) {
      const line = lines[li++];
      if (!line) throw new Error(`ran out of lines in ${b.id}`);
      const start = i;
      let hyphen = false;
      const chars = [...line.text.replace(/\s/g, "")];
      for (let c = 0; c < chars.length; c++) {
        skipSpaces();
        const want = b.text.codePointAt(i)!;
        const ch = chars[c];
        if (ch.codePointAt(0) === want) {
          i += ch.length;
          continue;
        }
        if (c === chars.length - 1 && (ch === "-" || ch === "‐")) {
          hyphen = true;
          continue;
        }
        throw new Error(`mismatch in ${b.id} at ${i}: pdf "${ch}" vs text "${b.text[i]}" (line "${line.text}")`);
      }
      skipSpaces();
      tb.lines.push({ start, width: line.w, hyphen, page: line.page, y: line.y });
    }
    out.push(tb);
  }
  if (li !== lines.length) throw new Error(`unassigned lines: ${lines.length - li}`);
  return { blocks: out, compileMs, pdfMs, pages: doc.numOfPages, source };
}
