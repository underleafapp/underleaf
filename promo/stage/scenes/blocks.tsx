import { Stage } from "@/vendor/stageshow/kit/stage"
import type { Act } from "@/vendor/stageshow/kit/act"
import { Collapse } from "@/vendor/stageshow/kit/motion/Collapse"
import { Popover } from "@/vendor/stageshow/kit/motion/Popover"
import { Menu } from "@/vendor/stageshow/kit/parts/Menu"
import { Segmented } from "@/vendor/stageshow/kit/controls/Segmented"
import { Bar, Caret } from "@/vendor/stageshow/kit/window"
import { ChartBar, FlowArrow, MathOperations, PencilSimpleLine, Table } from "@phosphor-icons/react"
import { ChartBlock, type ChartMode } from "./chart-block"
import { DiagramBlock } from "./diagram-block"
import { H, W } from "./shared"

// Blocks. You type "/diagram" on an empty line, the block menu opens, Enter
// drops in a flowchart that draws itself; then the chart below switches
// bar → line → donut from its own control: the same numbers changing shape.
// Real strings: the heading, the typed command, the menu's block names, the
// diagram's labels, the three chart types.

type S = { focus: boolean; typed: string; menu: boolean; pick: number; inserted: boolean; mode: ChartMode; type: number }
const initial: S = { focus: false, typed: "", menu: false, pick: 0, inserted: false, mode: "bar", type: 0 }

const ITEMS: Array<[typeof ChartBar, string, string]> = [
  [ChartBar, "Chart", "bar, line, donut"],
  [PencilSimpleLine, "Drawing", "sketch anything"],
  [FlowArrow, "Diagram", "flowcharts"],
  [Table, "Table", "rows and columns"],
  [MathOperations, "Equation", "math"],
]

async function script(a: Act<S>) {
  await a.wait(150)
  await a.click({ at: "slot", x: 0.05, y: 0.5 })
  a.put({ focus: true })
  await a.wait(120)
  await a.type("typed", "/", { interval: 60 })
  await a.set({ menu: true })
  await a.wait(200)
  await a.type("typed", "/d", { interval: 60 })
  a.put({ pick: 2 })
  await a.type("typed", "/diagram", { interval: 42 })
  await a.wait(200)
  await a.key("enter")
  await a.set({ menu: false, inserted: true, typed: "", focus: false })
  await a.wait(1500)
  await a.click("type-line")
  await a.set({ type: 1, mode: "line" })
  await a.wait(700)
  await a.click("type-donut")
  await a.set({ type: 2, mode: "donut" })
  a.mark("donut")
  await a.wait(1800)
}

export function BlocksScene() {
  return (
    <Stage<S> width={W} height={H} initial={initial} script={script} play="once" className="pm" accent="#2b2b2b" cursor={{ at: { x: 230, y: 170 }, style: "real", ripple: true, idle: false }} keys="bottom">
      {(s, rect) => {
        const slot = rect("slot")
        return (
        <>
          <div className="pm-paper pm-card pm-blocks-paper">
            <div className="pm-doc">
              <div className="pm-h pm-h-first">3&ensp;Results</div>
              <div className="pm-lines">
                <Bar w="94%" h={7} r={3.5} tone={2} />
              </div>
              <div className="pm-slot" data-target="slot" data-cursor="ibeam">
                {s.typed ? <span className="pm-cmd">{s.typed}</span> : !s.inserted && <span className="pm-placeholder">Type / for blocks</span>}
                {s.focus && <Caret />}
              </div>
              <Collapse open={s.inserted} reveal="drop" className="pm-collapse">
                <div className="pm-diagram-block">
                  <DiagramBlock show={s.inserted} />
                </div>
              </Collapse>
              <div className="pm-chart-block">
                <Segmented className="pm-seg" items={["Bar", "Line", "Donut"]} value={s.type} targets={["type-bar", "type-line", "type-donut"]} cursor="pointer" />
                <ChartBlock mode={s.mode} />
              </div>
              <div className="pm-h">4&ensp;Discussion</div>
              <div className="pm-lines">
                <Bar w="94%" h={7} r={3.5} tone={2} />
                <Bar w="86%" h={7} r={3.5} tone={2} />
                <Bar w="91%" h={7} r={3.5} tone={2} />
                <Bar w="48%" h={7} r={3.5} tone={2} />
              </div>
            </div>
          </div>
          <Popover show={s.menu} className="pm-menu" style={{ left: slot.x - 6, top: slot.y + slot.height + 8 }}>
              <Menu
                value={s.pick}
                items={ITEMS.map(([Icon, name, hint]) => (
                  <span className="pm-menu-row" key={name}>
                    <Icon size={16} weight="fill" />
                    <span className="pm-menu-name">{name}</span>
                    <span className="pm-menu-hint">{hint}</span>
                  </span>
                ))}
              />
          </Popover>
        </>
        )
      }}
    </Stage>
  )
}
