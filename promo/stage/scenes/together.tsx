import type { CSSProperties } from "react"
import { Stage } from "@/vendor/stageshow/kit/stage"
import type { Act } from "@/vendor/stageshow/kit/act"
import type { Rect } from "@/vendor/stageshow/kit/measure"
import { Collapse } from "@/vendor/stageshow/kit/motion/Collapse"
import { Stream } from "@/vendor/stageshow/kit/motion/Stream"
import { Card } from "@/vendor/stageshow/kit/parts/Card"
import { Draft } from "@/vendor/stageshow/kit/controls/Draft"
import { Bar } from "@/vendor/stageshow/kit/window"
import { ChartBlock } from "./chart-block"
import { Avatars, DoodleAvatar, H, PEOPLE, Peer, W } from "./shared"

// Beat 4: together. Maya selects a sentence and asks for a citation in a
// comment, Ravi types into the heading with his own caret, and the agent
// answers the comment by doing it. Each person is one color everywhere.
// Real strings: the title, the heading and Ravi's words, Maya's sentence,
// the comment and the reply, the names.

type Spot = "rest" | "start" | "end" | "ins" | "card" | "away"
type S = { maya: Spot; ravi: Spot; agent: Spot; sel: boolean; raviText: string; caret: boolean; comment: boolean; replyOpen: boolean; draft: string; posted: boolean; reply: number }
const initial: S = { maya: "rest", ravi: "rest", agent: "rest", sel: false, raviText: "", caret: false, comment: false, replyOpen: false, draft: "", posted: false, reply: 0 }

const ASK = "Can we cite Knuth here?"
const REPLY = "Added Knuth (1998) to References."
const REPLY_WORDS = REPLY.split(" ").length

async function script(a: Act<S>) {
  await a.wait(150)
  a.put({ maya: "start", ravi: "ins" })
  await a.wait(750)
  a.put({ maya: "end", sel: true })
  await a.wait(400)
  a.put({ caret: true })
  void a.type("raviText", " and setup", { interval: 70 }).then(() => a.put({ ravi: "away" }))
  await a.wait(500)
  await a.set({ comment: true, maya: "card" })
  await a.wait(350)
  await a.type("draft", ASK, { interval: 32 })
  await a.wait(200)
  await a.set({ posted: true, replyOpen: true })
  await a.wait(300)
  a.put({ agent: "card" })
  await a.wait(500)
  for (let w = 1; w <= REPLY_WORDS; w += 1) {
    a.put({ reply: w })
    await a.wait(55)
  }
  a.mark("reply")
  await a.wait(1600)
}

function spots(s: S, r: (n: string) => Rect) {
  const sel = r("sel")
  const ins = r("ins")
  const card = r("comment")
  const reply = r("reply")
  if (!sel.width) return { maya: { x: -100, y: -100 }, ravi: { x: -100, y: -100 }, agent: { x: -100, y: -100 } }
  const maya = s.maya === "start" ? { x: sel.x, y: sel.y + 14 } : s.maya === "end" ? { x: Math.min(sel.x + sel.width, 360), y: sel.y + sel.height - 8 } : s.maya === "card" ? { x: card.x + card.width - 96, y: card.y + 10 } : { x: sel.x + 60, y: sel.y - 60 }
  const ravi = s.ravi === "ins" ? { x: ins.x + 2, y: ins.y + ins.height * 0.75 } : s.ravi === "away" ? { x: ins.x + 60, y: ins.y - 10 } : { x: 330, y: 40 }
  const agent = s.agent === "card" ? { x: reply.x + Math.min(reply.width, 220), y: reply.y + 14 } : { x: 420, y: 640 }
  return { maya, ravi, agent }
}

export function TogetherScene() {
  return (
    <Stage<S> width={W} height={H} initial={initial} script={script} play="once" className="pm" accent="#2b2b2b">
      {(s, rect) => {
        const at = spots(s, rect)
        return (
          <>
            <div className="pm-paper pm-card pm-together-paper">
              <div className="pm-bar">
                <span className="pm-bar-title">Sorting under noise</span>
                <Avatars names={[["Maya", PEOPLE.maya], ["Ravi", PEOPLE.ravi], ["Agent", PEOPLE.agent]]} />
              </div>
              <div className="pm-doc">
                <div className="pm-h pm-h-first">
                  2&ensp;Method
                  <span className="pm-anchor" data-target="ins" />
                  <span className="pm-typed" style={{ "--who": PEOPLE.ravi } as CSSProperties}>
                    {s.raviText}
                    <span className="pm-peer-caret" data-on={s.caret || undefined} />
                  </span>
                </div>
                <p className="pm-p">
                  We sort <i>n</i> keys whose comparisons fail with probability <i>p</i>.{" "}
                  <span className="pm-sel" data-target="sel" data-on={s.sel || undefined} style={{ "--who": PEOPLE.maya } as CSSProperties}>
                    Insertion sort degrades first under noise.
                  </span>
                </p>
                <div className="pm-lines">
                  <Bar w="92%" h={7} r={3.5} tone={2} />
                  <Bar w="64%" h={7} r={3.5} tone={2} />
                </div>
                <div className="pm-lines">
                  <Bar w="94%" h={7} r={3.5} tone={2} />
                  <Bar w="88%" h={7} r={3.5} tone={2} />
                  <Bar w="91%" h={7} r={3.5} tone={2} />
                  <Bar w="70%" h={7} r={3.5} tone={2} />
                </div>
                <figure className="pm-figure pm-figure-tight">
                  <ChartBlock mode="line" />
                </figure>
                <div className="pm-h">3&ensp;Results</div>
                <div className="pm-lines">
                  <Bar w="93%" h={7} r={3.5} tone={2} />
                  <Bar w="85%" h={7} r={3.5} tone={2} />
                  <Bar w="58%" h={7} r={3.5} tone={2} />
                </div>
              </div>
            </div>

            <div className="pm-comment-wrap">
              <Collapse open={s.comment} reveal="drop" className="pm-collapse">
                <Card pad="medium" gap={12} lift className="pm-comment" data-target="comment">
                  <div className="pm-c-row">
                    <DoodleAvatar name="Maya" size={28} ring={PEOPLE.maya} />
                    <div className="pm-c-body">
                      <div className="pm-c-name">Maya</div>
                      <Draft value={s.draft} full={ASK} editing={!s.posted} placeholder="Comment" />
                    </div>
                  </div>
                  <Collapse open={s.replyOpen} className="pm-collapse">
                    <div className="pm-c-row">
                      <DoodleAvatar name="Agent" size={28} ring={PEOPLE.agent} />
                      <div className="pm-c-body" data-target="reply">
                        <div className="pm-c-name">Agent</div>
                        <Stream className="pm-c-text" text={REPLY} count={s.reply} />
                      </div>
                    </div>
                  </Collapse>
                </Card>
              </Collapse>
            </div>

            <Peer name="Maya" color={PEOPLE.maya} at={at.maya} />
            <Peer name="Ravi" color={PEOPLE.ravi} at={at.ravi} slow hidden={s.ravi === "away"} />
            <Peer name="Agent" color={PEOPLE.agent} at={at.agent} hidden={s.agent === "rest"} />
          </>
        )
      }}
    </Stage>
  )
}
