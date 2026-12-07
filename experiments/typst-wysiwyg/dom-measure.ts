// Lays the same blocks out in Chromium with the same font files and box width,
// then measures (1) where the browser would break lines on its own, (2) how wide
// each of Typst's lines is when the browser draws it, and (3) whether forcing
// Typst's breaks in the DOM (nowrap + a "\A" before each line) reproduces them.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";
import type { Block } from "./corpus";
import { FONT_DIR, FONT_FAMILY, type Spec, textWidthPt } from "./layout-spec";
import type { TypstBlock } from "./typst-layout";

export type DomResult = {
  natural: Record<string, number[]>; // block id -> line start offsets, browser's own wrapping
  lineWidths: Record<string, number[]>; // block id -> width in pt of each Typst line drawn by the browser
  forced: Record<string, number[]>; // block id -> line starts after forcing Typst's breaks
  rightEdges: Record<string, number[]>; // block id -> right edge (pt from box left) of each forced line
};

function html(blocks: Block[], spec: Spec): string {
  const opsz = (pt: number) => (spec.opticalSizing === "pt" ? `font-variation-settings:"opsz" ${pt};` : "");
  const font = (file: string, weight: number, style: string) =>
    `@font-face{font-family:"${FONT_FAMILY}";src:url("data:font/ttf;base64,${readFileSync(join(FONT_DIR, file)).toString("base64")}");font-weight:${weight};font-style:${style}}`;
  const css = `
${font("regular.ttf", 400, "normal")}${font("bold.ttf", 700, "normal")}
${font("italic.ttf", 400, "italic")}${font("bold-italic.ttf", 700, "italic")}
body{margin:0}
.box{width:${textWidthPt(spec)}pt;font-family:"${FONT_FAMILY}";font-size:${spec.bodyPt}pt;line-height:${spec.leading};
  font-kerning:normal;font-optical-sizing:${spec.opticalSizing === "auto" ? "auto" : "none"};${opsz(spec.bodyPt)}text-rendering:optimizeLegibility;hyphens:manual}
.box>*{margin:0 0 6pt 0}
.h1{font-size:${spec.h1Pt}pt;font-weight:700;${opsz(spec.h1Pt)}}
.h2{font-size:${spec.h2Pt}pt;font-weight:700;${opsz(spec.h2Pt)}}
.li{padding-left:${spec.listIndentEm}em}
.forced{white-space:nowrap}
.forced .br::before{content:"\\A";white-space:pre}
.forced .hy::after{content:"-"}
`;
  const body = blocks.map((b) => `<div class="${b.kind}" data-id="${b.id}"></div>`).join("");
  return `<!doctype html><meta charset="utf-8"><style>${css}</style><div class="box" id="natural">${body}</div><div class="box" id="forced"></div>`;
}

export async function measureDom(blocks: Block[], typst: TypstBlock[], spec: Spec, dir: string): Promise<DomResult> {
  const file = join(dir, "dom.html");
  writeFileSync(file, html(blocks, spec));
  // Linux Chromium hints and rounds glyph advances to whole pixels unless told not to;
  // macOS (the desktop app) uses fractional advances already.
  const browser = await chromium.launch({ args: ["--font-render-hinting=none"] });
  try {
    const page = await browser.newPage();
    await page.goto(`file://${file}`);
    const payload = blocks.map((b, i) => ({
      id: b.id,
      kind: b.kind,
      text: b.text,
      lines: typst[i].lines.map((l) => ({ start: l.start, hyphen: l.hyphen })),
    }));
    return await page.evaluate(
      async ({ payload, justify, widthPt }) => {
        await Promise.all([...document.fonts].map((f) => f.load()));
        if ([...document.fonts].some((f) => f.status !== "loaded")) throw new Error("web fonts failed to load");
        const PT = 0.75; // css px -> pt
        const natural: Record<string, number[]> = {};
        const lineWidths: Record<string, number[]> = {};
        const forced: Record<string, number[]> = {};
        const rightEdges: Record<string, number[]> = {};

        // Line starts of an element: offsets (into its text) of the first
        // non-space character on each visual line.
        const lineStarts = (el: Element): number[] => {
          const starts: number[] = [];
          const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
          let offset = 0;
          let lastTop = -Infinity;
          const range = document.createRange();
          for (let n = walker.nextNode(); n; n = walker.nextNode()) {
            const t = n.textContent ?? "";
            for (let i = 0; i < t.length; i++) {
              if (t[i] === " ") continue;
              range.setStart(n, i);
              range.setEnd(n, i + 1);
              const r = range.getClientRects()[0];
              if (r && r.top > lastTop + 1) {
                starts.push(offset + i);
                lastTop = r.top;
              }
            }
            offset += t.length;
          }
          return starts;
        };

        // 1. Browser's own wrapping.
        for (const b of payload) {
          const el = document.querySelector(`#natural [data-id="${b.id}"]`)!;
          el.textContent = b.text;
          natural[b.id] = lineStarts(el);
        }

        // 2+3. Force Typst's breaks: one span per Typst line.
        const forcedBox = document.getElementById("forced")!;
        for (const b of payload) {
          const el = document.createElement("div");
          el.className = `${b.kind} forced`;
          b.lines.forEach((l, i) => {
            const end = i + 1 < b.lines.length ? b.lines[i + 1].start : b.text.length;
            const span = document.createElement("span");
            span.textContent = b.text.slice(l.start, end);
            if (i > 0) span.className = "br";
            if (l.hyphen) span.classList.add("hy");
            el.appendChild(span);
          });
          forcedBox.appendChild(el);
        }
        const boxLeft = forcedBox.getBoundingClientRect().left;
        for (const [idx, b] of payload.entries()) {
          const el = forcedBox.children[idx] as HTMLElement;
          const spans = [...el.querySelectorAll("span")];
          const contentLeft = el.getBoundingClientRect().left + parseFloat(getComputedStyle(el).paddingLeft);
          // Width of each line's text, trailing space excluded.
          const widths = spans.map((s) => {
            const r = document.createRange();
            const t = s.firstChild!;
            const txt = t.textContent!;
            const end = txt.trimEnd().length;
            r.setStart(t, txt.length - txt.trimStart().length);
            r.setEnd(t, end);
            const rects = [...r.getClientRects()];
            let w = Math.max(...rects.map((q) => q.right)) - Math.min(...rects.map((q) => q.left));
            if (s.classList.contains("hy")) {
              const after = getComputedStyle(s, "::after");
              // measure the hyphen through a probe of the same style
              const probe = document.createElement("span");
              probe.textContent = "-";
              probe.style.font = after.font;
              s.parentElement!.appendChild(probe);
              w += probe.getBoundingClientRect().width;
              probe.remove();
            }
            return w;
          });
          lineWidths[b.id] = widths.map((w) => w * PT);
          if (justify) {
            const avail = (widthPt / PT) - (contentLeft - boxLeft);
            spans.forEach((s, i) => {
              if (i === spans.length - 1) return;
              const gaps = (s.textContent!.trim().match(/ /g) ?? []).length;
              if (gaps) s.style.wordSpacing = `${(avail - widths[i]) / gaps}px`;
            });
          }
          forced[b.id] = lineStarts(el);
          rightEdges[b.id] = spans.map((s) => {
            const r = document.createRange();
            const t = s.firstChild!;
            r.setStart(t, 0);
            r.setEnd(t, t.textContent!.trimEnd().length);
            const rects = [...r.getClientRects()];
            return (Math.max(...rects.map((q) => q.right)) - contentLeft) * PT;
          });
        }
        return { natural, lineWidths, forced, rightEdges };
      },
      { payload, justify: spec.justify, widthPt: textWidthPt(spec) },
    );
  } finally {
    await browser.close();
  }
}
