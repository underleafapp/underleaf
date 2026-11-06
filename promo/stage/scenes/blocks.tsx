import { Stage } from "@/vendor/stageshow/kit/stage"
import type { Act } from "@/vendor/stageshow/kit/act"
import { Collapse } from "@/vendor/stageshow/kit/motion/Collapse"
import { Popover } from "@/vendor/stageshow/kit/motion/Popover"
import { Menu } from "@/vendor/stageshow/kit/parts/Menu"
import { Segmented } from "@/vendor/stageshow/kit/controls/Segmented"
import { Bar, Caret } from "@/vendor/stageshow/kit/window"
import { ChartBar, FlowArrow, MathOperations, PencilSimpleLine, Table } from "@phosphor-icons/react"
import { ChartBlock, type ChartMode } from "./chart-block"
import { H, W } from "./shared"

// Beat 2: blocks. You type "/chart" on an empty line, the block menu opens,
// Enter drops in a chart, and its type switches bar → line → donut from the
// block's own control: the same numbers changing shape.
// Real strings: the heading, the typed command, the menu's five block names,
// the three chart types.

type S = { focus: boolean; typed: string; menu: boolean; inserted: boolean; mode: ChartMode; type: number }
const initial: S = { focus: false, typed: "", menu: false, inserted: false, mode: "none", type: 0 }

const ITEMS: Array<[typeof ChartBar, string, string]> = [
  [ChartBar, "Chart", "bar, line, pie, donut"],
  [PencilSimpleLine, "Drawing", "shapes and ink"],
  [FlowArrow, "Diagram", "mermaid"],
  [Table, "Table", "rows and columns"],
  [MathOperations, "Equation", "typeset math"],
]

async function script(a: Act<S>) {
  await a.wait(150)
  await a.click({ at: "slot", x: 0.05, y: 0.5 })
  a.put({ focus: true })
  await a.wait(150)
  await a.type("typed", "/", { interval: 60 })
  await a.set({ menu: true })
  await a.wait(250)
  await a.type("typed", "/chart", { interval: 45 })
  await a.wait(250)
  await a.key("enter")
  await a.set({ menu: false, inserted: true, typed: "", focus: false })
  await a.wait(120)
  await a.set({ mode: "bar" })
  await a.wait(650)
  await a.click("type-line")
  await a.set({ type: 1, mode: "line" })
  await a.wait(650)
  await a.click("type-donut")
  await a.set({ type: 2, mode: "donut" })
  a.mark("donut")
  await a.wait(2000)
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
                <Bar w="72%" h={7} r={3.5} tone={2} />
              </div>
              <div className="pm-slot" data-target="slot" data-cursor="ibeam">
                {s.typed ? <span className="pm-cmd">{s.typed}</span> : !s.inserted && <span className="pm-placeholder">Type / for blocks</span>}
                {s.focus && <Caret />}
              </div>
              <Collapse open={s.inserted} reveal="drop" className="pm-collapse">
                <div className="pm-chart-block">
                  <Segmented
                    className="pm-seg"
                    items={["Bar", "Line", "Donut"]}
                    value={s.type}
                    targets={["type-bar", "type-line", "type-donut"]}
                    cursor="pointer"
                  />
                  <ChartBlock mode={s.mode} />
                </div>
              </Collapse>
              <div className="pm-lines">
                <Bar w="90%" h={7} r={3.5} tone={2} />
                <Bar w="80%" h={7} r={3.5} tone={2} />
                <Bar w="60%" h={7} r={3.5} tone={2} />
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
                value={0}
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
