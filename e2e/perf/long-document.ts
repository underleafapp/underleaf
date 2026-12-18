import { h, p, type Node } from "../support/app"
import { heartDocument } from "../support/layout"

/** The guide's own ids would repeat in each copy; the harness gives every node a new one. */
function withoutIds(nodes: unknown[]): unknown[] {
  return nodes.map((node) => {
    if (!node || typeof node !== "object" || "text" in node) return node
    const { id: _id, children, ...rest } = node as Node
    return { ...rest, ...(children ? { children: withoutIds(children) } : {}) }
  })
}

/** A long document: the agent's guide (figures, tables, charts) ten times, with a run of text between. */
export function longDocument(): Node[] {
  const guide = heartDocument().content
  const out: Node[] = []
  for (let part = 1; part <= 10; part++) {
    out.push(h(1, `Part ${part}`))
    for (let line = 0; line < 30; line++) out.push(p(`Paragraph ${part}.${line}: the quick brown fox jumps over the lazy dog while the editor keeps every page in place and the text flows on.`))
    out.push(p("A point", { listStyleType: "disc", indent: 1 }))
    out.push(...(withoutIds(structuredClone(guide)) as Node[]))
  }
  return out
}
