import { Stage } from "@/vendor/stageshow/kit/stage"
import type { Act } from "@/vendor/stageshow/kit/act"
import { Bar } from "@/vendor/stageshow/kit/window"
import "./style-demo.css"

// A feature card: the side panel's Style presets restyle the page you write
// on, which is the page that prints. The cursor picks three presets in turn
// and comes back to the first, so the loop ends where it began.

const PRESETS = ["modern", "editorial", "midnight", "classic"] as const
type Preset = (typeof PRESETS)[number]

const NAMES: Record<Preset, string> = { modern: "Modern", editorial: "Editorial", midnight: "Midnight", classic: "Classic" }

type S = { preset: Preset }

const initial: S = { preset: "modern" }

async function script(a: Act<S>) {
  await a.wait(900)
  for (const next of ["editorial", "midnight", "classic", "modern"] as const) {
    await a.move(`preset-${next}`, { duration: 650 })
    await a.click()
    await a.set({ preset: next })
    await a.wait(1500)
  }
}

export function StyleDemo() {
  return (
    <Stage<S>
      width={400}
      height={260}
      initial={initial}
      poster={{ preset: "editorial" }}
      script={script}
      cursor={{ at: { at: "preset-modern", x: 0.5, y: 1.6 } }}
      accent="#d96a2b"
      className="usd"
    >
      {(s) => (
        <>
          <div className="usd-page" data-preset={s.preset}>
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
            <div className="usd-label">Style</div>
            <div className="usd-grid">
              {PRESETS.map((preset) => (
                <div key={preset} className="usd-tile" data-target={`preset-${preset}`} data-on={s.preset === preset || undefined}>
                  <span className="usd-swatch" data-preset={preset}>Aa</span>
                  <span className="usd-name">{NAMES[preset]}</span>
                </div>
              ))}
            </div>
          </div>
        </>
      )}
    </Stage>
  )
}
