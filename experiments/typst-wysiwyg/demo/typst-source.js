// Page and type spec shared by the worker (Typst source) and the page (CSS),
// so both lay text out in the same box with the same fonts.
export const SPEC = {
  pageW: 595.276, // pt (A4)
  pageH: 841.89,
  margin: 70.866, // 25 mm
  bodyPt: 11,
  h1Pt: 18,
  h2Pt: 14,
  listIndentEm: 1.5,
};
export const TEXT_W = SPEC.pageW - 2 * SPEC.margin;

// Typst draws nothing for an empty paragraph, which would leave no line to put
// the caret on. Empty blocks are laid out as a zero-width space instead.
export const EMPTY = "​";
export const layoutText = (text) => (text === "" ? EMPTY : text);

const str = (s) => `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;

/** blocks: [{id, kind: "p"|"h1"|"h2"|"li", text}] */
export function typstSource(blocks, justify) {
  const head = [
    `#set page(width: ${SPEC.pageW}pt, height: ${SPEC.pageH}pt, margin: ${SPEC.margin}pt)`,
    `#set text(font: "Source Serif 4", size: ${SPEC.bodyPt}pt, lang: "en", overhang: false, hyphenate: ${justify ? "auto" : "false"})`,
    `#set par(justify: ${justify}, leading: 0.4em)`,
    `#set list(indent: 0pt, marker: box(width: ${SPEC.listIndentEm - 0.5}em)[•], body-indent: 0.5em)`,
    `#show heading.where(level: 1): set text(size: ${SPEC.h1Pt}pt)`,
    `#show heading.where(level: 2): set text(size: ${SPEC.h2Pt}pt)`,
    "",
  ];
  const body = blocks.map((b) => {
    const t = str(layoutText(b.text));
    if (b.kind === "h1") return `#heading(level: 1, ${t})\n`;
    if (b.kind === "h2") return `#heading(level: 2, ${t})\n`;
    if (b.kind === "li") return `- #${t}\n`;
    return `#${t}\n`;
  });
  return head.join("\n") + body.join("\n");
}
