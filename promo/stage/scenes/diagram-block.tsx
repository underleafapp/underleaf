import type { CSSProperties } from "react"

// A flowchart block that draws itself: boxes rise in, then each arrow is
// drawn from the box it leaves, in order.

const NODES: Array<[string, number]> = [
  ["Noisy keys", 0],
  ["Compare", 1],
  ["Sorted", 2],
]

export function DiagramBlock({ show }: { show: boolean }) {
  const bw = 86
  const bh = 40
  const gap = 26
  const y = 22
  const x = (i: number) => 4 + i * (bw + gap)
  return (
    <svg className="pm-diagram" viewBox="0 0 314 104" data-on={show || undefined}>
      <defs>
        <marker id="pm-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M1 1 9 5 1 9" fill="none" stroke="#2b2b2b" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </marker>
      </defs>
      {NODES.map(([label, i]) => (
        <g key={label} className="pm-node" style={{ "--i": i } as CSSProperties}>
          <rect x={x(i)} y={y} width={bw} height={bh} rx="10" fill={i === 1 ? "#eef3fb" : "#fff"} stroke={i === 1 ? "#4d74c9" : "#2b2b2b"} strokeWidth="1.5" />
          <text x={x(i) + bw / 2} y={y + bh / 2 + 4.5} textAnchor="middle" className="pm-node-label">
            {label}
          </text>
        </g>
      ))}
      {[0, 1].map((i) => (
        <path key={i} className="pm-edge" style={{ "--i": i } as CSSProperties} d={`M${x(i) + bw + 3} ${y + bh / 2} H${x(i + 1) - 4}`} pathLength={1} fill="none" stroke="#2b2b2b" strokeWidth="1.5" markerEnd="url(#pm-arrow)" />
      ))}
      {/* a retry loop under Compare */}
      <path className="pm-edge" style={{ "--i": 2 } as CSSProperties} d={`M${x(1) + bw * 0.7} ${y + bh + 3} C ${x(1) + bw * 0.8} ${y + bh + 34}, ${x(1) + bw * 0.2} ${y + bh + 34}, ${x(1) + bw * 0.3} ${y + bh + 5}`} pathLength={1} fill="none" stroke="#2b2b2b" strokeWidth="1.5" markerEnd="url(#pm-arrow)" />
    </svg>
  )
}
