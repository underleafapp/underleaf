import {
  ArrowUpIcon, CaretDownIcon, StopIcon, TextBIcon, TextItalicIcon, CheckIcon,
  ExportIcon, ListNumbersIcon, ListBulletsIcon, MagnifyingGlassIcon, SidebarSimpleIcon, SpinnerGapIcon,
} from "@underleaf/document-export/product-icons"
import { useEffect, useRef, useState, type CSSProperties, type RefObject } from "react"
import { useHasScrolled } from "@/components/landing/motion"
import { Stage } from "@/vendor/stageshow/kit/stage"
import type { Act } from "@/vendor/stageshow/kit/act"
import { Bar, Caret } from "@/vendor/stageshow/kit/window"
import { Collapse } from "@/vendor/stageshow/kit/motion/Collapse"
import { Stream } from "@/vendor/stageshow/kit/motion/Stream"
import { Toast } from "@/vendor/stageshow/kit/parts/Toast"
import { Chart } from "@/vendor/stageshow/kit/chart"
import { DEFAULT_LOOK, TABS, TabPanel, useDemoCommands, lookFont, type Look, type Tab } from "./hero-demo-panels"
import "./hero-demo.css"

// The landing hero, built with Stageshow. One story, told in the editor as it
// is today: you ask Chipi (your own Claude) for a section, it
// reads the paper, writes the section onto the page, checks it, and says what
// it did. The loop resets with a visible cause: restoring the earlier version
// from history puts the paper back.
//
// Real strings: the paper's title, the headings, the prompt, the agent's step
// lines (the panel's own wording), the new paragraph and the reply.
// Everything else is placeholder lines.
// The first click hands the demo to the visitor (see useLiveDemo).

type Step = "off" | "running" | "done"
type S = {
  typed: string
  asked: string
  answer: string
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
const PARAGRAPH = "Comparisons per key grow slowly until p nears ½, then climb sharply, as the analysis predicts. Figure 2 plots both regimes."
const WORDS = PARAGRAPH.split(" ").length
const REPLY = "Added section 3 with Figure 2. Every reference resolves."
const REPLY_WORDS = REPLY.split(" ").length
const NOISE = [8, 9, 10, 12, 14, 18, 24, 33, 47]

const initial: S = {
  typed: "",
  asked: PROMPT,
  answer: REPLY,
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

/** From the finished page (shown until the visitor scrolls): roll back, then the agent writes the section again, ending where it began. */
async function script(a: Act<S>) {
  await a.wait(900)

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

type Live = {
  tab: Tab
  onTab: (tab: Tab) => void
  draft: string
  onDraft: (draft: string) => void
  onSend: () => void
  busy: boolean
  look: Look
  onLook: (look: Look) => void
  docRef: RefObject<HTMLDivElement | null>
  composerRef: RefObject<HTMLTextAreaElement | null>
}

function Composer({ s, compact, live }: { s: S; compact: boolean; live: Live | null }) {
  const running = live ? live.busy : s.sent && s.check !== "done"
  let text
  if (s.sent && compact && running) text = <StepLine name={current(s)} step={s[current(s)]} />
  else if (live) {
    text = (
      <textarea
        ref={live.composerRef}
        className="uh-input"
        aria-label="Demo prompt"
        rows={2}
        value={live.draft}
        placeholder={s.section ? "Ask for an edit, a draft or a check…" : PROMPT}
        onChange={(event) => live.onDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.shiftKey) {
            event.preventDefault()
            live.onSend()
          }
        }}
      />
    )
  } else if (s.sent) text = <span className="uh-placeholder">Ask for an edit, a draft or a check…</span>
  else text = (
    <>
      {s.typed || <span className="uh-placeholder">Ask for an edit, a draft or a check…</span>}
      {s.typed && <Caret />}
    </>
  )
  const ready = live ? !live.busy : !s.sent && s.typed.length > 0
  return (
    <div className="uh-composer">
      <div className="uh-composer-text">{text}</div>
      <div className="uh-composer-foot">
        <span className="uh-picker">Claude <CaretDownIcon className="size-3" /></span>
        {running
          ? <span className="uh-send uh-stop"><StopIcon className="size-3.5" /></span>
          : <button type="button" aria-label="Send" className="uh-send" data-on={ready || undefined} onClick={live?.onSend}><ArrowUpIcon className="size-3.5" /></button>}
      </div>
    </div>
  )
}

function AgentThread({ s, compact, live }: { s: S; compact: boolean; live: Live | null }) {
  const replyText = s.answer.split(" ").slice(0, s.reply).join(" ")
  const tab = live?.tab ?? "Chipi"
  return (
    <div className="uh-agent">
      {!compact && (
        <div className="uh-tabs" role="tablist">
          {TABS.map((name) => (
            <button key={name} type="button" role="tab" aria-selected={name === tab} data-on={name === tab || undefined} onClick={() => live?.onTab(name)}>{name}</button>
          ))}
        </div>
      )}
      {!compact && tab !== "Chipi" && live ? (
        <TabPanel look={live.look} onLook={live.onLook} />
      ) : (
        <>
          {!compact && <div className="uh-thread">
            <div className="uh-bubble" data-on={s.sent || undefined}>{s.asked}</div>
            <div className="uh-steps">
              <StepLine name="read" step={s.read} />
              <StepLine name="edit" step={s.edit} />
              <StepLine name="check" step={s.check} />
            </div>
            <p className="uh-reply">{replyText}</p>
          </div>}
          <Composer s={s} compact={compact} live={live} />
        </>
      )}
    </div>
  )
}

/** The editor's bottom toolbar, floating over the desk. */
function Dock({ live }: { live: Live | null }) {
  const { selected, run } = useDemoCommands(live?.docRef)
  return (
    <>
      {selected && <div className="uh-dock uh-marks" role="group" aria-label="Selected text">
        <button type="button" aria-label="Bold" {...run("bold")}><TextBIcon className="size-4" /></button>
        <button type="button" aria-label="Italic" {...run("italic")}><TextItalicIcon className="size-4" /></button>
      </div>}
      <div className="uh-dock" role="group" aria-label="Paragraph tools">
        <button type="button" className="uh-dock-turn" {...run("justifyLeft")}>Align left</button>
        <i />
        <button type="button" aria-label="Bulleted list" {...run("insertUnorderedList")}><ListBulletsIcon className="size-4" /></button>
        <button type="button" aria-label="Numbered list" {...run("insertOrderedList")}><ListNumbersIcon className="size-4" /></button>
        <i />
        <button type="button" className="uh-dock-turn" {...run("insertHorizontalRule")}>Insert rule</button>
      </div>
    </>
  )
}

function Paper({ s, compact, live }: { s: S; compact: boolean; live: Live | null }) {
  // Only static text takes typing, so React never redraws what a visitor changed
  const edit = live ? { contentEditable: true, suppressContentEditableWarning: true, spellCheck: false, "data-editable": true } : { "data-editable": true }
  const look = live?.look ?? DEFAULT_LOOK
  return (
    <div
      ref={live?.docRef}
      className="uh-doc"
      data-style={look.style}
      data-columns={look.columns}
      data-align={look.align}
      style={{ "--uh-font": lookFont(look) } as CSSProperties}
    >
      <div className="uh-title" {...edit}>Sorting under noise</div>
      {!compact && <div className="uh-authors" {...edit}>M. Okafor · J. Lindqvist</div>}

      <div className="uh-h" {...edit}>2&ensp;Method</div>
      <p className="uh-p" {...edit}>
        We sort <i>n</i> keys whose comparisons fail with probability <i>p</i>. Repeating each comparison drives the error toward zero.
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

/** Keeps the scripted frame on hand, for the moment a visitor takes over. */
function Track({ s, to }: { s: S; to: RefObject<S> }) {
  useEffect(() => {
    to.current = s
  })
  return null
}

/** The demo after the first click: the visitor's tabs, page look and prompts. */
function useLiveDemo() {
  const [live, setLive] = useState<S | null>(null)
  const [tab, setTab] = useState<Tab>("Chipi")
  const [draft, setDraft] = useState("")
  const [busy, setBusy] = useState(false)
  const [look, setLook] = useState(DEFAULT_LOOK)
  const frame = useRef<S>(initial)
  const docRef = useRef<HTMLDivElement>(null)
  const composerRef = useRef<HTMLTextAreaElement>(null)
  const focus = useRef<null | { at: "composer" } | { at: "page"; x: number; y: number }>(null)
  const timers = useRef<number[]>([])

  useEffect(() => () => timers.current.forEach((timer) => window.clearTimeout(timer)), [])

  // Put the caret where the visitor clicked, now that the page takes typing
  useEffect(() => {
    const target = focus.current
    if (!live || !target) return
    focus.current = null
    requestAnimationFrame(() => {
      if (target.at === "composer") return composerRef.current?.focus()
      const range = document.caretRangeFromPoint?.(target.x, target.y)
      const field = range?.startContainer.parentElement?.closest<HTMLElement>("[contenteditable=true]")
      if (!range || !field) return
      field.focus()
      const selection = window.getSelection()
      selection?.removeAllRanges()
      selection?.addRange(range)
    })
  }, [live])

  function takeOver(event: React.PointerEvent | React.FocusEvent) {
    if (live) return
    const target = event.target as HTMLElement
    if (target === event.currentTarget || target.closest(".uh-composer")) focus.current = { at: "composer" }
    else if ("clientX" in event && target.closest("[data-editable]")) focus.current = { at: "page", x: event.clientX, y: event.clientY }
    // Settle on a whole frame: the finished run, or the page before it
    const s = frame.current
    setLive(s.section && !s.restored ? POSTER : initial)
    if (!s.sent) setDraft(s.typed)
  }

  function send() {
    if (!live || busy) return
    const asked = draft.trim() || (live.section ? "" : PROMPT)
    if (!asked) return
    const writes = !live.section
    const answer = writes ? REPLY : "This is a preview, so nothing changed. Install Underleaf and your own agent makes this edit."
    setDraft("")
    setBusy(true)
    setLive({ ...live, asked, answer, sent: true, read: "running", edit: "off", check: "off", reply: 0 })
    let t = 0
    const at = (ms: number, patch: Partial<S>) => {
      t += ms
      timers.current.push(window.setTimeout(() => setLive((v) => v && { ...v, ...patch }), t))
    }
    if (writes) {
      at(900, { read: "done", edit: "running" })
      at(400, { section: true })
      t += 350 // the section drops in before it fills
      for (let count = 1; count <= WORDS; count += 1) at(55, { words: count })
      at(200, { chart: true })
      at(600, { edit: "done", check: "running" })
      at(900, { check: "done" })
    } else at(900, { read: "done" })
    const words = answer.split(" ").length
    for (let count = 1; count <= words; count += 1) at(70, { reply: count })
    timers.current.push(window.setTimeout(() => setBusy(false), t))
  }

  const state: Live = { tab, onTab: setTab, draft, onDraft: setDraft, onSend: send, busy, look, onLook: setLook, docRef, composerRef }
  return { live, state: live ? state : null, frame, takeOver }
}

export function HeroDemo() {
  const { live, state, frame, takeOver } = useLiveDemo()
  const scrolled = useHasScrolled()
  return (
    <div onPointerDownCapture={takeOver} onFocusCapture={takeOver} tabIndex={live ? -1 : 0} role="group" aria-label="Try the editor demo" data-live={live ? true : undefined} className="uh-host">
    <Stage<S>
      width={1000}
      height={520}
      compact={{ below: 760, width: 358, height: 540 }}
      initial={POSTER}
      poster={live ?? POSTER}
      script={live || !scrolled ? undefined : script}
      keys={{ wide: "bottom-right", compact: "bottom" }}
      accent="#d96a2b"
      className="uh"
    >
      {(scripted, _rect, layout) => {
        const s = live ?? scripted
        return (
        <>
          {!live && <Track s={scripted} to={frame} />}
          {layout === "wide" ? (
            // The editor window: header, outline, the page on its desk, the side panel
            <div className="uh-win uh-card">
              <div className="uh-main">
                <header className="uh-head">
                  <span className="uh-head-left">
                    <span className="uh-lights" aria-hidden><i /><i /><i /></span>
                    <span className="uh-head-icons"><span data-on><ListBulletsIcon className="size-4" /></span></span>
                  </span>
                  <span className="uh-head-title">Sorting under noise</span>
                  <span />
                </header>
                <div className="uh-body">
                  <aside className="uh-side">
                    <Outline section={s.section} />
                  </aside>
                  <div className="uh-desk">
                    <div className="uh-sheet">
                      <Paper s={s} compact={false} live={state} />
                    </div>
                    <Dock live={state} />
                  </div>
                </div>
              </div>
              <aside className="uh-panel">
                <div className="uh-panel-top">
                  <span className="uh-head-icons">
                    <span><MagnifyingGlassIcon className="size-4" /></span>
                    <span><ExportIcon className="size-4" /></span>
                    <span data-on><SidebarSimpleIcon className="size-4 -scale-x-100" /></span>
                  </span>
                </div>
                <AgentThread s={s} compact={false} live={state} />
              </aside>
            </div>
          ) : (
            <>
              <div className="uh-page uh-card">
                <Paper s={s} compact live={state} />
              </div>
              <div className="uh-panel-card uh-card">
                <AgentThread s={s} compact live={state} />
              </div>
            </>
          )}

          <div className="uh-toast">
            <Toast show={s.restored}>Restored the version from 2:14 pm</Toast>
          </div>
        </>
        )
      }}
    </Stage>
    </div>
  )
}
