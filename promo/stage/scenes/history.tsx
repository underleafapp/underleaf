import { Stage } from "@/vendor/stageshow/kit/stage"
import type { Act } from "@/vendor/stageshow/kit/act"
import { Collapse } from "@/vendor/stageshow/kit/motion/Collapse"
import { Roll } from "@/vendor/stageshow/kit/motion/Roll"
import { Row } from "@/vendor/stageshow/kit/parts/Row"
import { Toast } from "@/vendor/stageshow/kit/parts/Toast"
import { Button } from "@/vendor/stageshow/kit/controls/Button"
import { Bar } from "@/vendor/stageshow/kit/window"
import { ArrowCounterClockwise } from "@phosphor-icons/react"
import { ChartBlock } from "./chart-block"
import { DoodleAvatar, H, PEOPLE, W } from "./shared"

// Beat 5: history. The version list sits over the paper; you pick 2:14 pm
// and restore it, and the Results section the agent added folds away while
// the page count rolls back. Real strings: the versions (who, what, when),
// the button, the toast, the page count.

type S = { picked: number; restored: boolean; toast: boolean; pages: string }
const initial: S = { picked: 0, restored: false, toast: false, pages: "6 pages" }

const VERSIONS: Array<[string, string, string, string]> = [
  ["Agent", PEOPLE.agent, "Added Results and a chart", "2:41 pm"],
  ["Ravi", PEOPLE.ravi, "Renamed Method", "2:30 pm"],
  ["Maya", PEOPLE.maya, "Wrote the introduction", "2:14 pm"],
]

async function script(a: Act<S>) {
  await a.wait(150)
  await a.click({ at: "v-2", x: 0.5, y: 0.5 })
  await a.set({ picked: 2 })
  await a.wait(250)
  await a.click("restore")
  await a.set({ restored: true, pages: "5 pages", toast: true })
  a.mark("restored")
  await a.wait(2200)
}

export function HistoryScene() {
  return (
    <Stage<S> width={W} height={H} initial={initial} script={script} play="once" className="pm" accent="#2b2b2b" cursor={{ at: { x: 330, y: 500 }, style: "real", ripple: true, idle: false }}>
      {(s) => (
        <>
          <div className="pm-paper pm-card pm-history-paper">
            <div className="pm-bar">
              <span className="pm-bar-title">Sorting under noise</span>
              <span className="pm-pages">
                <Roll>{s.pages}</Roll>
              </span>
            </div>
            <div className="pm-doc">
              <div className="pm-h pm-h-first">2&ensp;Method</div>
              <div className="pm-lines">
                <Bar w="92%" h={7} r={3.5} tone={2} />
                <Bar w="70%" h={7} r={3.5} tone={2} />
              </div>
              <Collapse open={!s.restored} className="pm-collapse">
                <div>
                  <div className="pm-h">3&ensp;Results</div>
                  <div className="pm-lines">
                    <Bar w="88%" h={7} r={3.5} tone={2} />
                  </div>
                  <figure className="pm-figure pm-figure-tight">
                    <ChartBlock mode="bar" />
                  </figure>
                </div>
              </Collapse>
              <div className="pm-h">4&ensp;Discussion</div>
              <div className="pm-lines">
                <Bar w="90%" h={7} r={3.5} tone={2} />
                <Bar w="76%" h={7} r={3.5} tone={2} />
                <Bar w="84%" h={7} r={3.5} tone={2} />
                <Bar w="62%" h={7} r={3.5} tone={2} />
              </div>
            </div>
          </div>

          <div className="pm-history pm-card">
            <div className="pm-history-head">
              <span>Version history</span>
              <Button variant="primary" size="medium" icon={<ArrowCounterClockwise size={14} weight="bold" />} data-target="restore" className="pm-restore" data-on={s.picked === 2 && !s.restored ? true : undefined}>
                Restore
              </Button>
            </div>
            <div className="pm-history-list">
              {VERSIONS.map(([who, color, what, when], i) => (
                <Row key={when} data-target={`v-${i}`} selected={s.picked === i} lead={<DoodleAvatar name={who} size={30} ring={color} />} title={what} subtitle={who} meta={when} />
              ))}
            </div>
          </div>

          <div className="pm-toast">
            <Toast show={s.toast}>Restored version from 2:14 pm</Toast>
          </div>
        </>
      )}
    </Stage>
  )
}
