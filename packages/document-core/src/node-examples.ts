import { DRAWING_SHAPE_EXAMPLE } from "./drawing-shapes"
import { ENTRY_KIND_DEFINITIONS } from "./entry"

/**
 * What `node_schema` shows an agent for each block: one complete, valid node it can copy, and a
 * line on how to write it. Kept apart from `schema.ts` so the examples can be as full as they need.
 */

/** Blocks the editor no longer makes. Old files still open with them; nothing offers or documents them. */
export const RETIRED_ELEMENT_TYPES: ReadonlySet<string> = new Set(["video", "audio", "media_embed", "toggle"])

type Example = Record<string, unknown>

const t = (text: string, marks: Record<string, unknown> = {}) => ({ text, ...marks })
const empty = () => [t("")]
const p = (...children: unknown[]) => ({ type: "p", children })
const cell = (type: "th" | "td", text: string) => ({ type, children: [p(t(text))] })

const EXAMPLES: Readonly<Record<string, Example>> = {
  p: { type: "p", children: [t("Plain, "), t("bold", { bold: true }), t(" and "), t("italic", { italic: true }), t(" text.")] },
  h1: { type: "h1", children: [t("Introduction")] },
  h2: { type: "h2", children: [t("Method")] },
  h3: { type: "h3", children: [t("Data")] },
  h4: { type: "h4", children: [t("Sources")] },
  h5: { type: "h5", children: [t("Notes")] },
  h6: { type: "h6", children: [t("Aside")] },
  blockquote: { type: "blockquote", children: [p(t("A quoted paragraph."))] },
  hr: { type: "hr", children: empty() },
  pagebreak: { type: "pagebreak", children: empty() },
  code_block: { type: "code_block", lang: "python", children: [{ type: "code_line", children: [t("def area(r):")] }, { type: "code_line", children: [t("    return 3.14159 * r ** 2")] }] },
  code_line: { type: "code_line", children: [t("print('hello')")] },
  table: {
    type: "table",
    caption: "Results by model",
    children: [
      { type: "tr", children: [cell("th", "Model"), cell("th", "Accuracy")] },
      { type: "tr", children: [cell("td", "Baseline"), cell("td", "71%")] },
    ],
  },
  tr: { type: "tr", children: [cell("td", "Baseline"), cell("td", "71%")] },
  th: cell("th", "Model"),
  td: cell("td", "Baseline"),
  equation: { type: "equation", texExpression: "E = mc^2", children: empty() },
  inline_equation: { type: "inline_equation", texExpression: "x^2", children: empty() },
  callout: { type: "callout", variant: "tip", icon: "💡", children: [t("Back up the data before you migrate it.")] },
  toc: { type: "toc", children: empty() },
  img: { type: "img", url: "figures/setup.png", caption: [t("Experimental setup")], width: "60%", align: "center", children: empty() },
  file: { type: "file", url: "appendix/data.csv", name: "data.csv", children: empty() },
  mermaid: { type: "mermaid", source: "graph TD\n  A[Collect] --> B[Clean]\n  B --> C[Model]", caption: "Pipeline", children: empty() },
  terminal: { type: "terminal", source: "$ python train.py\nepoch 1/3  loss 0.82\nepoch 2/3  loss 0.41\nepoch 3/3  loss 0.19\n\x1b[32mdone\x1b[0m", title: "zsh", caption: "Training run", children: empty() },
  drawing: { type: "drawing", shapes: DRAWING_SHAPE_EXAMPLE, strokes: [], caption: "System overview", children: empty() },
  barchart: { type: "barchart", chartType: "bar", title: "Revenue", labels: ["Q1", "Q2", "Q3"], datasets: [{ label: "2026", data: [12, 19, 15] }], yAxisLabel: "USD (m)", caption: "Quarterly revenue", children: empty() },
  plot: { type: "plot", functions: [{ expression: "sin(x)" }, { expression: "x^2/10" }], xMin: -6.28, xMax: 6.28, caption: "Two curves", children: empty() },
  column_group: {
    type: "column_group",
    children: [
      { type: "column", width: "50%", children: [{ type: "h3", children: [t("Before")] }, p(t("Manual review, two days."))] },
      { type: "column", width: "50%", children: [{ type: "h3", children: [t("After")] }, p(t("Automatic checks, an hour."))] },
    ],
  },
  column: { type: "column", width: "50%", children: [p(t("One side of a row."))] },
  footnoteDefinition: { type: "footnoteDefinition", identifier: "1", children: [p(t("Measured at room temperature."))] },
  footnoteReference: { type: "footnoteReference", identifier: "1", children: empty() },
  a: { type: "a", url: "https://example.com", children: [t("example.com")] },
  date: { type: "date", date: "2026-11-29", children: empty() },
  ref: { type: "ref", target: "figure-node-id", children: empty() },
  cite: { type: "cite", keys: ["smith2020"], locator: "p. 4", children: empty() },
  bibliography: {
    type: "bibliography",
    style: "ieee",
    entries: [{ key: "smith2020", type: "article", title: "A study of things", authors: ["Smith, Jane", "Doe, John"], year: 2020, venue: "Journal of Things", volume: "3", pages: "1-10", doi: "10.1000/xyz123" }],
    children: empty(),
  },
  theorem: { type: "theorem", kind: "theorem", title: "Monotone convergence", children: [p(t("Every bounded monotone sequence converges."))] },
  entry: { type: "entry", ...ENTRY_KIND_DEFINITIONS.problem.example, children: empty() },
}

const MARKDOWN = "In Underleaf Markdown"

/** How to write each block; agents should prefer the Markdown spelling where there is one. */
const NOTES: Readonly<Record<string, string>> = {
  p: `${MARKDOWN}: a paragraph. Lists are paragraphs with listStyleType (disc, decimal, todo) and indent 1, 2, …; write them as - item, 1. item, - [ ] task.`,
  blockquote: `${MARKDOWN}: > quoted text.`,
  hr: `${MARKDOWN}: a line of ---. Style one with setElementProperties: variant (solid, thick, double, dashed, dotted, space), color (rule, ink, accent), width (full, short).`,
  pagebreak: "Starts a new page. No Markdown spelling: a ```underleaf fence holding this node.",
  code_block: `${MARKDOWN}: a fenced code block with a language.`,
  table: `${MARKDOWN}: a GFM table, caption on a Table: line above it.`,
  equation: `${MARKDOWN}: $$ … $$ on their own lines; numbered automatically.`,
  inline_equation: `${MARKDOWN}: $…$ inside text.`,
  callout: `${MARKDOWN}: ::: {.callout variant="tip" icon="💡" title="Optional title"} text or blocks ::: . variant is info, warning, tip, note, success or error; one paragraph is stored as the callout's own text. Keep callouts for the few things readers must not miss.`,
  toc: "Table of contents built from the headings. No Markdown spelling: a ```underleaf fence holding this node.",
  img: `${MARKDOWN}: ![caption](url). Crop with setElementProperties crop {x, y, width, height} in source pixels.`,
  file: "An attached file; it prints as its name only.",
  mermaid: `${MARKDOWN}: a \`\`\`mermaid fence.`,
  terminal: `${MARKDOWN}: a \`\`\`terminal fence holding the raw text, ANSI colors included. Lines starting "$ " are commands, the rest is output. Attributes: title="…" theme="dark|light" chrome="mac|plain|none" caption="…".`,
  drawing: `${MARKDOWN}: a \`\`\`drawing fence of shapes (underleaf://guide/visuals).`,
  barchart: `${MARKDOWN}: a \`\`\`chart fence of JSON data (underleaf://guide/visuals).`,
  plot: `${MARKDOWN}: a \`\`\`plot fence of JSON (underleaf://guide/visuals).`,
  column_group: `Side-by-side columns. ${MARKDOWN}: ::: {.columns} holding one ::: {.column width="50%"} … ::: per column; widths are shares of the row (50%/50%, 66.67%/33.33%, three of 33.33%). Columns hold any blocks except other columns.`,
  column: "Only inside a column_group; see column_group.",
  footnoteDefinition: `${MARKDOWN}: [^1]: footnote text, referenced by [^1] in a paragraph.`,
  footnoteReference: `${MARKDOWN}: [^1] inside text.`,
  a: `${MARKDOWN}: [text](https://…).`,
  date: "An inline date chip, date as YYYY-MM-DD. No Markdown spelling: put it in a paragraph inside a ```underleaf fence, or write the date as text.",
  ref: `${MARKDOWN}: @node-id inside text; renders Figure 2, Table 1, Equation (3), Section 2.1.`,
  cite: `${MARKDOWN}: [@smith2020, p. 4] inside text.`,
  bibliography: `${MARKDOWN}: a \`\`\`bibtex fence.`,
  theorem: `${MARKDOWN}: ::: {.theorem title="Optional title"} blocks ::: ; kinds theorem, lemma, proposition, corollary, definition, remark, example, proof.`,
  entry: `${MARKDOWN}: an \`\`\`entry fence of JSON, "kind" first.`,
}

/** A full example node for `type` (with a placeholder ID), or a bare one for internal types. */
export function nodeExample(type: string): Example {
  return { id: "node-id", ...(EXAMPLES[type] ?? { type, children: empty() }) }
}

export function nodeNote(type: string): string | undefined {
  return NOTES[type]
}
