import { Stage } from "@/vendor/stageshow/kit/stage"
import type { Act } from "@/vendor/stageshow/kit/act"
import { Collapse } from "@/vendor/stageshow/kit/motion/Collapse"
import { Roll } from "@/vendor/stageshow/kit/motion/Roll"
import { Check } from "@/vendor/stageshow/kit/parts/Check"
import { Bar } from "@/vendor/stageshow/kit/window"
import { H, W } from "./shared"

// Beat 3: live preview. `underleaf preview --watch` is serving the PDF; as
// the agent writes, the typeset page updates in place (an equation, then a
// table) and each re-render is logged in the terminal.
// Real strings: the command, the two render lines, the page's headings,
// the equation, the table's cells, the status.

type S = { eq: boolean; table: boolean; log: number; status: string; flash: number }
const initial: S = { eq: false, table: false, log: 0, status: "Updated 2 min ago", flash: 0 }

async function script(a: Act<S>) {
  await a.wait(500)
  await a.set({ eq: true, flash: 1, status: "Updated just now", log: 1 })
  await a.wait(1400)
  await a.set({ table: true, flash: 2, log: 2 })
  a.mark("table")
  await a.wait(2600)
}

export function PreviewScene() {
  return (
    <Stage<S> width={W} height={H} initial={initial} script={script} play="once" className="pm" accent="#2b2b2b">
      {(s) => (
        <>
          <div className="pm-viewer pm-card">
            <div className="pm-bar">
              <span className="pm-bar-title">
                thesis <span className="pm-live-dot" />
                <span className="pm-dim pm-status">
                  <Roll>{s.status}</Roll>
                </span>
              </span>
              <span className="pm-dim">100%</span>
            </div>
            <div className="pm-sheet-wrap">
              <div className="pm-sheet">
                <div className="pm-tex-h">1&ensp;Introduction</div>
                <p className="pm-tex-p">
                  We sort <i>n</i> keys whose comparisons fail independently with probability <i>p</i> &lt; ½ and ask what it costs.
                </p>
                <Collapse open={s.eq} reveal="drop" className="pm-collapse">
                  <div className="pm-eq" data-flash={s.flash === 1 || undefined}>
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
                    <span className="pm-eq-no">(1)</span>
                  </div>
                </Collapse>
                <div className="pm-tex-h">2&ensp;Method</div>
                <Collapse open={s.table} reveal="drop" className="pm-collapse">
                  <table className="pm-tex-table" data-flash={s.flash === 2 || undefined}>
                    <thead>
                      <tr>
                        <th>Noise p</th>
                        <th>Comparisons</th>
                        <th>Time</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td>0.05</td>
                        <td>1.12 n log n</td>
                        <td>0.8 s</td>
                      </tr>
                      <tr>
                        <td>0.25</td>
                        <td>2.94 n log n</td>
                        <td>2.1 s</td>
                      </tr>
                    </tbody>
                  </table>
                </Collapse>
                <div className="pm-lines pm-tex-lines">
                  <Bar w="96%" h={6} r={3} tone={2} />
                  <Bar w="90%" h={6} r={3} tone={2} />
                  <Bar w="94%" h={6} r={3} tone={2} />
                  <Bar w="60%" h={6} r={3} tone={2} />
                </div>
              </div>
            </div>
          </div>
          <div className="pm-term pm-card pm-preview-term">
            <div className="pm-term-body">
              <div className="pm-term-line">
                <span className="pm-term-sigil">$</span>
                <span className="pm-term-text">underleaf preview --watch</span>
              </div>
              <div className="pm-term-tool" data-on>
                <span className="pm-dim">live at localhost:4317</span>
              </div>
              <div className="pm-term-tool" data-on={s.log >= 1 || undefined}>
                <Check on size={14} />
                <span>
                  re-rendered <span className="pm-dim">· 38 ms</span>
                </span>
              </div>
              <div className="pm-term-tool" data-on={s.log >= 2 || undefined}>
                <Check on size={14} />
                <span>
                  re-rendered <span className="pm-dim">· 41 ms</span>
                </span>
              </div>
            </div>
          </div>
        </>
      )}
    </Stage>
  )
}
