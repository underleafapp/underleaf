import type { CSSProperties } from "react"
import { Stage } from "@/vendor/stageshow/kit/stage"
import type { Act } from "@/vendor/stageshow/kit/act"
import type { Rect } from "@/vendor/stageshow/kit/measure"
import { Bar, Caret } from "@/vendor/stageshow/kit/window"
import { Collapse } from "@/vendor/stageshow/kit/motion/Collapse"
import { Stream } from "@/vendor/stageshow/kit/motion/Stream"
import { Roll } from "@/vendor/stageshow/kit/motion/Roll"
import { Check } from "@/vendor/stageshow/kit/parts/Check"
import { Facepile } from "@/vendor/stageshow/kit/parts/Facepile"
import { Toast } from "@/vendor/stageshow/kit/parts/Toast"
import { Chart } from "@/vendor/stageshow/kit/chart"
import "./hero-demo.css"

// The landing hero, built with Stageshow. One story: you ask your agent for a
// section from the terminal, it writes it into the paper you have open while
// a teammate works beside it, and the page count rolls. The loop resets with a
// visible cause: a version restore puts the paper back as it was.
//
// Real strings: the paper's title, the two headings, the sentence Maya
// selects, the prompt, the tool call, the new paragraph and the page count.
// Everything else is placeholder lines at a paragraph's measure.

type Spot = "rest" | "head" | "chart" | "start" | "end"
type Tool = "idle" | "pending" | "done"

type S = {
  typed: string
  sent: boolean
  tool: Tool
  agent: Spot
  maya: Spot
  sel: boolean
  section: boolean
  words: number
  chart: boolean
  pages: string
  restored: boolean
  peersHidden: boolean
}

const PROMPT = "Add a Results section with the noise plot"
const PARAGRAPH = "Comparisons per key grow slowly until p nears ½, then climb sharply, as Theorem 1 predicts. Figure 2 plots both regimes."
const WORDS = PARAGRAPH.split(" ").length
const NOISE = [8, 9, 10, 12, 14, 18, 24, 33, 47]

const PEOPLE = { agent: "#c96442", maya: "#2f8f86" }

const initial: S = {
  typed: "",
  sent: false,
  tool: "idle",
  agent: "rest",
  maya: "rest",
  sel: false,
  section: false,
  words: 0,
  chart: false,
  pages: "5 pages",
  restored: false,
  peersHidden: false,
}

const POSTER: S = {
  ...initial,
  typed: PROMPT,
  sent: true,
  tool: "done",
  agent: "chart",
  maya: "end",
  sel: true,
  section: true,
  words: WORDS,
  chart: true,
  pages: "6 pages",
}

async function script(a: Act<S>) {
  await a.wait(700)

  // You ask your agent from the terminal
  a.mark("ask")
  await a.type("typed", PROMPT, { interval: 34 })
  await a.wait(250)
  // The phone layout has no terminal, so no keystroke to show
  if (a.layout === "wide") await a.key("enter")
  await a.set({ sent: true, tool: "pending" })
  await a.wait(700)

  // It writes into the open paper: the section opens, words arrive
  a.mark("write")
  a.put({ agent: "head" })
  await a.wait(500)
  await a.set({ section: true })
  await a.wait(350)
  for (let count = 1; count <= WORDS; count += 1) {
    a.put({ words: count })
    await a.wait(55)
  }
  a.put({ agent: "chart" })
  await a.wait(300)
  await a.set({ chart: true })
  await a.wait(500)
  await a.set({ tool: "done", pages: "6 pages" })

  // Meanwhile a teammate selects the sentence the new section refers to
  a.mark("maya")
  a.put({ maya: "start" })
  await a.wait(1000)
  a.put({ maya: "end", sel: true })
  await a.wait(2800)

  // Reset with a cause: restore the earlier version
  a.mark("restore")
  await a.set({ restored: true, peersHidden: true })
  await a.wait(500)
  await a.set({ sel: false, section: false, pages: "5 pages" })
  await a.wait(900)
  await a.snap({ chart: false })
  await a.set({ typed: "", sent: false, tool: "idle", words: 0 })
  await a.wait(700)
  await a.set({ restored: false, agent: "rest", maya: "rest" })
  await a.wait(1100)
  await a.set({ peersHidden: false })
  await a.wait(500)
}

function spot(who: "agent" | "maya", at: Spot, r: (name: string) => Rect): { x: number; y: number } {
  const doc = r("doc")
  if (!doc.width) return { x: -100, y: -100 }
  const right = doc.x + doc.width - 70
  if (who === "agent") {
    const head = r("results-head")
    const chart = r("results-chart")
    if (at === "head") return { x: head.x + 2, y: head.y + head.height * 0.7 }
    if (at === "chart") return { x: Math.min(right, chart.x + chart.width * 0.82), y: chart.y + chart.height * 0.3 }
    return { x: right, y: doc.y + 60 }
  }
  const sel = r("sel")
  if (at === "start") return { x: sel.x, y: sel.y + sel.height * 0.6 }
  if (at === "end") return { x: Math.min(right, sel.x + sel.width), y: sel.y + sel.height * 0.6 }
  return { x: right, y: sel.y + 70 }
}

function Outline({ section }: { section: boolean }) {
  const items: Array<[string, boolean?]> = [["Abstract"], ["1  Introduction"], ["2  Method", true], ["3  Results"], ["References"]]
  return (
    <div className="uh-outline">
      <div className="uh-outline-label">Outline</div>
      {items.map(([label, active]) => {
        const isNew = label.startsWith("3")
        return (
          <div key={label} className="uh-outline-row" data-active={active || undefined} data-new={isNew || undefined} data-on={isNew ? section || undefined : true}>
            {label}
          </div>
        )
      })}
    </div>
  )
}

export function HeroDemo() {
  return (
    <Stage<S>
      width={1000}
      height={504}
      compact={{ below: 760, width: 358, height: 551 }}
      initial={initial}
      poster={POSTER}
      script={script}
      keys={{ wide: "bottom-left", compact: "bottom" }}
      accent="#2b2b2b"
      className="uh"
    >
      {(s, rect, layout) => {
        const agent = spot("agent", s.agent, rect)
        const maya = spot("maya", s.maya, rect)
        const toolbar = (
          <div className="uh-toolbar">
                  <span className="uh-pages">
                    <Roll>{s.pages}</Roll>
                  </span>
                  <Facepile names={["Maya Okafor", "Agent"]} size={22} className="uh-pile" />
                </div>
        )
        const doc = (
              <div className="uh-doc" data-target="doc">
                <div className="uh-title">Sorting under noise</div>
                <div className="uh-authors" data-wide-only>M. Okafor · J. Lindqvist</div>

                <section className="uh-sec">
                <div className="uh-h">2&ensp;Method</div>
                <p className="uh-p">
                  We sort <i>n</i> keys whose comparisons fail with probability <i>p</i>.{" "}
                  <span className="uh-sel" data-target="sel" data-on={s.sel || undefined} style={{ "--who": PEOPLE.maya } as CSSProperties}>
                    The expected cost is bounded in Theorem 1.
                  </span>
                </p>
                <div className="uh-lines">
                  <Bar w="88%" h={7} r={3.5} tone={2} />
                  <Bar w="54%" h={7} r={3.5} tone={2} />
                </div>
                </section>

                <Collapse open={s.section} reveal="drop" className="uh-collapse">
                  <div className="uh-results">
                    <div className="uh-results-head" data-target="results-head">3&ensp;Results</div>
                    <Stream className="uh-p uh-stream" text={PARAGRAPH} count={s.words} />
                    <figure className="uh-figure" data-target="results-chart">
                      <figcaption>
                        <b>Figure 2.</b> Comparisons per key as noise grows.
                      </figcaption>
                      <Chart data={NOISE} width={layout === "wide" ? 300 : 242} height={layout === "wide" ? 72 : 56} show={s.chart} />
                    </figure>
                  </div>
                </Collapse>

                <div className="uh-tail">
                  <Bar w="90%" h={7} r={3.5} tone={2} />
                  <Bar w="74%" h={7} r={3.5} tone={2} />
                </div>
              </div>
        )
        return (
          <>
            {layout === "wide" ? (
              // A plain sketched card, no desktop chrome: the outline, a slim bar, the paper
              <div className="uh-win uh-card">
                <aside className="uh-side">
                  <Outline section={s.section} />
                </aside>
                <div className="uh-main">
                  <div className="uh-bar">
                    <span className="uh-bar-title">Sorting under noise</span>
                    {toolbar}
                  </div>
                  {doc}
                </div>
              </div>
            ) : (
              // On a phone the paper is shown as a page, portrait
              <div className="uh-page uh-card">
                <div className="uh-page-head">{toolbar}</div>
                {doc}
              </div>
            )}

            {layout === "wide" && (
              <div className="uh-term uh-card">
                <div className="uh-term-head">
                  <span>agent</span>
                  <span className="uh-term-path">~/papers</span>
                </div>
                <div className="uh-term-body">
                  <div className="uh-term-line">
                    <span className="uh-term-sigil">›</span>
                    <span className="uh-term-text">
                      {s.typed}
                      {!s.sent && <Caret />}
                    </span>
                  </div>
                  <div className="uh-term-tool" data-on={s.sent || undefined}>
                    <Check on={s.tool === "done"} pending={s.tool === "pending"} size={14} />
                    <span>
                      underleaf_apply <span className="uh-term-dim">insertMarkdown</span>
                    </span>
                  </div>
                  <div className="uh-term-result" data-on={s.tool === "done" || undefined}>
                    + 3 blocks · 1 figure · check passed
                  </div>
                </div>
              </div>
            )}

            <div className="uh-toast">
              <Toast show={s.restored}>Restored version from 2:14 pm</Toast>
            </div>

            <Peer name="Agent" color={PEOPLE.agent} at={agent} hidden={s.peersHidden} />
            <Peer name="Maya" color={PEOPLE.maya} at={maya} hidden={s.peersHidden} slow />
          </>
        )
      }}
    </Stage>
  )
}

function Peer({ name, color, at, slow, hidden }: { name: string; color: string; at: { x: number; y: number }; slow?: boolean; hidden?: boolean }) {
  return (
    <span className="uh-peer" data-slow={slow || undefined} data-hidden={hidden || undefined} style={{ transform: `translate(${at.x}px, ${at.y}px)`, "--who": color } as CSSProperties}>
      <svg width="16" height="18" viewBox="0 0 16 18" aria-hidden>
        <path d="M1.5 1.5v13.2l3.6-3.3 2.4 5.4 2.4-1-2.4-5.3h5.1Z" fill="var(--who)" stroke="#fff" strokeWidth="1.4" strokeLinejoin="round" />
      </svg>
      <span className="uh-flag">{name}</span>
    </span>
  )
}
