import { Stage } from "@/vendor/stageshow/kit/stage"
import type { Act } from "@/vendor/stageshow/kit/act"
import type { Rect } from "@/vendor/stageshow/kit/measure"
import { Collapse } from "@/vendor/stageshow/kit/motion/Collapse"
import { Stream } from "@/vendor/stageshow/kit/motion/Stream"
import { Roll } from "@/vendor/stageshow/kit/motion/Roll"
import { Bar } from "@/vendor/stageshow/kit/window"
import { ChartBlock, type ChartMode } from "./chart-block"
import { Avatars, DoodleAvatar, H, PEOPLE, Peer, W } from "./shared"
import { Field } from "@/vendor/stageshow/kit/controls/Field"
import { States } from "@/vendor/stageshow/kit/motion/States"
import { Check } from "@/vendor/stageshow/kit/parts/Check"

// Beat 1: you ask your agent in a chat; it writes a Results section
// into the open paper (heading, words, a chart) and the page count rolls.
// Real strings: the prompt, the agent's two status lines, the paper's title, the
// two headings, the new paragraph, the page count.

type Spot = "rest" | "head" | "chart"
type S = { typed: string; sent: boolean; tool: "idle" | "pending" | "done"; agent: Spot; section: boolean; scrolled: boolean; words: number; chart: ChartMode; pages: string }

const PROMPT = "Add a Results section with a chart"
const PARAGRAPH = "Comparisons per key stay flat until p nears ½, then climb sharply, as Theorem 1 predicts."
const WORDS = PARAGRAPH.split(" ").length

const initial: S = { typed: "", sent: false, tool: "idle", agent: "rest", section: false, scrolled: false, words: 0, chart: "none", pages: "5 pages" }

async function script(a: Act<S>) {
  await a.wait(250)
  await a.type("typed", PROMPT, { interval: 30 })
  await a.wait(200)
  await a.set({ sent: true, tool: "pending" })
  await a.wait(350)
  a.put({ agent: "head" })
  await a.wait(450)
  await a.set({ section: true, scrolled: true })
  await a.wait(250)
  for (let count = 1; count <= WORDS; count += 1) {
    a.put({ words: count })
    await a.wait(42)
  }
  a.put({ agent: "chart" })
  await a.wait(250)
  await a.set({ chart: "bar" })
  await a.wait(700)
  await a.set({ tool: "done", pages: "6 pages" })
  a.mark("done")
  await a.wait(2400)
}

function spot(at: Spot, r: (n: string) => Rect) {
  const doc = r("doc")
  if (!doc.width) return { x: -100, y: -100 }
  if (at === "head") {
    const h = r("results-head")
    return { x: h.x + 4, y: h.y + h.height * 0.7 }
  }
  if (at === "chart") {
    const c = r("results-chart")
    return { x: c.x + c.width * 0.5, y: c.y + 14 }
  }
  return { x: doc.x + doc.width - 90, y: doc.y + 40 }
}

export function AgentScene() {
  return (
    <Stage<S> width={W} height={H} initial={initial} script={script} play="once" className="pm" accent="#2b2b2b">
      {(s, rect) => (
        <>
          <div className="pm-paper pm-card pm-agent-paper">
            <div className="pm-bar">
              <span className="pm-bar-title">Sorting under noise</span>
              <span className="pm-toolbar">
                <span className="pm-pages">
                  <Roll>{s.pages}</Roll>
                </span>
                <Avatars names={[["Maya", PEOPLE.maya], ["Agent", PEOPLE.agent]]} />
              </span>
            </div>
            <div className="pm-doc pm-follow" data-target="doc" data-scrolled={s.scrolled || undefined}>
              <div className="pm-title">Sorting under noise</div>
              <div className="pm-authors">M. Okafor · J. Lindqvist</div>
              <div className="pm-h">2&ensp;Method</div>
              <p className="pm-p">
                We sort <i>n</i> keys whose comparisons fail with probability <i>p</i>.
              </p>
              <div className="pm-lines">
                <Bar w="86%" h={7} r={3.5} tone={2} />
              </div>
              <Collapse open={s.section} reveal="drop" className="pm-collapse">
                <div>
                  <div className="pm-h" data-target="results-head">
                    3&ensp;Results
                  </div>
                  <Stream className="pm-p" text={PARAGRAPH} count={s.words} />
                  <figure className="pm-figure" data-target="results-chart">
                    <figcaption>
                      <b>Figure 2.</b> Comparisons per key.
                    </figcaption>
                    <ChartBlock mode={s.chart} />
                  </figure>
                </div>
              </Collapse>
            </div>
          </div>
          <div className="pm-chat pm-card">
            <div className="pm-chat-head">
              <DoodleAvatar name="Agent" size={26} ring={PEOPLE.agent} />
              <span>Agent</span>
            </div>
            <Collapse open={s.sent} reveal="drop" from="below" className="pm-collapse">
              <div className="pm-chat-thread">
                <div className="pm-chat-me">{PROMPT}</div>
                <div className="pm-chat-agent">
                  <Check on={s.tool === "done"} pending={s.tool === "pending"} size={14} />
                  <States
                    align="start"
                    value={s.tool === "done" ? "done" : "pending"}
                    states={{ pending: <span className="pm-dim">Writing in your paper…</span>, done: <span>Added a Results section and a chart.</span> }}
                  />
                </div>
              </div>
            </Collapse>
            <Field className="pm-chat-field" value={s.sent ? "" : s.typed} placeholder="Ask your agent…" focused={!s.sent} />
          </div>
          <Peer name="Agent" color={PEOPLE.agent} at={spot(s.agent, rect)} hidden={s.agent === "rest" && !s.sent} />
        </>
      )}
    </Stage>
  )
}
