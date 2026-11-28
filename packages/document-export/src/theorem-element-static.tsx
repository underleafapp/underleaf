import { SlateElement, type SlateElementProps } from "platejs/static"
import { computeReferenceNumbering, type ReferenceNumbering } from "@underleaf/document-core/numbering"
import { THEOREM_ITALIC_KINDS, THEOREM_NAMES, theoremKindOf } from "@underleaf/document-core/theorem"

const numberings = new WeakMap<object, ReferenceNumbering>()

/** One numbering pass per document value, shared by every theorem in an export. */
function numberingOf(children: unknown): ReferenceNumbering | undefined {
  if (typeof children !== "object" || children === null) return undefined
  let numbering = numberings.get(children)
  if (!numbering) {
    numbering = computeReferenceNumbering(children)
    numberings.set(children, numbering)
  }
  return numbering
}

/**
 * Theorem-like block for HTML, Markdown-adjacent and read-only surfaces: a
 * bold "Lemma 3 (Title)." header, then the blocks. Numbers match the PDF.
 */
export function TheoremElementStatic(props: SlateElementProps) {
  const element = props.element as Record<string, unknown>
  const kind = theoremKindOf(element)
  const title = typeof element.title === "string" ? element.title.trim() : ""
  const id = typeof element.id === "string" ? element.id : undefined
  const proof = kind === "proof"
  const label = proof ? THEOREM_NAMES.proof : numberingOf((props.editor as { children?: unknown } | undefined)?.children)?.byId.get(id ?? "")?.label ?? THEOREM_NAMES[kind]
  const header = proof ? `${title || label}.` : `${label}${title ? ` (${title})` : ""}.`
  return (
    <SlateElement {...props} className="theorem" style={{ margin: "1em 0", fontStyle: THEOREM_ITALIC_KINDS.has(kind) ? "italic" : "normal" }}>
      <div data-theorem-header="" style={{ fontWeight: proof ? "normal" : "bold", fontStyle: proof ? "italic" : "normal" }}>{header}</div>
      {props.children}
      {proof ? <div data-theorem-qed="" style={{ textAlign: "right", fontStyle: "normal" }}>{"∎"}</div> : null}
    </SlateElement>
  )
}
