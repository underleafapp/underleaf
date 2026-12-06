import { Stage } from "@/vendor/stageshow/kit/stage"
import type { Act } from "@/vendor/stageshow/kit/act"
import { Window } from "@/vendor/stageshow/kit/window"
import { TensorPage } from "./paper"
import "./app-window.css"

// The hero picture: the app, a page being written, and its outline. Played once
// when it scrolls into view, slowly: the figure draws in, then the equation.

type S = { upto: number }

const OUTLINE: Array<[string, number]> = [
  ["Why tensors?", 0],
  ["Memory, views and broadcasting", 0],
  ["Definition: a tensor", 1],
  ["Figure: shape and stride", 1],
  ["Equation", 1],
  ["Essential attributes", 1],
  ["Broadcasting", 0],
  ["Automatic differentiation", 0],
  ["Building models", 0],
  ["Training and evaluation", 0],
]

async function script(a: Act<S>) {
  await a.wait(1200)
  await a.set({ upto: 1 })
  await a.wait(2200)
  await a.set({ upto: 2 })
  await a.wait(2200)
  await a.set({ upto: 3 })
}

/** The editor window, set large over a soft sunrise. */
export function AppWindow() {
  return (
    <Stage<S>
      width={1100}
      height={680}
      compact={{ below: 640, width: 358, height: 480 }}
      initial={{ upto: 0 }}
      poster={{ upto: 3 }}
      script={script}
      play="once"
      accent="#d96a2b"
      className="aw"
    >
      {(s) => (
        <Window title="A Visual Guide to Tensors" className="aw-win" body={{ className: "aw-body" }}>
          <aside className="aw-outline" aria-hidden>
            <p>Contents</p>
            {OUTLINE.map(([label, level]) => (
              <span key={label} data-level={level} data-on={label === "Figure: shape and stride" || undefined}>{label}</span>
            ))}
          </aside>
          <div className="aw-desk">
            <TensorPage className="aw-page" upto={s.upto} />
          </div>
          <aside className="aw-panel" aria-hidden>
            <div className="aw-tabs">
              {["Agent", "Insert", "Block", "Document"].map((t) => <span key={t} data-on={t === "Document" || undefined}>{t}</span>)}
            </div>
            <p>Text</p>
            <div className="aw-pair">
              {["Source Serif", "EB Garamond", "Inter", "Lora"].map((t, i) => <span key={t} data-on={i === 1 || undefined}>{t}</span>)}
            </div>
            <p>Color</p>
            <div className="aw-swatches">
              {["#d6472b", "#2c4a8a", "#1f7a5c", "#7a4aa8", "#1c1c22"].map((c, i) => <i key={c} style={{ background: c }} data-on={i === 0 || undefined} />)}
            </div>
            <p>Headings</p>
            <div className="aw-lines"><i /><i /><i /></div>
          </aside>
        </Window>
      )}
    </Stage>
  )
}
