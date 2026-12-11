import { Stage } from "@/vendor/stageshow/kit/stage"
import type { Act } from "@/vendor/stageshow/kit/act"
import { Bar } from "@/vendor/stageshow/kit/window"
import "./style-demo.css"

// A feature card: the Document tab's typeface changes the page you write on,
// which is the page that prints. The cursor picks three typefaces in turn and
// comes back to the first, so the loop ends where it began.

const FACES = ["inter", "source-serif", "garamond", "lora"] as const
type Face = (typeof FACES)[number]

const NAMES: Record<Face, string> = { inter: "Inter", "source-serif": "Source Serif", garamond: "Garamond", lora: "Lora" }

type S = { face: Face }

const initial: S = { face: "inter" }

async function script(a: Act<S>) {
  await a.wait(900)
  for (const next of ["source-serif", "garamond", "lora", "inter"] as const) {
    await a.move(`face-${next}`, { duration: 650 })
    await a.click()
    await a.set({ face: next })
    await a.wait(1500)
  }
}

export function StyleDemo() {
  return (
    <Stage<S>
      width={400}
      height={260}
      initial={initial}
      poster={{ face: "source-serif" }}
      script={script}
      cursor={{ at: { at: "face-inter", x: 0.5, y: 1.6 } }}
      accent="#d96a2b"
      className="usd"
    >
      {(s) => (
        <>
          <div className="usd-page" data-face={s.face}>
            <div className="usd-title">Sorting under noise</div>
            <div className="usd-sub">M. Okafor · J. Lindqvist</div>
            <div className="usd-h">1&ensp;Introduction</div>
            <div className="usd-lines">
              <Bar w="100%" h={5} r={2.5} tone={2} />
              <Bar w="92%" h={5} r={2.5} tone={2} />
              <Bar w="97%" h={5} r={2.5} tone={2} />
              <Bar w="60%" h={5} r={2.5} tone={2} />
            </div>
            <div className="usd-h">2&ensp;Method</div>
            <div className="usd-lines">
              <Bar w="95%" h={5} r={2.5} tone={2} />
              <Bar w="88%" h={5} r={2.5} tone={2} />
            </div>
          </div>

          <div className="usd-panel">
            <div className="usd-label">Typeface</div>
            <div className="usd-grid">
              {FACES.map((face) => (
                <div key={face} className="usd-tile" data-target={`face-${face}`} data-on={s.face === face || undefined}>
                  <span className="usd-swatch" data-face={face}>Aa</span>
                  <span className="usd-name">{NAMES[face]}</span>
                </div>
              ))}
            </div>
          </div>
        </>
      )}
    </Stage>
  )
}
