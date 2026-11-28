import type { CSSProperties } from "react"

// A chart block in the paper, one dataset drawn three ways. Each mode keeps
// its marks mounted and eases them in or out, so switching type reads as the
// same numbers changing shape, never a swap.

export type ChartMode = "none" | "bar" | "line" | "donut"

const DATA = [12, 19, 15, 27, 34, 46]
const LABELS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun"]
const COLORS = ["#2f8f86", "#4d74c9", "#c96442", "#d9a441", "#8a8f98", "#2b2b2b"]

const VW = 340
const VH = 160
const PAD = { l: 14, r: 14, t: 12, b: 26 }
const MAX = 50

export function ChartBlock({ mode, className }: { mode: ChartMode; className?: string }) {
  const iw = VW - PAD.l - PAD.r
  const ih = VH - PAD.t - PAD.b
  const band = iw / DATA.length
  const bw = band * 0.56
  const x = (i: number) => PAD.l + band * i + band / 2
  const y = (v: number) => PAD.t + ih - (v / MAX) * ih
  const base = PAD.t + ih
  const linePath = DATA.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(" ")
  const total = DATA.reduce((a, b) => a + b, 0)
  let acc = 0
  const r = 52
  const cx = VW / 2
  const cy = PAD.t + ih / 2 + 6
  return (
    <svg className={`pm-chart ${className ?? ""}`} viewBox={`0 0 ${VW} ${VH}`} width={VW} height={VH} data-mode={mode}>
      {/* grid + axis, shared by bar and line */}
      <g className="pm-chart-axes">
        {[0.25, 0.5, 0.75, 1].map((f) => (
          <line key={f} x1={PAD.l} x2={VW - PAD.r} y1={base - ih * f} y2={base - ih * f} stroke="#ececee" strokeWidth="1" />
        ))}
        <line x1={PAD.l} x2={VW - PAD.r} y1={base} y2={base} stroke="#c9c9cf" strokeWidth="1.2" />
        {LABELS.map((l, i) => (
          <text key={l} x={x(i)} y={VH - 8} textAnchor="middle" className="pm-chart-label">
            {l}
          </text>
        ))}
      </g>
      <g className="pm-chart-bars">
        {DATA.map((v, i) => (
          <rect key={i} x={x(i) - bw / 2} y={y(v)} width={bw} height={base - y(v)} rx="4" fill="#4d74c9" style={{ "--i": i, transformOrigin: `${x(i)}px ${base}px` } as CSSProperties} />
        ))}
      </g>
      <g className="pm-chart-line">
        <path d={`${linePath} L${x(DATA.length - 1)} ${base} L${x(0)} ${base} Z`} fill="#4d74c9" className="pm-chart-area" />
        <path d={linePath} pathLength={1} fill="none" stroke="#4d74c9" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" className="pm-chart-stroke" />
        {DATA.map((v, i) => (
          <circle key={i} cx={x(i)} cy={y(v)} r="3.6" fill="#fff" stroke="#4d74c9" strokeWidth="2" style={{ "--i": i, transformOrigin: `${x(i)}px ${y(v)}px` } as CSSProperties} />
        ))}
      </g>
      <g className="pm-chart-donut" transform={`rotate(-90 ${cx} ${cy})`}>
        {DATA.map((v, i) => {
          const frac = v / total
          const start = acc
          acc += frac
          return (
            <circle key={i} cx={cx} cy={cy} r={r} pathLength={1} fill="none" stroke={COLORS[i]} strokeWidth="26" style={{ "--i": i, "--frac": Math.max(0, frac - 0.006), strokeDashoffset: -start } as CSSProperties} />
          )
        })}
      </g>
      <g className="pm-chart-legend">
        {LABELS.map((l, i) => (
          <g key={l} transform={`translate(${i < 3 ? 14 : VW - 64}, ${40 + (i % 3) * 22})`} style={{ "--i": i } as CSSProperties}>
            <rect width="10" height="10" rx="3" fill={COLORS[i]} y="-9" />
            <text x="16" className="pm-chart-label" textAnchor="start">
              {l}
            </text>
          </g>
        ))}
      </g>
    </svg>
  )
}
