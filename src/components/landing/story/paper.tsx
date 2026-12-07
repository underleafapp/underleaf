import katex from "katex"
import "katex/dist/katex.min.css"
import type { ReactNode } from "react"
import "./paper.css"

// The pretty things Underleaf makes, drawn as printed pages for the landing
// page. Everything is sized in em from one root size, so a page scales with
// its container, like the real page view.

function Tex({ tex, display }: { tex: string; display?: boolean }) {
  const html = katex.renderToString(tex, { throwOnError: false, displayMode: display })
  return <span className={display ? "pp-math pp-math-display" : "pp-math"} dangerouslySetInnerHTML={{ __html: html }} />
}

/** A sheet of paper that scales with its width. */
export function Sheet({ children, head, page, className, upto }: { children: ReactNode; head?: [string, string]; page?: number; className?: string; upto?: number }) {
  return (
    <div className={`pp-wrap ${className ?? ""}`}>
      <div className="pp" data-upto={upto}>
        {head && (
          <div className="pp-run">
            <span>{head[0]}</span>
            <span>{head[1]}</span>
          </div>
        )}
        {children}
        {page !== undefined && <div className="pp-num">{page}</div>}
      </div>
    </div>
  )
}

const FONT = "'EB Garamond Variable', Georgia, serif"

/** A boxed diagram: a tensor, its metadata, and the storage under it. */
export function TensorDiagram() {
  const cell = (x: number, y: number, n: number) => (
    <g key={n}>
      <rect x={x} y={y} width="31" height="29" rx="2" fill="#fff" stroke="#1f2a44" strokeWidth="1.4" />
      <text x={x + 15.5} y={y + 19.5} textAnchor="middle" fontSize="13" fill="#1f2a44" fontFamily={FONT}>{n}</text>
    </g>
  )
  return (
    <svg viewBox="0 0 360 232" className="pp-diagram" role="img" aria-label="A tensor view over one block of memory">
      <defs>
        <marker id="pp-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto">
          <path d="M0 1 L9 5 L0 9" fill="none" stroke="#1f2a44" strokeWidth="1.4" />
        </marker>
        <marker id="pp-arrow-red" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto">
          <path d="M0 1 L9 5 L0 9" fill="none" stroke="#d6472b" strokeWidth="1.4" />
        </marker>
      </defs>
      <rect x="22" y="10" width="136" height="94" rx="7" fill="#eaf1ff" stroke="#2c4a8a" strokeWidth="1.6" />
      <text x="90" y="30" textAnchor="middle" fontSize="12" fill="#1f2a44" fontFamily={FONT} letterSpacing="0.4">Tensor view (2 × 3)</text>
      {[1, 2, 3].map((n, i) => cell(31 + i * 31, 40, n))}
      {[4, 5, 6].map((n, i) => cell(31 + i * 31, 69, n))}
      <path d="M160 58 H208" stroke="#1f2a44" strokeWidth="1.4" fill="none" markerEnd="url(#pp-arrow)" />
      <rect x="212" y="10" width="126" height="94" rx="7" fill="#fff1e6" stroke="#d6472b" strokeWidth="1.6" />
      {["shape: (2, 3)", "stride: (3, 1)", "dtype: float32", "device: cuda:0"].map((t, i) => (
        <text key={t} x="226" y={36 + i * 19} fontSize="11.5" fill="#1f2a44" fontFamily="ui-monospace, Menlo, monospace">{t}</text>
      ))}
      <path d="M100 108 C 120 126, 150 134, 176 146" stroke="#d6472b" strokeWidth="1.4" strokeDasharray="4 3" fill="none" markerEnd="url(#pp-arrow-red)" />
      <text x="48" y="134" fontSize="10" fill="#d6472b" fontFamily={FONT} letterSpacing="0.5">offset + stride</text>
      <rect x="22" y="150" width="316" height="68" rx="7" fill="#eaf1ff" stroke="#2c4a8a" strokeWidth="1.6" />
      <text x="180" y="170" textAnchor="middle" fontSize="12" fill="#1f2a44" fontFamily={FONT} letterSpacing="0.4">Contiguous 1D storage (6 floats)</text>
      {[1, 2, 3, 4, 5, 6].map((n, i) => (
        <g key={n}>
          <rect x={42 + i * 46} y="180" width="46" height="26" fill="#fff" stroke="#1f2a44" strokeWidth="1.4" />
          <text x={65 + i * 46} y="198" textAnchor="middle" fontSize="13" fill="#1f2a44" fontFamily={FONT}>{n}</text>
        </g>
      ))}
    </svg>
  )
}

/** The first page: a figure, a numbered equation, and the text around them. */
export function TensorPage({ className, upto }: { className?: string; upto?: number }) {
  return (
    <Sheet className={className} upto={upto} head={["A Visual Guide to Tensors", "Memory, Views, and Broadcasting"]} page={3}>
      <h3 className="pp-h2"><span>2.1</span> Essential tensor attributes</h3>
      <figure className="pp-fig" data-step="1">
        <TensorDiagram />
        <figcaption><b>Figure 1.</b> A tensor’s shape and stride, kept apart from the one block of memory beneath.</figcaption>
      </figure>
      <p data-step="2">
        For element <Tex tex="(i,j)" /> in a tensor with stride <Tex tex="(s_0, s_1)" />, the flat index in storage is
      </p>
      <div className="pp-eq" data-step="2">
        <Tex display tex="\mathrm{index}(i,j)=\mathrm{offset}+i\cdot s_0+j\cdot s_1" />
        <span>(1)</span>
      </div>
      <p data-step="3">For a 2 × 3 matrix with stride <Tex tex="(3,1)" />, element <Tex tex="(1,2)" /> sits at position 5, which holds the value 6.</p>
    </Sheet>
  )
}

/** A theorem, its proof, a callout and a citation. */
export function TheoryPage({ className }: { className?: string }) {
  return (
    <Sheet className={className} head={["Sorting under noise", "Okafor and Lindqvist"]} page={4}>
      <h3 className="pp-h2"><span>3</span> Why noise costs so little</h3>
      <p>
        Suppose each comparison errs with probability <Tex tex="p<\tfrac12" />. Repeating it makes the error vanish, as Feige et al. <span className="pp-ref">[2]</span> show.
      </p>
      <div className="pp-thm">
        <p><b>Theorem 1</b> <i>(Amplification).</i> <i>Repeating a comparison <Tex tex="k" /> times lowers its error to <Tex tex="e^{-ck}" />.</i></p>
        <p className="pp-proof"><i>Proof.</i> By a Chernoff bound on the majority vote. <span>∎</span></p>
      </div>
      <div className="pp-eq">
        <Tex display tex="T(n)=\sum_{i=1}^{n}\frac{p_i}{1-2p_i}\,\log_2 n" />
        <span>(2)</span>
      </div>
      <div className="pp-callout">
        <b>Tip</b>
        <span>The bound is tight for every noise level below one half.</span>
      </div>
      <p>Figure 2 on the next page plots both regimes.</p>
    </Sheet>
  )
}

const BARS = [8, 9, 11, 14, 19, 27, 40, 61]

/** A chart, a table and a caption. */
export function ResultsPage({ className }: { className?: string }) {
  const max = maxOf(BARS)
  return (
    <Sheet className={className} head={["Sorting under noise", "Results"]} page={5}>
      <h3 className="pp-h2"><span>4</span> Results</h3>
      <figure className="pp-fig">
        <svg viewBox="0 0 360 150" className="pp-chart" role="img" aria-label="Comparisons per key as noise grows">
          {[30, 70, 110].map((y) => <line key={y} x1="34" x2="350" y1={y} y2={y} stroke="#e6e6ea" />)}
          <line x1="34" x2="350" y1="130" y2="130" stroke="#9a9aa3" />
          {BARS.map((value, i) => {
            const h = (value / max) * 104
            return <rect key={i} x={46 + i * 38} y={130 - h} width="24" height={h} rx="2.5" fill={i === BARS.length - 1 ? "#d96a2b" : "#2c4a8a"} opacity={i === BARS.length - 1 ? 1 : 0.85} />
          })}
          {["0", "0.1", "0.2", "0.3", "0.4", "0.45", "0.48", "0.5"].map((label, i) => (
            <text key={label} x={58 + i * 38} y="144" textAnchor="middle" fontSize="8.5" fill="#6b6b75" fontFamily={FONT}>{label}</text>
          ))}
          {["60", "30", "0"].map((label, i) => <text key={label} x="28" y={34 + i * 40} textAnchor="end" fontSize="8.5" fill="#6b6b75" fontFamily={FONT}>{label}</text>)}
        </svg>
        <figcaption><b>Figure 2.</b> Comparisons per key as the noise p grows.</figcaption>
      </figure>
      <table className="pp-table">
        <thead><tr><th>Noise p</th><th>Naive</th><th>Repeated</th><th>Saved</th></tr></thead>
        <tbody>
          <tr><td>0.10</td><td>14.2</td><td>9.1</td><td>36%</td></tr>
          <tr><td>0.30</td><td>41.8</td><td>19.4</td><td>54%</td></tr>
          <tr><td>0.45</td><td>212.0</td><td>61.3</td><td>71%</td></tr>
        </tbody>
      </table>
      <p className="pp-note"><sup>1</sup> Mean over 200 runs per row.</p>
    </Sheet>
  )
}

function maxOf(values: number[]): number {
  return values.reduce((a, b) => (b > a ? b : a), 0)
}
