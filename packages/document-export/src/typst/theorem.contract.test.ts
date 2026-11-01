import { describe, expect, it } from "vitest"
import { CONTENT_SCHEMA } from "@underleaf/document-core/schema"
import { referenceIssues } from "@underleaf/document-core/references"
import { compileDocument, heading, p, ref, text, theorem, equation, type Node } from "./contract-harness.test-data"

const para = (id: string, value: string) => p(id, text(value))

describe("theorem blocks", () => {
  it("numbers theorem-like kinds amsthm style and prints the header, body and proof mark", async () => {
    const nodes: Node[] = [
      theorem("thm1", "theorem", [para("t1p", "Every bounded sequence has a convergent subsequence.")], { title: "Bolzano" }),
      theorem("lem1", "lemma", [para("l1p", "A lemma statement.")]),
      theorem("def1", "definition", [para("d1p", "A definition.")], { title: "Compact" }),
      theorem("rem1", "remark", [para("r1p", "A remark.")]),
      theorem("ex1", "example", [para("e1p", "An example.")]),
      theorem("cor1", "corollary", [para("c1p", "A corollary.")]),
      theorem("def2", "definition", [para("d2p", "Another definition.")]),
      theorem("prf1", "proof", [para("p1p", "Trivial by induction.")]),
      theorem("prf2", "proof", [para("p2p", "Obvious."), equation("pe", "a = b")], { title: "Proof of Theorem 1" }),
    ]
    expect(CONTENT_SCHEMA.safeParse(nodes).success).toBe(true)
    const result = await compileDocument(nodes)
    expect(result.diagnostics).toEqual([])
    const { compact } = result
    for (const expected of [
      "Theorem1(Bolzano).Everybounded", "Lemma2.Alemmastatement.", "Definition1(Compact).Adefinition.", "Remark1.Aremark.",
      "Example1.Anexample.", "Corollary3.Acorollary.", "Definition2.Anotherdefinition.", "Proof.Trivialbyinduction.∎", "ProofofTheorem1.Obvious.",
    ]) expect(compact, expected).toContain(expected)
    // The proof that ends in a display equation gets its own right-aligned mark.
    expect(compact.indexOf("(1)")).toBeLessThan(compact.lastIndexOf("∎"))
    expect(compact.match(/∎/g)).toHaveLength(2)
    // Theorem bodies are italic and definition bodies upright (PDF font names).
    expect(result.source).toContain('#set text(style: "italic")')
  })

  it("makes numbered theorems referenceable and proofs not", async () => {
    const nodes: Node[] = [
      heading("intro", 1, "Intro"),
      theorem("thm1", "theorem", [para("a", "Statement.")]),
      theorem("lem1", "lemma", [para("b", "Statement.")]),
      theorem("def1", "definition", [para("c", "Statement.")]),
      theorem("prf", "proof", [para("d", "Proof text.")]),
      p("use", text("See "), ref("thm1"), text(", "), ref("lem1"), text(", "), ref("def1"), text(" and "), ref("lem1", "number"), text(".")),
      p("bad", ref("prf")),
    ]
    const issues = referenceIssues(nodes)
    expect(issues.map((issue) => [issue.code, issue.blockId])).toEqual([["reference-unsupported-target", "bad"]])
    const result = await compileDocument(nodes)
    expect(result.compact).toContain("SeeTheorem1,Lemma2,Definition1and2.")
    // The unsupported proof ref degrades to the visible marker instead of aborting the compile.
    expect(result.compact).toContain("??")
  })

  it("keeps a theorem inside a container inert for page breaks and still numbers it", async () => {
    const nodes: Node[] = [
      { id: "box", type: "callout", children: [theorem("inner", "theorem", [para("a", "Inner."), { id: "brk", type: "pagebreak", children: [text("")] }])] },
      theorem("after", "theorem", [para("b", "After.")]),
      p("use", ref("after")),
    ]
    const result = await compileDocument(nodes)
    expect(result.compact).toContain("Theorem1.Inner.")
    expect(result.compact).toContain("Theorem2.After.")
    expect(result.compact).toContain("Theorem2")
  })

  it("renders hostile titles and an empty theorem as inert text", async () => {
    const result = await compileDocument([theorem("t", "theorem", [], { title: "#panic() $x$ ]" }), theorem("u", "proof", [])], {})
    expect(result.compact).toContain("Theorem1(#panic()$x$]).")
    expect(result.compact).toContain("Proof.")
  })
})
