import type { CSSProperties, ReactNode } from "react"
import { Check } from "@/vendor/stageshow/kit/parts/Check"
import { Caret } from "@/vendor/stageshow/kit/window"
import { DoodleAvatar } from "./doodle-avatar"

export { DoodleAvatar }

/** Every promo scene is drawn at this design size and filmed at 2.25x. */
export const W = 440
export const H = 660

/** One color per person, the same everywhere they appear. */
export const PEOPLE = { agent: "#c96442", maya: "#2f8f86", ravi: "#4d74c9" }

/** A collaborator's cursor, their name riding below the tip (as the landing hero). */
export function Peer({ name, color, at, slow, hidden }: { name: string; color: string; at: { x: number; y: number }; slow?: boolean; hidden?: boolean }) {
  return (
    <span className="pm-peer" data-slow={slow || undefined} data-hidden={hidden || undefined} style={{ transform: `translate(${at.x}px, ${at.y}px)`, "--who": color } as CSSProperties}>
      <svg width="16" height="18" viewBox="0 0 16 18" aria-hidden>
        <path d="M1.5 1.5v13.2l3.6-3.3 2.4 5.4 2.4-1-2.4-5.3h5.1Z" fill="var(--who)" stroke="#fff" strokeWidth="1.4" strokeLinejoin="round" />
      </svg>
      <span className="pm-flag">{name}</span>
    </span>
  )
}

/** The agent's terminal, a light card (no window chrome). */
export function Terminal({ path, typed, sent, tool, call, result, className }: { path: string; typed: string; sent: boolean; tool: "idle" | "pending" | "done"; call: ReactNode; result: ReactNode; className?: string }) {
  return (
    <div className={`pm-term pm-card ${className ?? ""}`}>
      <div className="pm-term-head">
        <span>agent</span>
        <span className="pm-dim">{path}</span>
      </div>
      <div className="pm-term-body">
        <div className="pm-term-line">
          <span className="pm-term-sigil">›</span>
          <span className="pm-term-text">
            {typed}
            {!sent && <Caret />}
          </span>
        </div>
        <div className="pm-term-tool" data-on={sent || undefined}>
          <Check on={tool === "done"} pending={tool === "pending"} size={14} />
          <span>{call}</span>
        </div>
        <div className="pm-term-result" data-on={tool === "done" || undefined}>
          {result}
        </div>
      </div>
    </div>
  )
}

export function Avatars({ names }: { names: Array<[string, string]> }) {
  return (
    <span className="pm-pile">
      {names.map(([name, color]) => (
        <DoodleAvatar key={name} name={name} size={26} ring={color} />
      ))}
    </span>
  )
}
