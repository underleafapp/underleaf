// bun crates/underleaf-document/tests/gen-theme.ts
import { writeFileSync } from "node:fs"
import { applyStylePatch, styleIssues } from "../../../packages/document-core/src/theme"
import { applyStyleValues, builtInStyleById } from "../../../packages/document-core/src/style"
import { generateNativeDocumentOperation, validateNativeDocumentState } from "../../../packages/document-core/src/operations"

const issuesCases: Array<[unknown, unknown]> = [
  [undefined, undefined], ["report", undefined], ["scholarly", undefined], [5, undefined], [null, null],
  [undefined, { accent: "#fff" }], [undefined, { accent: "#ffffff" }], [undefined, { accent: " #1d4ed8 " }], [undefined, { accent: "red" }],
  [undefined, { surface: "slate", accent: "#111111" }], ["editorial", { surface: "midnight" }], [undefined, { surface: "navy" }],
  [undefined, { bodyFont: "playfair-display" }], [undefined, { headingFont: "playfair-display" }], [undefined, { bodyFont: "comic" }],
  [undefined, { corners: 3 }], [undefined, { color: "red" }], [undefined, { css: "x", margin: 1 }], [undefined, []], [undefined, "x"],
  [undefined, { surface: null, accent: null }], ["memo", { tableStyle: "grid", headingStyle: "bar", spacing: "airy" }],
  [undefined, { typeScale: "huge", spacing: "wide" }], [undefined, { monoFont: "inter" }], [undefined, { accent: "#fafafa", surface: "white" }],
  [undefined, { accent: "#101010", surface: "charcoal" }],
]
const patchCases: Array<{ publishing: Record<string, unknown>; patch: Record<string, unknown> }> = [
  { publishing: {}, patch: { theme: "report" } },
  { publishing: { theme: "report", style: { accent: "#ff0000" } }, patch: { theme: "memo" } },
  { publishing: { theme: "report", style: { accent: "#ff0000" } }, patch: { theme: null } },
  { publishing: { theme: "report" }, patch: { style: { accent: "#ff0000", corners: "round" } } },
  { publishing: { theme: "report", style: { accent: "#ff0000", corners: "round" } }, patch: { style: { accent: null } } },
  { publishing: { style: { corners: "soft" } }, patch: { style: { corners: "soft" } } },
  { publishing: { style: { corners: "round" } }, patch: { style: { corners: "soft" } } },
  { publishing: { style: { accent: "#ff0000" } }, patch: { style: null } },
  { publishing: { theme: "spec", fontSize: 12, pageNumbers: true }, patch: { theme: "editorial", style: { surface: "slate", accent: "#a5b4fc" } } },
  { publishing: { style: { bogus: 1, corners: "round", accent: "nope" } }, patch: { style: { spacing: "tight" } } },
]
const ops = patchCases.map(({ publishing, patch }) => {
  const theme = patch.theme
  const style = patch.style
  const sIssues = styleIssues(theme, style)
  let result: unknown = null
  if (sIssues.length === 0) {
    let themed = publishing
    if (theme !== undefined) {
      const definition = builtInStyleById(typeof theme === "string" ? theme : "classic")
      themed = definition ? applyStyleValues(publishing, definition.values, { id: definition.id, name: definition.name }) : applyStylePatch(publishing, { theme: theme as string | null })
    }
    if (style !== undefined) themed = applyStylePatch(themed, { style: style as Record<string, unknown> | null })
    result = themed
  }
  return { publishing, patch, has_theme: "theme" in patch, has_style: "style" in patch, result }
})
const state = (publishing: Record<string, unknown>) => ({ title: "T", content: [{ id: "a", type: "p", children: [{ text: "x" }] }], publishing, variables: [] })
const base = state({ fontSize: 11, theme: "report" })
const pubCases: unknown[] = [
  { publishing: { fontSize: 12 } }, { publishing: { fontSize: -1 } }, { publishing: { fontSize: "big" } }, { publishing: { margin: "huge" } },
  { publishing: { columns: 3 } }, { publishing: { columns: 2 } }, { publishing: { headingNumbering: null } }, { publishing: { headingNumbering: "none" } },
  { publishing: { headingNumbering: "x" } }, { publishing: { pageNumbers: null, header: null } }, { publishing: { theme: "nope" } },
  { publishing: { style: { accent: "#fff" } } }, { publishing: { style: { accent: "#ffffff" } } }, { publishing: { frontMatter: { title: "A", authors: [{ name: "B", orcid: "1234" }] } } },
  { publishing: { frontMatter: { title: "A", authors: [{ name: "B", email: "b@x.org", affiliations: [0] }], affiliations: ["MIT"] } } },
  { publishing: { frontMatter: { bogus: 1 } } }, { publishing: { maxPages: 0 } }, { publishing: { maxPages: 10 } }, { publishing: { watermark: "x".repeat(25) } },
  { publishing: { headerText: "x".repeat(121) } }, { publishing: { coverPage: { enabled: true } } }, { publishing: { coverPage: [] } }, { publishing: { custom: 1 } },
  { publishing: "no" }, { publishing: {}, extra: 1 }, {}, { publishing: { styleRef: { id: "builtin:x", name: "X" } } }, { publishing: { styleRef: { id: "" } } },
  { publishing: { pageNumberStart: 1.5 } }, { publishing: { equationNumbering: false, justify: true, chapterBreaks: true } },
]
const applied = pubCases.map((args) => {
  const r = generateNativeDocumentOperation("setPublishing", args as Record<string, unknown>, base as never)
  return { args, result: r }
})
const stateCases = [
  state({}), state({ fontSize: 0 }), state({ theme: "x" }), state({ style: { corners: "no" } }), state({ columns: 2, margin: "wide" }),
  state({ frontMatter: { title: "x", keywords: [""] } }), state({ unknown: { a: 1 } }),
]
const states = stateCases.map((s) => {
  const r = validateNativeDocumentState(s)
  return { state: s, ok: r.success, error: r.success ? null : r.error }
})
writeFileSync(new URL("./theme.json", import.meta.url), JSON.stringify({ issues: issuesCases.map(([theme, style]) => ({ theme: theme ?? null, has_theme: theme !== undefined, style: style ?? null, has_style: style !== undefined, result: styleIssues(theme, style) })), patches: ops, set_publishing: applied, states }, null, 1))
