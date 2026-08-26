import type { Value } from "platejs"

/**
 * The golden test document (plan §35): one curated Plate value exercising
 * every supported native feature. Acceptance fixture for markdown/HTML/DOCX
 * export round trips today; the Typst serializer joins in PR 6 and custom
 * Underleaf nodes (mermaid, problem, chart…) extend it in later phases.
 */
export const goldenDocumentValue: Value = [
  {
    id: "golden-h1",
    type: "h1",
    children: [{ text: "Golden document" }],
  },
  {
    id: "golden-p-marks",
    type: "p",
    children: [
      { text: "Plain text with " },
      { text: "bold", bold: true },
      { text: ", " },
      { text: "italic", italic: true },
      { text: ", " },
      { text: "underline", underline: true },
      { text: ", " },
      { text: "strikethrough", strikethrough: true },
      { text: ", " },
      { text: "highlight", highlight: true },
      { text: " and " },
      { text: "inline-code", code: true },
      { text: ", plus a " },
      {
        type: "a",
        url: "https://underleaf.dev",
        target: "_blank",
        children: [{ text: "link" }],
      },
      { text: "." },
    ],
  },
  {
    id: "golden-h2-lists",
    type: "h2",
    children: [{ text: "Lists" }],
  },
  {
    id: "golden-ul-1",
    type: "p",
    indent: 1,
    listStyleType: "disc",
    children: [{ text: "Bullet one" }],
  },
  {
    id: "golden-ul-2",
    type: "p",
    indent: 2,
    listStyleType: "disc",
    children: [{ text: "Nested bullet" }],
  },
  {
    id: "golden-ul-3",
    type: "p",
    indent: 1,
    listStyleType: "disc",
    children: [{ text: "Bullet two" }],
  },
  {
    id: "golden-ol-1",
    type: "p",
    indent: 1,
    listStyleType: "decimal",
    children: [{ text: "Numbered step" }],
  },
  {
    id: "golden-todo-1",
    type: "p",
    indent: 1,
    listStyleType: "todo",
    checked: true,
    children: [{ text: "Shipped task" }],
  },
  {
    id: "golden-todo-2",
    type: "p",
    indent: 1,
    listStyleType: "todo",
    checked: false,
    children: [{ text: "Open task" }],
  },
  {
    id: "golden-h2-blocks",
    type: "h2",
    children: [{ text: "Blocks" }],
  },
  {
    id: "golden-quote",
    type: "blockquote",
    children: [
      { type: "p", children: [{ text: "A quoted line." }] },
    ],
  },
  {
    id: "golden-callout",
    type: "callout",
    icon: "💡",
    backgroundColor: "#f6f8fa",
    children: [
      { type: "p", children: [{ text: "A callout with an icon." }] },
    ],
  },
  {
    id: "golden-hr",
    type: "hr",
    children: [{ text: "" }],
  },
  {
    id: "golden-image",
    type: "img",
    url: "https://underleaf.dev/assets/figure.png",
    children: [{ text: "" }],
  },
  {
    id: "golden-h2-code",
    type: "h2",
    children: [{ text: "Code and data" }],
  },
  {
    id: "golden-code",
    type: "code_block",
    lang: "ts",
    children: [
      { type: "code_line", children: [{ text: "const doc = editor.children" }] },
      { type: "code_line", children: [{ text: "save(doc)" }] },
    ],
  },
  {
    id: "golden-table",
    type: "table",
    children: [
      {
        id: "golden-table-row-1",
        type: "tr",
        children: [
          { id: "golden-th-1", type: "th", children: [{ type: "p", children: [{ text: "Format" }] }] },
          { id: "golden-th-2", type: "th", children: [{ type: "p", children: [{ text: "Round trip" }] }] },
        ],
      },
      {
        id: "golden-table-row-2",
        type: "tr",
        children: [
          { id: "golden-td-1", type: "td", children: [{ type: "p", children: [{ text: "Markdown" }] }] },
          { id: "golden-td-2", type: "td", children: [{ type: "p", children: [{ text: "Yes" }] }] },
        ],
      },
    ],
  },
  {
    id: "golden-h2-math",
    type: "h2",
    children: [{ text: "Math" }],
  },
  {
    id: "golden-equation",
    type: "equation",
    texExpression: "E = mc^2",
    children: [{ text: "" }],
  },
  {
    id: "golden-p-inline-math",
    type: "p",
    children: [
      { text: "Inline math " },
      { type: "inline_equation", texExpression: "a^2 + b^2 = c^2", children: [{ text: "" }] },
      { text: " inside a paragraph." },
    ],
  },
  {
    id: "golden-h2-custom",
    type: "h2",
    children: [{ text: "Custom and academic" }],
  },
  {
    id: "golden-pagebreak",
    type: "pagebreak",
    children: [{ text: "" }],
  },
  {
    id: "golden-mermaid",
    type: "mermaid",
    source: "graph TD\n  A[Start] --> B(Process)",
    theme: "default",
    caption: "A mermaid flow",
    children: [{ text: "" }],
  },
  {
    id: "golden-drawing",
    type: "drawing",
    strokes: [],
    caption: "A sketch",
    children: [{ text: "" }],
  },
  {
    id: "golden-chart",
    type: "barchart",
    title: "Quarterly Revenue",
    labels: ["Q1", "Q2", "Q3"],
    datasets: [{ label: "Revenue", data: [100, 150, 220] }],
    caption: "Revenue Chart",
    children: [{ text: "" }],
  },
  {
    id: "golden-problem",
    type: "problem",
    number: "1",
    children: [
      {
        id: "golden-prob-q",
        type: "problem_question",
        children: [
          {
            type: "p",
            children: [{ text: "Calculate the energy released." }],
          },
        ],
      },
      {
        id: "golden-prob-s",
        type: "problem_solution",
        children: [
          {
            type: "p",
            children: [{ text: "Using Einstein's relation, we find " }, { type: "inline_equation", texExpression: "E = mc^2", children: [{ text: "" }] }, { text: "." }],
          },
        ],
      },
    ],
  },
  {
    id: "golden-definition",
    type: "definition",
    title: "Definition 1: Conservation of Energy",
    children: [
      {
        type: "p",
        children: [{ text: "Energy cannot be created or destroyed." }],
      },
    ],
  },
]

