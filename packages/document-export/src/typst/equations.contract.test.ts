import path from "node:path"
import { NodeCompiler } from "@myriaddreamin/typst-ts-node-compiler"
import type { Value } from "platejs"
import { describe, expect, it } from "vitest"
import { TYPST_MATH_IDENTIFIERS, TYPST_MATH_SCOPE_VERSION } from "./math-scope.generated"
import { unknownMathIdentifiers } from "./math-identifiers"
import { plateToTypst } from "./serialize-document"

/**
 * Equation contract: no LaTeX an agent writes can fail the document's
 * compile. Each expression either converts, or falls back to visible source
 * with an error on its own block. KNOWN_FALLBACKS pins today's gaps so a
 * converter change that loses coverage fails loudly.
 */

const FONT_DIRECTORY = path.resolve(__dirname, "../../../../public/fonts/catalog")

const CORPUS: string[] = [
  String.raw`a^2 + b^2 = c^2`,
  String.raw`\frac{a}{b} + \sqrt{x^2 + 1} - \sqrt[3]{y}`,
  String.raw`\sum_{i=1}^{n} x_i^2`,
  String.raw`\prod_{k=1}^{K} p_k`,
  String.raw`\int_{0}^{1} f(x)\,dx`,
  String.raw`\iint_{D} g(x, y)\, dA`,
  String.raw`\oint_{C} \mathbf{F} \cdot d\mathbf{r}`,
  String.raw`\lim_{n \to \infty} \left(1 + \frac{1}{n}\right)^n = e`,
  String.raw`\mathbb{E}[X] = \int_{-\infty}^{\infty} x f(x)\,dx`,
  String.raw`\operatorname{Var}(X) = \mathbb{E}[X^2] - \mathbb{E}[X]^2`,
  String.raw`\Pr(A \mid B) = \frac{\Pr(B \mid A)\Pr(A)}{\Pr(B)}`,
  String.raw`x \sim \mathcal{N}(\mu, \sigma^2)`,
  String.raw`\hat{\theta} = \arg\max_{\theta} \log p(x \mid \theta)`,
  String.raw`\operatorname{argmax}_{\theta} \mathcal{L}(\theta)`,
  String.raw`\nabla_\theta J = \mathbb{E}_{\pi}\left[\nabla \log \pi(a|s) Q(s,a)\right]`,
  String.raw`\mathrm{softmax}(z)_i = \frac{e^{z_i}}{\sum_j e^{z_j}}`,
  String.raw`\mathcal{L} = -\sum_{c} y_c \log \hat{y}_c`,
  String.raw`\| w \|_2^2 + \lambda \| w \|_1`,
  String.raw`\lVert x - y \rVert`,
  String.raw`\left\| A x - b \right\|_2`,
  String.raw`|x| \leq \epsilon`,
  String.raw`\lvert z \rvert = 1`,
  String.raw`\langle u, v \rangle = \sum_i u_i v_i`,
  String.raw`\mathbf{A}\mathbf{x} = \mathbf{b}`,
  String.raw`\boldsymbol{\mu} = \frac{1}{N} \sum_n \boldsymbol{x}_n`,
  String.raw`A^{\top} A = I`,
  String.raw`A^{-1} = \frac{1}{\det A} \operatorname{adj}(A)`,
  String.raw`\operatorname{tr}(AB) = \operatorname{tr}(BA)`,
  String.raw`\begin{pmatrix} 1 & 0 \\ 0 & 1 \end{pmatrix}`,
  String.raw`\begin{bmatrix} a & b \\ c & d \end{bmatrix}`,
  String.raw`\begin{bmatrix} a_{11} & \cdots & a_{1n} \\ \vdots & \ddots & \vdots \\ a_{m1} & \cdots & a_{mn} \end{bmatrix}`,
  String.raw`\begin{vmatrix} a & b \\ c & d \end{vmatrix} = ad - bc`,
  String.raw`f(x) = \begin{cases} 1 & x > 0 \\ 0 & \text{otherwise} \end{cases}`,
  String.raw`\begin{aligned} a &= b + c \\ d &= e - f \end{aligned}`,
  String.raw`\begin{align} x &= 1 \\ y &= 2 \end{align}`,
  String.raw`\binom{n}{k} = \frac{n!}{k!(n-k)!}`,
  String.raw`\forall x \in \mathbb{R}^n, \exists y \in \mathbb{Z}`,
  String.raw`A \subseteq B \cup C, \quad A \cap B = \emptyset`,
  String.raw`f: \mathbb{R} \to \mathbb{R}, \; x \mapsto x^2`,
  String.raw`a \approx b, \; c \neq d, \; e \equiv f \pmod{n}`,
  String.raw`x \leq y \geq z \ll w \gg v`,
  String.raw`\alpha, \beta, \gamma, \Delta, \Omega, \varepsilon, \varphi`,
  String.raw`\partial_t u = \kappa \nabla^2 u`,
  String.raw`\frac{\partial^2 f}{\partial x \partial y}`,
  String.raw`\frac{d}{dx} e^{x} = e^{x}`,
  String.raw`\dot{x} = A x + B u, \quad \ddot{q} = -\omega^2 q`,
  String.raw`\tilde{x}, \bar{y}, \vec{v}, \overline{AB}, \underline{z}`,
  String.raw`\widehat{f}(\xi) = \int f(x) e^{-2\pi i x \xi} dx`,
  String.raw`\underbrace{a + b}_{c} + \overbrace{d + e}^{f}`,
  String.raw`\overset{\text{def}}{=}`,
  String.raw`\stackrel{?}{=}`,
  String.raw`\log_2 n, \ln x, \exp(x), \sin\theta, \cos\phi`,
  String.raw`\max_{i} x_i, \min_{j} y_j, \sup S, \inf T`,
  String.raw`O(n \log n)`,
  String.raw`\mathcal{O}(n^2)`,
  String.raw`P = NP \Rightarrow \bot`,
  String.raw`a \cdot b \times c \div d \pm e \mp f`,
  String.raw`\lceil x \rceil + \lfloor y \rfloor`,
  String.raw`x_1, x_2, \ldots, x_n`,
  String.raw`1 + 2 + \cdots + n = \frac{n(n+1)}{2}`,
  String.raw`\text{loss} = \text{MSE}(y, \hat{y})`,
  String.raw`\mathrm{d}x`,
  String.raw`\mathbb{1}[x > 0]`,
  String.raw`\sigma(x) = \frac{1}{1 + e^{-x}}`,
  String.raw`\mathrm{KL}(p \,\|\, q) = \sum_x p(x) \log \frac{p(x)}{q(x)}`,
  String.raw`h_t = \tanh(W_h h_{t-1} + W_x x_t + b)`,
  String.raw`\mathrm{Attention}(Q, K, V) = \mathrm{softmax}\left(\frac{Q K^\top}{\sqrt{d_k}}\right) V`,
  String.raw`\newcommand{\R}{\mathbb{R}} x \in \R`,
  String.raw`\xrightarrow{f} \hookrightarrow \twoheadrightarrow`,
  String.raw`\mathfrak{g}, \mathscr{L}, \mathsf{T}`,
]

/** Expressions that currently fall back to raw source; each is a tracked gap. */
const KNOWN_FALLBACKS = new Set<string>([
  // Macro definitions are not supported; write the expansion instead.
  String.raw`\newcommand{\R}{\mathbb{R}} x \in \R`,
])

function compileCorpus(): { failedIndexes: number[]; compiled: boolean } {
  const nodes = CORPUS.map((tex, index) => ({ id: `eq${index}`, type: "equation", texExpression: tex, children: [{ text: "" }] }))
  const { source, diagnostics } = plateToTypst(nodes as Value)
  const compiler = NodeCompiler.create({ workspace: "/", fontArgs: [{ fontPaths: [FONT_DIRECTORY] }] })
  try {
    compiler.addSource("/main.typ", source)
    const result = compiler.compile({ mainFilePath: "/main.typ" })
    const error = result.takeDiagnostics()
    if (!result.result) throw new Error(`Corpus failed to compile: ${JSON.stringify(error ? compiler.fetchDiagnostics(error) : [])}`)
    const failedIndexes = diagnostics
      .filter((diagnostic) => diagnostic.severity === "error" && diagnostic.blockId?.startsWith("eq"))
      .map((diagnostic) => Number(diagnostic.blockId!.slice(2)))
    return { failedIndexes, compiled: true }
  } finally {
    compiler.evictCache(0)
  }
}

describe("equation contract", () => {
  it("compiles every corpus expression in one document, falling back only where pinned", () => {
    const { failedIndexes, compiled } = compileCorpus()
    expect(compiled).toBe(true)
    expect(failedIndexes.map((index) => CORPUS[index]).sort()).toEqual([...KNOWN_FALLBACKS].sort())
  })

  it("matches the identifier list of the bundled Typst compiler", () => {
    const compiler = NodeCompiler.create({ workspace: "/" })
    compiler.addSource("/scope.typ", `#metadata((names: dictionary(math).keys() + dictionary(sym).keys(), version: str(sys.version))) <scope>`)
    const result = compiler.compile({ mainFilePath: "/scope.typ" })
    const [{ names, version }] = compiler.query(result.result!, { selector: "<scope>", field: "value" }) as Array<{ names: string[]; version: string }>
    // On mismatch, run: node scripts/typst/generate-math-scope.mjs
    expect(version).toBe(TYPST_MATH_SCOPE_VERSION)
    expect([...TYPST_MATH_IDENTIFIERS].sort()).toEqual([...new Set(names)].sort())
  })

  it("flags only multi-letter names Typst cannot resolve", () => {
    expect(unknownMathIdentifiers(`lr(|| x ||) + lVert y rVert + frac(a, b) + arrow.r.long + "lVert" + #none + x y + mat(delim: "[", a, b) // a comment
foobar`)).toEqual(["lVert", "rVert", "foobar"])
  })
})
