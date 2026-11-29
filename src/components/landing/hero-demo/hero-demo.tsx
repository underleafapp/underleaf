import {
  ArrowClockwiseIcon,
  ArrowCounterClockwiseIcon,
  ArrowUpIcon,
  CaretDownIcon,
  LinkIcon,
  PlusIcon,
  StopIcon,
  TextBIcon,
  TextItalicIcon,
  TextUnderlineIcon,
  CaretLeftIcon,
  CheckIcon,
  DotsThreeIcon,
  ExportIcon,
  ListBulletsIcon,
  MagnifyingGlassIcon,
  SidebarSimpleIcon,
  SpinnerGapIcon,
} from "@phosphor-icons/react"
import { Stage } from "@/vendor/stageshow/kit/stage"
import type { Act } from "@/vendor/stageshow/kit/act"
import { Bar, Caret } from "@/vendor/stageshow/kit/window"
import { Collapse } from "@/vendor/stageshow/kit/motion/Collapse"
import { Stream } from "@/vendor/stageshow/kit/motion/Stream"
import { Toast } from "@/vendor/stageshow/kit/parts/Toast"
import { Chart } from "@/vendor/stageshow/kit/chart"
import "./hero-demo.css"

// The landing hero, built with Stageshow. One story, told in the editor as it
// is today: you ask the Agent panel (your own Claude Code) for a section, it
// reads the paper, writes the section onto the page, checks it, and says what
// it did. The loop resets with a visible cause: restoring the earlier version
// from history puts the paper back.
//
// Real strings: the paper's title, the headings, the prompt, the agent's step
// lines (the panel's own wording), the new paragraph and the reply.
// Everything else is placeholder lines.

type Step = "off" | "running" | "done"

type S = {
  typed: string
  sent: boolean
  read: Step
  edit: Step
  check: Step
  section: boolean
  words: number
  chart: boolean
  reply: number
  restored: boolean
}

const PROMPT = "Add a Results section with a plot of cost against noise"
const PARAGRAPH = "Comparisons per key grow slowly until p nears ½, then climb sharply, as Theorem 1 predicts. Figure 2 plots both regimes."
const WORDS = PARAGRAPH.split(" ").length
const REPLY = "Added section 3 with Figure 2. Every reference resolves."
const REPLY_WORDS = REPLY.split(" ").length
const NOISE = [8, 9, 10, 12, 14, 18, 24, 33, 47]

const initial: S = {
  typed: "",
  sent: false,
  read: "off",
  edit: "off",
  check: "off",
  section: false,
  words: 0,
  chart: false,
  reply: 0,
  restored: false,
}

const POSTER: S = {
  ...initial,
  typed: PROMPT,
  sent: true,
  read: "done",
  edit: "done",
  check: "done",
  section: true,
  words: WORDS,
  chart: true,
  reply: REPLY_WORDS,
}

async function script(a: Act<S>) {
  await a.wait(700)

  // You ask the agent beside the page
  a.mark("ask")
  await a.type("typed", PROMPT, { interval: 32 })
  await a.wait(250)
  await a.key("enter")
  await a.set({ sent: true, read: "running" })
  await a.wait(900)

  // It reads the paper, then writes the section onto the page
  a.mark("write")
  await a.set({ read: "done", edit: "running" })
  await a.wait(400)
  await a.set({ section: true })
  await a.wait(350)
  for (let count = 1; count <= WORDS; count += 1) {
    a.put({ words: count })
    await a.wait(55)
  }
  await a.wait(200)
  await a.set({ chart: true })
  await a.wait(600)

  // It checks its work and says what it did
  a.mark("check")
  await a.set({ edit: "done", check: "running" })
  await a.wait(900)
  await a.set({ check: "done" })
  for (let count = 1; count <= REPLY_WORDS; count += 1) {
    a.put({ reply: count })
    await a.wait(70)
  }
  await a.wait(2600)

  // Reset with a cause: restore the earlier version from history
  a.mark("restore")
  await a.set({ restored: true })
  await a.wait(500)
  await a.set({ section: false })
  await a.wait(700)
  await a.snap({ chart: false, words: 0 })
  await a.set({ typed: "", sent: false, read: "off", edit: "off", check: "off", reply: 0 })
  await a.wait(1100)
  await a.set({ restored: false })
  await a.wait(600)
}

const STEP_LABELS = {
  read: ["Reading the document…", "Read the document"],
  edit: ["Editing the document…", "Edited the document"],
  check: ["Checking the document…", "Checked the document"],
} as const

function StepLine({ name, step }: { name: keyof typeof STEP_LABELS; step: Step }) {
  return (
    <div className="uh-step" data-on={step !== "off" || undefined}>
      <span className="uh-step-icon">
        {step === "done" ? <CheckIcon className="size-3.5" /> : <SpinnerGapIcon className="size-3.5 uh-spin" />}
      </span>
      <span>{STEP_LABELS[name][step === "done" ? 1 : 0]}</span>
    </div>
  )
}

/** The step the agent is on, for the phone layout's one status line. */
function current(s: S): keyof typeof STEP_LABELS {
  if (s.check !== "off") return "check"
  if (s.edit !== "off") return "edit"
  return "read"
}

// The outline rail as the editor draws it: headings without their numbers,
// figures and charts nested under them with their kind and caption.
function Outline({ section }: { section: boolean }) {
  const items: Array<[string, boolean?, boolean?, boolean?]> = [
    ["Introduction"],
    ["Method", true],
    ["Image: Noisy comparator", false, true],
    ["Results", false, false, true],
    ["Chart: Comparisons per key", false, true, true],
    ["References"],
  ]
  return (
    <div className="uh-outline">
      {items.map(([label, active, child, isNew]) => {
        return (
          <div key={label} className="uh-outline-row" data-active={active || undefined} data-child={child || undefined} data-new={isNew || undefined} data-on={isNew ? section || undefined : true}>
            {label}
          </div>
        )
      })}
    </div>
  )
}

function AgentThread({ s, compact }: { s: S; compact: boolean }) {
  const replyText = REPLY.split(" ").slice(0, s.reply).join(" ")
  return (
    <div className="uh-agent">
      {!compact && (
        <div className="uh-tabs">
          {["Agent", "Insert", "Format", "Style", "Page", "Info"].map((tab) => (
            <span key={tab} data-on={tab === "Agent" || undefined}>{tab}</span>
          ))}
        </div>
      )}
      {!compact && <div className="uh-thread">
        <div className="uh-bubble" data-on={s.sent || undefined}>{PROMPT}</div>
        <div className="uh-steps">
          <StepLine name="read" step={s.read} />
          <StepLine name="edit" step={s.edit} />
          <StepLine name="check" step={s.check} />
        </div>
        <p className="uh-reply">{replyText}</p>
      </div>}
      <div className="uh-composer">
        <div className="uh-composer-text">
          {s.sent && compact ? <StepLine name={current(s)} step={s[current(s)]} /> : s.sent ? <span className="uh-placeholder">Ask for an edit, a draft or a check…</span> : (
            <>
              {s.typed || <span className="uh-placeholder">Ask for an edit, a draft or a check…</span>}
              {s.typed && <Caret />}
            </>
          )}
        </div>
        <div className="uh-composer-foot">
          <span className="uh-picker">Claude Code <CaretDownIcon className="size-3" /></span>
          {s.sent && s.check !== "done"
            ? <span className="uh-send uh-stop"><StopIcon className="size-3.5" weight="fill" /></span>
            : <span className="uh-send" data-on={(!s.sent && s.typed.length > 0) || undefined}><ArrowUpIcon className="size-3.5" /></span>}
        </div>
      </div>
    </div>
  )
}

/** The editor's bottom toolbar, floating over the desk. */
function Dock() {
  return (
    <div className="uh-dock">
      <span><ArrowCounterClockwiseIcon className="size-4" /></span>
      <span><ArrowClockwiseIcon className="size-4" /></span>
      <i />
      <span className="uh-dock-turn">Text <CaretDownIcon className="size-3" /></span>
      <i />
      <span><TextBIcon className="size-4" /></span>
      <span><TextItalicIcon className="size-4" /></span>
      <span><TextUnderlineIcon className="size-4" /></span>
      <span><LinkIcon className="size-4" /></span>
      <i />
      <span><PlusIcon className="size-4" /></span>
      <span><DotsThreeIcon className="size-4" /></span>
    </div>
  )
}

function Paper({ s, compact }: { s: S; compact: boolean }) {
  return (
    <div className="uh-doc">
      <div className="uh-title">Sorting under noise</div>
      {!compact && <div className="uh-authors">M. Okafor · J. Lindqvist</div>}

      <div className="uh-h">2&ensp;Method</div>
      <p className="uh-p">
        We sort <i>n</i> keys whose comparisons fail with probability <i>p</i>. The expected cost is bounded in Theorem 1.
      </p>
      <div className="uh-lines">
        <Bar w="94%" h={6} r={3} tone={2} />
        <Bar w="58%" h={6} r={3} tone={2} />
      </div>

      <Collapse open={s.section} reveal="drop" className="uh-collapse">
        <div className="uh-results" data-fresh={s.section && !s.reply ? true : undefined}>
          <div className="uh-h">3&ensp;Results</div>
          <Stream className="uh-p uh-stream" text={PARAGRAPH} count={s.words} />
          <figure className="uh-figure">
            <Chart data={NOISE} width={compact ? 250 : 300} height={compact ? 56 : 70} show={s.chart} />
            <figcaption>
              <b>Figure 2.</b> Comparisons per key as noise grows.
            </figcaption>
          </figure>
        </div>
      </Collapse>

      <div className="uh-tail">
        <Bar w="90%" h={6} r={3} tone={2} />
        <Bar w="74%" h={6} r={3} tone={2} />
        <Bar w="82%" h={6} r={3} tone={2} />
      </div>
    </div>
  )
}

export function HeroDemo() {
  return (
    <Stage<S>
      width={1000}
      height={520}
      compact={{ below: 760, width: 358, height: 540 }}
      initial={initial}
      poster={POSTER}
      script={script}
      keys={{ wide: "bottom-right", compact: "bottom" }}
      accent="#d96a2b"
      className="uh"
    >
      {(s, _rect, layout) => (
        <>
          {layout === "wide" ? (
            // The editor window: header, outline, the page on its desk, the side panel's Agent tab
            <div className="uh-win uh-card">
              <header className="uh-head">
                <span className="uh-back"><CaretLeftIcon className="size-3.5" /> Documents</span>
                <span className="uh-head-title">Sorting under noise</span>
                <span className="uh-head-icons">
                  <span data-on><ListBulletsIcon className="size-4" /></span>
                  <span><MagnifyingGlassIcon className="size-4" /></span>
                  <span><ExportIcon className="size-4" /></span>
                  <span data-on><SidebarSimpleIcon className="size-4" mirrored /></span>
                  <span><DotsThreeIcon className="size-5" /></span>
                </span>
              </header>
              <div className="uh-body">
                <aside className="uh-side">
                  <Outline section={s.section} />
                </aside>
                <div className="uh-desk">
                  <div className="uh-sheet">
                    <Paper s={s} compact={false} />
                  </div>
                  <Dock />
                </div>
                <aside className="uh-panel">
                  <AgentThread s={s} compact={false} />
                </aside>
              </div>
            </div>
          ) : (
            <>
              <div className="uh-page uh-card">
                <Paper s={s} compact />
              </div>
              <div className="uh-panel-card uh-card">
                <AgentThread s={s} compact />
              </div>
            </>
          )}

          <div className="uh-toast">
            <Toast show={s.restored}>Restored the version from 2:14 pm</Toast>
          </div>
        </>
      )}
    </Stage>
  )
}
