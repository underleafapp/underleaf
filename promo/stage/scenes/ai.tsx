import type { CSSProperties } from "react"
import { Stage } from "@/vendor/stageshow/kit/stage"
import type { Act } from "@/vendor/stageshow/kit/act"
import { Collapse } from "@/vendor/stageshow/kit/motion/Collapse"
import { Button } from "@/vendor/stageshow/kit/controls/Button"
import { Bar, Caret } from "@/vendor/stageshow/kit/window"
import { Check, X } from "@phosphor-icons/react"
import { H, W } from "./shared"

// Inline AI. You select a wordy paragraph, ask for it tighter, and the
// suggestion arrives as a diff under the original; Accept folds the old text
// away and the new one settles in as plain text.
// Real strings: the heading, both versions of the paragraph, the ask, the
// two buttons.

type S = { sel: boolean; ask: boolean; asked: string; sent: boolean; diff: boolean; accepted: boolean }
const initial: S = { sel: false, ask: false, asked: "", sent: false, diff: false, accepted: false }

const OLD = "In a lot of real-world settings, the comparisons that a sorting algorithm makes can sometimes turn out to be wrong, and this is something that really matters."
const NEW = "Real comparisons fail, and sorting has to plan for it."
const ASK = "Make it tighter"

async function script(a: Act<S>) {
  await a.wait(100)
  await a.move({ at: "para", x: 0.02, y: 0.12 }, { duration: 450 })
  a.put({ sel: true })
  await a.move({ at: "para", x: 0.55, y: 0.92 }, { duration: 650 })
  await a.wait(120)
  await a.set({ ask: true })
  await a.wait(150)
  await a.type("asked", ASK, { interval: 38 })
  await a.wait(120)
  await a.key("enter")
  await a.set({ sent: true, diff: true })
  await a.wait(1100)
  await a.click("accept")
  await a.set({ accepted: true, sel: false })
  a.mark("accepted")
  await a.wait(1500)
}

export function AiScene() {
  return (
    <Stage<S> width={W} height={H} initial={initial} script={script} play="once" className="pm" accent="#2b2b2b" cursor={{ at: { x: 120, y: 300 }, style: "real", ripple: true, idle: false }} keys="bottom">
      {(s) => {
        return (
          <>
            <div className="pm-paper pm-card pm-ai-paper">
              <div className="pm-bar">
                <span className="pm-bar-title">Sorting under noise</span>
              </div>
              <div className="pm-doc">
                <div className="pm-h pm-h-first">1&ensp;Introduction</div>
                <Collapse open={!s.accepted} className="pm-collapse">
                  <p className="pm-p pm-old" data-target="para" data-cursor="ibeam" data-diff={s.diff || undefined}>
                    <span className="pm-sel" data-on={s.sel || undefined} style={{ "--who": "#4d74c9" } as CSSProperties}>
                      {OLD}
                    </span>
                  </p>
                </Collapse>
                <Collapse open={s.ask} reveal="drop" className="pm-collapse">
                  <div className="pm-ai-card" data-settled={s.accepted || undefined}>
                    <Collapse open={!s.accepted} className="pm-collapse">
                      <div className="pm-ask-field">
                        <span className={s.asked ? "pm-ask-text" : "pm-placeholder"}>{s.asked || "Ask AI to edit…"}</span>
                        {!s.sent && <Caret />}
                      </div>
                    </Collapse>
                    <Collapse open={s.diff} className="pm-collapse">
                      <p className="pm-p pm-new">{NEW}</p>
                    </Collapse>
                    <Collapse open={s.diff && !s.accepted} className="pm-collapse">
                      <div className="pm-ask-actions">
                        <Button variant="ghost" size="medium" icon={<X size={14} weight="bold" />}>
                          Reject
                        </Button>
                        <Button variant="primary" size="medium" icon={<Check size={14} weight="bold" />} data-target="accept">
                          Accept
                        </Button>
                      </div>
                    </Collapse>
                  </div>
                </Collapse>
                <div className="pm-lines">
                  <Bar w="94%" h={7} r={3.5} tone={2} />
                  <Bar w="88%" h={7} r={3.5} tone={2} />
                  <Bar w="62%" h={7} r={3.5} tone={2} />
                </div>
                <div className="pm-h">2&ensp;Method</div>
                <div className="pm-lines">
                  <Bar w="90%" h={7} r={3.5} tone={2} />
                  <Bar w="96%" h={7} r={3.5} tone={2} />
                  <Bar w="84%" h={7} r={3.5} tone={2} />
                  <Bar w="70%" h={7} r={3.5} tone={2} />
                </div>
                <div className="pm-h">3&ensp;Results</div>
                <div className="pm-lines">
                  <Bar w="92%" h={7} r={3.5} tone={2} />
                  <Bar w="86%" h={7} r={3.5} tone={2} />
                  <Bar w="54%" h={7} r={3.5} tone={2} />
                </div>
              </div>
            </div>
          </>
        )
      }}
    </Stage>
  )
}
