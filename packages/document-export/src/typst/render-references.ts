import type { TElement } from "platejs"
import { BIBLIOGRAPHY_NODE_DATA_SCHEMA, CITE_NODE_DATA_SCHEMA, REF_NODE_DATA_SCHEMA, REFERENCE_TARGET_KINDS } from "@underleaf/document-core/references"
import { hayagrivaSource } from "./hayagriva"
import type { TypstRenderContext } from "./types"
import { typstWriter } from "./typst-writer"

/**
 * References never emit Typst that can fail to compile: an unresolved ref
 * or unknown citation key would abort the whole document. Problems are
 * reported once, statically, by `referenceIssues`; here they render as a
 * visible marker instead.
 *
 * Every call ends with `;`: without it, prose such as "(left)" or "; see"
 * right after a ref would continue the Typst expression instead of being
 * text.
 */

const BROKEN_CONTENT = `text(fill: rgb("#b91c1c"))[??]`
const BROKEN = `#${BROKEN_CONTENT};`

function hash(value: string): string {
  let h = 0x811c9dc5
  for (let index = 0; index < value.length; index += 1) {
    h ^= value.charCodeAt(index)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h.toString(16).padStart(8, "0")
}

/**
 * Typst formats `@eq` as "Equation 2", dropping the "(2)" numbering; this
 * rule reuses the equation's own numbering (including \tag labels).
 */
export const EQUATION_REF_PREAMBLE = `#show ref: it => {
  let el = it.element
  if el != none and el.func() == math.equation and el.numbering != none {
    let num = numbering(el.numbering, ..counter(math.equation).at(el.location()))
    let sup = if it.supplement == auto { el.supplement } else { it.supplement }
    let body = if sup == none { num } else { [#sup~#num] }
    // Clickable like other refs, but not recolored by the link style.
    context { let fill = text.fill; link(el.location(), text(fill: fill, body)) }
  } else { it }
}`

/** Typst label for a node ID; IDs with other characters are hashed. */
export function nodeLabelName(id: string): string {
  return /^[A-Za-z0-9_-]{1,200}$/.test(id) ? `ul-${id}` : `ul-x${hash(id)}`
}

/** ` <label>` when a valid ref points at this node, otherwise nothing. */
export function referenceLabel(node: TElement, ctx: TypstRenderContext): string {
  const id = typeof node.id === "string" ? node.id : ""
  return id && ctx.references?.referenced.has(id) ? ` <${nodeLabelName(id)}>` : ""
}

export function isReferenced(node: TElement, ctx: TypstRenderContext): boolean {
  return referenceLabel(node, ctx) !== ""
}

export function renderRef(node: Record<string, unknown>, ctx: TypstRenderContext): string {
  const parsed = REF_NODE_DATA_SCHEMA.safeParse(node)
  const index = ctx.references
  if (!parsed.success || !index?.referenced.has(parsed.data.target)) return BROKEN
  const { target, form } = parsed.data
  const label = `label("${typstWriter.string(nodeLabelName(target))}")`
  const kind = REFERENCE_TARGET_KINDS[index.types.get(target) ?? ""]
  // Typst cannot reference an unnumbered heading; name it instead.
  if (form === "page") {
    return `#context if query(${label}).len() > 0 { link(${label})[#counter(page).at(${label}).first()] } else { ${BROKEN_CONTENT} };`
  }
  const reference = kind === "heading" && !ctx.options.publishing?.headingNumbering
    ? `link(${label})[${form === "number" ? typstWriter.text(index.headingText.get(target) || "section") : `Section “${typstWriter.text(index.headingText.get(target) || "section")}”`}]`
    : form === "number" ? `ref(${label}, supplement: none)` : `ref(${label})`
  // The target can still fail to render its label (an equation that falls back
  // to raw LaTeX, an image that cannot load). A missing label aborts the whole
  // compile, so resolve it in Typst and degrade to the broken marker instead.
  return `#context if query(${label}).len() > 0 { ${reference} } else { ${BROKEN_CONTENT} };`
}

export function renderCite(node: Record<string, unknown>, ctx: TypstRenderContext): string {
  const parsed = CITE_NODE_DATA_SCHEMA.safeParse(node)
  const known = ctx.references?.citationKeys
  if (!parsed.success || !known || parsed.data.keys.some((key) => !known.has(key))) return `#text(fill: rgb("#b91c1c"))[[?]];`
  const { keys, locator, form } = parsed.data
  return keys.map((key, index) => {
    const args = [`label("${typstWriter.string(key)}")`]
    if (form === "prose") args.push(`form: "prose"`)
    if (locator && index === keys.length - 1) args.push(`supplement: [${typstWriter.text(locator)}]`)
    return `#cite(${args.join(", ")});`
  }).join("")
}

export function renderBibliography(node: TElement, ctx: TypstRenderContext): string {
  const index = ctx.references
  // Extra bibliographies are reported statically and skipped: Typst allows one.
  if (!index || typeof node.id !== "string" || node.id !== index.bibliographyId) return ""
  const parsed = BIBLIOGRAPHY_NODE_DATA_SCHEMA.safeParse(node)
  if (!parsed.success || index.citedKeys.size === 0) return ""
  const title = parsed.data.title === undefined ? (index.bibliographyHeaded ? "" : "References") : parsed.data.title
  const args = [
    `bytes("${typstWriter.string(hayagrivaSource(parsed.data.entries))}")`,
    `title: ${title ? `[${typstWriter.text(title)}]` : "none"}`,
    `style: "${parsed.data.style ?? "ieee"}"`,
  ]
  return `#bibliography(${args.join(", ")})`
}
