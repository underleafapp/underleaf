import type { CSSProperties } from "react"
import { Stage } from "@/vendor/stageshow/kit/stage"
import type { Act } from "@/vendor/stageshow/kit/act"
import { Button } from "@/vendor/stageshow/kit/controls/Button"
import { Bar } from "@/vendor/stageshow/kit/window"
import { FileArrowUp } from "@phosphor-icons/react"
import { H, W } from "./shared"

// Start. A new document opens on templates; you pick Thesis and the picker
// gives way to the thesis, already laid out. Importing a Word file is the
// other way in, shown as the panel's second action.
// Real strings: the panel title, the four template names, the import
// button, the thesis's title and headings.

type S = { picked: boolean; open: boolean }
const initial: S = { picked: false, open: false }

const TEMPLATES: Array<[string, string]> = [
  ["Thesis", "thesis"],
  ["Paper", "paper"],
  ["Resume", "resume"],
  ["Report", "report"],
]

async function script(a: Act<S>) {
  await a.wait(200)
  await a.click({ at: "tpl-thesis", x: 0.5, y: 0.45 })
  await a.set({ picked: true })
  await a.wait(380)
  await a.set({ open: true })
  a.mark("open")
  await a.wait(2600)
}

function Thumb({ kind }: { kind: string }) {
  if (kind === "resume")
    return (
      <div className="pm-thumb">
        <div className="pm-thumb-name">Ana Ruiz</div>
        <Bar w="60%" h={4} r={2} tone={2} />
        <div className="pm-thumb-rule" />
        <Bar w="84%" h={4} r={2} tone={2} />
        <Bar w="70%" h={4} r={2} tone={2} />
        <Bar w="78%" h={4} r={2} tone={2} />
      </div>
    )
  return (
    <div className="pm-thumb" data-kind={kind}>
      <div className="pm-thumb-title">{kind === "thesis" ? "On Noisy Sorting" : kind === "paper" ? "A Short Note" : "Q3 Review"}</div>
      <Bar w="50%" h={4} r={2} tone={2} />
      <div className="pm-thumb-gap" />
      <Bar w="90%" h={4} r={2} tone={2} />
      <Bar w="84%" h={4} r={2} tone={2} />
      <Bar w="88%" h={4} r={2} tone={2} />
      <Bar w="60%" h={4} r={2} tone={2} />
    </div>
  )
}

export function TemplatesScene() {
  return (
    <Stage<S> width={W} height={H} initial={initial} script={script} play="once" className="pm" accent="#2b2b2b" cursor={{ at: { x: 330, y: 520 }, style: "real", ripple: true, idle: false }}>
      {(s) => (
        <>
          <div className="pm-tpl pm-card" data-picked={s.picked || undefined} data-open={s.open || undefined}>
            <div className="pm-tpl-head">Start from a template</div>
            <div className="pm-tpl-grid">
              {TEMPLATES.map(([name, kind], i) => (
                <div key={kind} className="pm-tpl-tile" data-target={`tpl-${kind}`} data-cursor="pointer" data-chosen={(s.picked && kind === "thesis") || undefined} style={{ "--i": i } as CSSProperties}>
                  <Thumb kind={kind} />
                  <div className="pm-tpl-name">{name}</div>
                </div>
              ))}
            </div>
            <div className="pm-tpl-foot">
              <span className="pm-dim">or</span>
              <Button variant="secondary" size="medium" icon={<FileArrowUp size={14} weight="fill" />}>
                Import a Word file
              </Button>
            </div>
          </div>

          <div className="pm-paper pm-card pm-tpl-doc" data-open={s.open || undefined}>
            <div className="pm-bar">
              <span className="pm-bar-title">Untitled thesis</span>
              <span className="pm-pages">12 pages</span>
            </div>
            <div className="pm-doc">
              <div className="pm-title">On Noisy Sorting</div>
              <div className="pm-authors">Your name · Department · 2027</div>
              {["Abstract", "1  Introduction", "2  Related work", "3  Method"].map((h, i) => (
                <div key={h} className="pm-tpl-sec" style={{ "--i": i } as CSSProperties}>
                  <div className="pm-h">{h}</div>
                  <div className="pm-lines">
                    <Bar w="94%" h={7} r={3.5} tone={2} />
                    <Bar w={i % 2 ? "70%" : "82%"} h={7} r={3.5} tone={2} />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </>
      )}
    </Stage>
  )
}
