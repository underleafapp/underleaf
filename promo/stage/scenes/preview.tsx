import { Stage } from "@/vendor/stageshow/kit/stage"
import type { Act } from "@/vendor/stageshow/kit/act"
import { Collapse } from "@/vendor/stageshow/kit/motion/Collapse"
import { Bar, Caret } from "@/vendor/stageshow/kit/window"
import { H, W } from "./shared"

// Live preview. Editing on top, the finished page below: each word typed into
// the block lands on the page as it is typed, and the equation block appears
// typeset on the page the moment it is added.
// Real strings: the heading, the typed sentence (in both places), the
// equation, the page's headings.

type S = { typed: string; caret: boolean; eq: boolean }
const initial: S = { typed: "", caret: true, eq: false }

const BEFORE = "We sort n keys whose comparisons fail with probability p."
const TYPED = " The cost stays close to n log n."

async function script(a: Act<S>) {
  await a.wait(250)
  await a.type("typed", TYPED, { interval: 40 })
  await a.wait(250)
  await a.set({ eq: true, caret: false })
  a.mark("eq")
  await a.wait(2400)
}

function Equation() {
  return (
    <span className="pm-eq-body">
      <i>E</i>[<i>C</i>] &le;{" "}
      <span className="pm-frac">
        <span>
          <i>n</i> log <i>n</i>
        </span>
        <span>
          (1 − 2<i>p</i>)<sup>2</sup>
        </span>
      </span>
    </span>
  )
}

export function PreviewScene() {
  return (
    <Stage<S> width={W} height={H} initial={initial} script={script} play="once" className="pm" accent="#2b2b2b">
      {(s) => (
        <>
          <div className="pm-editor pm-card">
            <div className="pm-doc">
              <div className="pm-h pm-h-first">1&ensp;Introduction</div>
              <p className="pm-p">
                {BEFORE}
                <span className="pm-typed-new">{s.typed}</span>
                {s.caret && <Caret />}
              </p>
              <Collapse open={s.eq} reveal="drop" className="pm-collapse">
                <div className="pm-eq-block">
                  <span className="pm-eq-src">Equation</span>
                  <Equation />
                </div>
              </Collapse>
            </div>
          </div>

          <div className="pm-sheet pm-live-sheet">
            <div className="pm-tex-h">1&ensp;Introduction</div>
            <p className="pm-tex-p">
              We sort <i>n</i> keys whose comparisons fail with probability <i>p</i>.<span className="pm-live-new">{s.typed}</span>
            </p>
            <Collapse open={s.eq} reveal="drop" className="pm-collapse">
              <div className="pm-eq" data-flash={s.eq || undefined}>
                <Equation />
                <span className="pm-eq-no">(1)</span>
              </div>
            </Collapse>
            <div className="pm-tex-h">2&ensp;Method</div>
            <div className="pm-lines pm-tex-lines">
              <Bar w="96%" h={6} r={3} tone={2} />
              <Bar w="90%" h={6} r={3} tone={2} />
              <Bar w="94%" h={6} r={3} tone={2} />
              <Bar w="60%" h={6} r={3} tone={2} />
            </div>
          </div>
        </>
      )}
    </Stage>
  )
}
