import type { Value } from "platejs"

/**
 * Curated Plate value exercising the native kit node set. Shared fixture for
 * route hydration tests and (later) the static viewer acceptance checks —
 * dependency-free so test modules can import it without pulling the editor.
 */
export const sampleDocumentValue: Value = [
  {
    id: "sample-toc",
    type: "toc",
    children: [{ text: "" }],
  },
  {
    id: "sample-h1",
    type: "h1",
    children: [{ text: "Welcome to Underleaf" }],
  },
  {
    id: "sample-p1",
    type: "p",
    children: [
      { text: "This is a " },
      { text: "Plate-native", bold: true },
      { text: " document. Try " },
      { text: "everything", italic: true },
      { text: ": type " },
      { text: "/", code: true },
      { text: " for commands, select text for the floating toolbar, or paste rich content." },
    ],
  },
  {
    id: "sample-h2",
    type: "h2",
    children: [{ text: "Lists" }],
  },
  {
    id: "sample-ul-1",
    type: "p",
    indent: 1,
    listStyleType: "disc",
    children: [{ text: "Bulleted item" }],
  },
  {
    id: "sample-ul-2",
    type: "p",
    indent: 2,
    listStyleType: "disc",
    children: [{ text: "Nested item" }],
  },
  {
    id: "sample-ol-1",
    type: "p",
    indent: 1,
    listStyleType: "decimal",
    children: [{ text: "Numbered step" }],
  },
  {
    id: "sample-todo-1",
    type: "p",
    indent: 1,
    listStyleType: "todo",
    checked: true,
    children: [{ text: "Ship PR 1" }],
  },
  {
    id: "sample-h2b",
    type: "h2",
    children: [{ text: "Quote and callout" }],
  },
  {
    id: "sample-quote",
    type: "blockquote",
    children: [
      {
        type: "p",
        children: [{ text: "Plate owns the document. Underleaf owns the product." }],
      },
    ],
  },
  {
    id: "sample-callout",
    type: "callout",
    icon: "💡",
    backgroundColor: "#f6f8fa",
    children: [
      {
        type: "p",
        children: [{ text: "A callout — click the icon to change it." }],
      },
    ],
  },
  {
    id: "sample-h2c",
    type: "h2",
    children: [{ text: "Code" }],
  },
  {
    id: "sample-code",
    type: "code_block",
    lang: "ts",
    children: [
      { type: "code_line", children: [{ text: "const doc = editor.children" }] },
      { type: "code_line", children: [{ text: "save(doc)" }] },
    ],
  },
  {
    id: "sample-h2d",
    type: "h2",
    children: [{ text: "Table" }],
  },
  {
    id: "sample-table",
    type: "table",
    children: [
      {
        id: "sample-table-row-1",
        type: "tr",
        children: [
          {
            id: "sample-table-cell-1",
            type: "th",
            children: [{ type: "p", children: [{ text: "Format" }] }],
          },
          {
            id: "sample-table-cell-2",
            type: "th",
            children: [{ type: "p", children: [{ text: "Status" }] }],
          },
        ],
      },
      {
        id: "sample-table-row-2",
        type: "tr",
        children: [
          {
            id: "sample-table-cell-3",
            type: "td",
            children: [{ type: "p", children: [{ text: "Markdown" }] }],
          },
          {
            id: "sample-table-cell-4",
            type: "td",
            children: [{ type: "p", children: [{ text: "Import/export" }] }],
          },
        ],
      },
    ],
  },
  {
    id: "sample-h2e",
    type: "h2",
    children: [{ text: "Math" }],
  },
  {
    id: "sample-equation",
    type: "equation",
    texExpression: "E = mc^2",
    children: [{ text: "" }],
  },
  {
    id: "sample-p-link",
    type: "p",
    children: [
      { text: "Inline math like " },
      {
        type: "inline_equation",
        texExpression: "\\int_0^\\infty e^{-x^2}\\,dx",
        children: [{ text: "" }],
      },
      { text: " works too, plus a " },
      {
        type: "a",
        url: "https://platejs.org",
        target: "_blank",
        children: [{ text: "link to Plate" }],
      },
      { text: "." },
    ],
  },
]
