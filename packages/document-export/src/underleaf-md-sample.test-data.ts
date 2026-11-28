import type { BibliographyEntry } from "@underleaf/document-core/references"

/** A realistic two-page paper in V2 shape, with web-editor style UUID IDs. */
let counter = 0
export function uuid(): string {
  counter += 1
  return `3f9c2a${counter.toString(16).padStart(2, "0")}-7b1e-4c52-9d0a-${counter.toString(16).padStart(12, "0")}`
}
const text = (value: string, marks: Record<string, boolean> = {}) => ({ text: value, ...marks })
const p = (...children: unknown[]) => ({ id: uuid(), type: "p", children })
const heading = (level: number, id: string, value: string) => ({ id, type: `h${level}`, children: [text(value)] })
const cite = (keys: string[], extra: Record<string, unknown> = {}) => ({ id: uuid(), type: "cite", keys, children: [text("")], ...extra })
const ref = (target: string, extra: Record<string, unknown> = {}) => ({ id: uuid(), type: "ref", target, children: [text("")], ...extra })
const math = (tex: string) => ({ id: uuid(), type: "inline_equation", texExpression: tex, children: [text("")] })
const cell = (kind: "th" | "td", value: string, align?: string) => ({
  id: uuid(), type: kind, children: [{ id: uuid(), type: "p", ...(align ? { align } : {}), children: [text(value)] }],
})
const row = (kind: "th" | "td", ...values: string[]) => ({ id: uuid(), type: "tr", children: values.map((value, index) => cell(kind, value, index ? "right" : undefined)) })

export const SAMPLE_BIBLIOGRAPHY: BibliographyEntry[] = [
  { key: "vaswani2017", type: "inproceedings", title: "Attention is all you need", authors: ["Vaswani, Ashish", "Shazeer, Noam", "Parmar, Niki"], year: 2017, venue: "Advances in Neural Information Processing Systems", pages: "5998-6008" },
  { key: "kingma2015", type: "inproceedings", title: "Adam: A method for stochastic optimization", authors: ["Kingma, Diederik P.", "Ba, Jimmy"], year: 2015, venue: "International Conference on Learning Representations" },
  { key: "he2016", type: "inproceedings", title: "Deep residual learning for image recognition", authors: ["He, Kaiming", "Zhang, Xiangyu", "Ren, Shaoqing", "Sun, Jian"], year: 2016, venue: "IEEE Conference on Computer Vision and Pattern Recognition", pages: "770-778", doi: "10.1109/CVPR.2016.90" },
  { key: "goodfellow2016", type: "book", title: "Deep Learning", authors: ["Goodfellow, Ian", "Bengio, Yoshua", "Courville, Aaron"], year: 2016, publisher: "MIT Press" },
  { key: "lecun2015", type: "article", title: "Deep learning", authors: ["LeCun, Yann", "Bengio, Yoshua", "Hinton, Geoffrey"], year: 2015, venue: "Nature", volume: "521", issue: "7553", pages: "436-444", doi: "10.1038/nature14539" },
]

export function samplePaper(): unknown[] {
  counter = 0
  return [
    heading(1, "title", "Scaling Residual Attention Networks"),
    p(text("We study how residual attention blocks scale with depth. Our "), text("main result", { bold: true }), text(" is a bound on the "), math("\\ell_2"), text(" drift of activations, "), text("verified", { italic: true }), text(" on three benchmarks [see "), ref("tab-results"), text("].")),
    heading(2, "sec-intro", "Introduction"),
    p(text("Attention-based models "), cite(["vaswani2017"]), text(" have displaced recurrent networks in most sequence tasks, and residual connections "), cite(["he2016"], { form: "prose" }), text(" made very deep stacks trainable. Prior surveys "), cite(["lecun2015", "goodfellow2016"]), text(" cover the background; we focus on optimisation.")),
    p(text("Section "), ref("sec-method", { form: "number" }), text(" introduces the model, and Section "), ref("sec-results", { form: "number" }), text(" evaluates it. Throughout, we follow "), cite(["goodfellow2016"], { locator: "ch. 8" }), text(" for notation.")),
    heading(2, "sec-method", "Method"),
    p(text("Let "), math("x_t"), text(" be the hidden state at layer "), math("t"), text(". We train with the objective in "), ref("eq-loss"), text(" using Adam "), cite(["kingma2015"]), text(".")),
    { id: "eq-loss", type: "equation", texExpression: "\\mathcal{L}(\\theta) = \\frac{1}{N} \\sum_{i=1}^{N} \\ell(f_\\theta(x_i), y_i)", children: [text("")] },
    p(text("The residual update, shown in "), ref("eq-update"), text(", keeps the Lipschitz constant bounded.")),
    { id: "eq-update", type: "equation", texExpression: "x_{t+1} = x_t + \\mathrm{Attn}(x_t) \\tag{R}", children: [text("")] },
    { id: "eq-bound", type: "equation", texExpression: "\\lVert x_{t+1} - x_t \\rVert_2 \\le \\epsilon \\, \\lVert x_t \\rVert_2", children: [text("")] },
    { id: "fig-arch", type: "img", url: "https://assets.example.org/figures/architecture.png", caption: [text("Architecture of a residual attention block.")], children: [text("")] },
    p(text("Figure "), ref("fig-arch", { form: "number" }), text(" sketches one block; it uses "), text("layer normalisation", { code: true }), text(" before the attention sublayer.")),
    { id: uuid(), type: "p", listStyleType: "disc", indent: 1, children: [text("Depth 12 to 96 layers")] },
    { id: uuid(), type: "p", listStyleType: "disc", indent: 1, children: [text("Width 512 to 2048")] },
    { id: uuid(), type: "p", listStyleType: "disc", indent: 2, children: [text("Heads fixed at 8")] },
    { id: uuid(), type: "p", listStyleType: "decimal", indent: 1, listStart: 1, children: [text("Warm up for 4k steps")] },
    { id: uuid(), type: "p", listStyleType: "decimal", indent: 1, listStart: 2, children: [text("Decay with cosine schedule")] },
    heading(2, "sec-results", "Results"),
    p(text("Accuracy and drift for each configuration are reported in "), ref("tab-results"), text(". Drift stays below the bound of "), math("0.05"), text(" at every depth"), { id: uuid(), type: "footnoteReference", identifier: "1", children: [text("")] }, text(".")),
    {
      id: "tab-results", type: "table", caption: [text("Accuracy and drift by depth.")],
      children: [row("th", "Depth", "Accuracy", "Drift"), row("td", "12", "81.2", "0.021"), row("td", "48", "84.7", "0.033"), row("td", "96", "85.9", "0.047")],
    },
    { id: uuid(), type: "code_block", lang: "python", children: ["def drift(x, y):", "    return (x - y).norm() / x.norm()"].map((line) => ({ id: uuid(), type: "code_line", children: [text(line)] })) },
    p(text("These results agree with "), cite(["lecun2015"], { form: "prose" }), text(" and extend them to depths "), cite(["he2016"], { locator: "p. 772" }), text(" could not reach.")),
    { id: uuid(), type: "blockquote", children: [{ id: uuid(), type: "p", children: [text("Depth is not free; it is paid for in stability.")] }] },
    { id: uuid(), type: "footnoteDefinition", identifier: "1", children: [{ id: uuid(), type: "p", children: [text("Drift is measured on the validation split.")] }] },
    heading(2, "sec-conclusion", "Conclusion"),
    p(text("Residual attention networks scale predictably when the update is normalised, as predicted by "), ref("eq-bound"), text(".")),
    { id: "bibliography", type: "bibliography", style: "ieee", entries: SAMPLE_BIBLIOGRAPHY, children: [text("")] },
  ]
}
