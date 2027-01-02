import { useEffect, useRef, useState, type RefObject } from "react"
import {
  ArrowUpIcon,
  CheckIcon,
  FileTextIcon,
  HighlighterIcon,
  ListBulletsIcon,
  ListNumbersIcon,
  RowsIcon,
  SidebarSimpleIcon,
  SparkleIcon,
  SpinnerGapIcon,
  StopIcon,
  TextBIcon,
  TextHTwoIcon,
  TextItalicIcon,
  TextUnderlineIcon,
} from "@underleaf/document-export/product-icons"
import { useHasScrolled } from "@/components/landing/motion"
import { Stage } from "@/vendor/stageshow/kit/stage"
import { Caret } from "@/vendor/stageshow/kit/window"
import { Toast } from "@/vendor/stageshow/kit/parts/Toast"
import {
  AgentPicker,
  DEFAULT_LOOK,
  FormatPane,
  HistoryPane,
  Outline,
  Paper,
  SURFACES,
  TABS,
  documentStyle,
  useDemoCommands,
  versionById,
  type Look,
  type Tab,
  type VersionId,
  type VersionItem,
} from "./hero-demo-panels"
import { POSTER, PROMPT, REPLY, WORDS, REPLY_WORDS, initial, script, type S } from "./hero-demo-script"
import "./hero-demo.css"

type ViewMode = "pages" | "continuous"
type Step = S["read"]
type Live = {
  tab: Tab
  onTab: (tab: Tab) => void
  draft: string
  onDraft: (draft: string) => void
  onSend: () => void
  onStop: () => void
  busy: boolean
  look: Look
  onLook: (look: Look) => void
  docRef: RefObject<HTMLDivElement | null>
  composerRef: RefObject<HTMLTextAreaElement | null>
  version: VersionId | null
  onVersion: (version: VersionId | null) => void
  onRestore: (item: VersionItem) => void
  panelOpen: boolean
  onPanelOpen: (open: boolean) => void
  ask: () => void
}

const STEP_LABELS = {
  read: ["Reading the document…", "Read the document"],
  edit: ["Editing the document…", "Edited the document"],
  check: ["Checking the document…", "Checked the document"],
} as const

const RESTORE_TEXT = "Restored the version from Today, 1:48 PM."

function snapshotS(s: S, snapshot: "results" | "before"): S {
  if (snapshot === "results") return { ...s, section: true, words: WORDS, chart: true, reply: s.reply || REPLY_WORDS }
  return { ...s, section: false, words: 0, chart: false }
}

function currentStep(s: S): keyof typeof STEP_LABELS {
  if (s.check !== "off") return "check"
  if (s.edit !== "off") return "edit"
  return "read"
}

function Track({ s, to }: { s: S; to: { current: S } }) {
  useEffect(() => { to.current = s })
  return null
}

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

function Composer({ s, compact, live }: { s: S; compact: boolean; live: Live | null }) {
  const running = live ? live.busy : s.sent && s.check !== "done"
  let text
  if (s.sent && compact && running) text = <StepLine name={currentStep(s)} step={s[currentStep(s)]} />
  else if (live) {
    text = (
      <textarea
        ref={live.composerRef}
        className="uh-input"
        aria-label="Demo prompt"
        rows={2}
        value={live.draft}
        placeholder={s.section ? "Ask for an edit or a check…" : PROMPT}
        onChange={(event) => live.onDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.shiftKey) {
            event.preventDefault()
            live.onSend()
          }
        }}
      />
    )
  } else if (s.sent) text = <span className="uh-placeholder">Ask for an edit or a check…</span>
  else text = <>{s.typed || <span className="uh-placeholder">Ask for an edit or a check…</span>}{s.typed && <Caret />}</>
  const ready = live ? !live.busy && (live.draft.trim().length > 0 || !s.section) : !s.sent && s.typed.length > 0
  return (
    <div className="uh-composer">
      <div className="uh-composer-text">{text}</div>
      <div className="uh-composer-foot">
        <AgentPicker />
        {running ? (
          <button type="button" aria-label="Stop" className="uh-send uh-stop" onClick={() => live?.onStop()}>
            <StopIcon className="size-3.5" />
          </button>
        ) : (
          <button type="button" aria-label="Send" className="uh-send" data-on={ready || undefined} onClick={() => live?.onSend()}>
            <ArrowUpIcon className="size-3.5" />
          </button>
        )}
      </div>
    </div>
  )
}

function AgentPanel({ s, compact, live, tab, onTab, selectedVersion }: {
  s: S; compact: boolean; live: Live | null; tab: Tab; onTab: (tab: Tab) => void; selectedVersion: VersionId | null
}) {
  const replyText = s.answer.split(" ").slice(0, s.reply).join(" ")
  const look = live?.look ?? DEFAULT_LOOK
  const running = live ? live.busy : s.sent && s.check !== "done"
  return (
    <div className="uh-agent">
      {!compact && (
        <div className="uh-tabs" role="tablist" aria-label="Document panel">
          {TABS.map((name) => (
            <button key={name} type="button" role="tab" aria-selected={name === tab} data-on={name === tab || undefined} onClick={() => onTab(name)}>
              {name}
              {name === "Chipi" && running && tab !== "Chipi" && <span className="uh-tab-dot" aria-label="working" />}
            </button>
          ))}
        </div>
      )}
      {!compact && tab === "Format" && <FormatPane look={look} onLook={(next) => live?.onLook(next)} />}
      {!compact && tab === "History" && <HistoryPane selected={selectedVersion} live={Boolean(live)} onSelect={(id) => live?.onVersion(id)} />}
      {(compact || tab === "Chipi") && (
        <>
          {!compact && live && !s.sent && (
            <div className="uh-empty">
              <p>Try asking Chipi to write the missing section.</p>
              <button
                type="button"
                className="uh-chip"
                onClick={() => {
                  live.onDraft(PROMPT)
                  requestAnimationFrame(() => live.composerRef.current?.focus())
                }}
              >
                <SparkleIcon className="size-3.5 shrink-0" />
                <span>Add a Results section with a chart</span>
              </button>
            </div>
          )}
          {!compact && (s.sent || !live) && (
            <div className="uh-thread">
              <div className="uh-bubble" data-on={s.sent || undefined}>{s.asked}</div>
              <div className="uh-steps">
                <StepLine name="read" step={s.read} />
                <StepLine name="edit" step={s.edit} />
                <StepLine name="check" step={s.check} />
              </div>
              <p className="uh-reply">{replyText}</p>
            </div>
          )}
          <Composer s={s} compact={compact} live={live} />
        </>
      )}
    </div>
  )
}

function Dock({ live }: { live: Live | null }) {
  const { selected, run, apply } = useDemoCommands(live?.docRef)
  const prevent = (event: React.MouseEvent) => event.preventDefault()
  return (
    <>
      {selected && (
        <div className="uh-dock uh-marks" role="group" aria-label="Selected text">
          <button type="button" aria-label="Bold" title="Bold" {...run("bold")}><TextBIcon className="size-4" /></button>
          <button type="button" aria-label="Italic" title="Italic" {...run("italic")}><TextItalicIcon className="size-4" /></button>
          <button type="button" aria-label="Underline" title="Underline" {...run("underline")}><TextUnderlineIcon className="size-4" /></button>
          <button type="button" aria-label="Highlight" title="Highlight" onMouseDown={prevent} onClick={() => apply("hiliteColor", "#fde68a")}>
            <HighlighterIcon className="size-4" />
          </button>
        </div>
      )}
      <div className="uh-dock" role="toolbar" aria-label="Editing toolbar">
        <button type="button" aria-label="Heading 2" title="Heading 2" {...run("formatBlock", "<h2>")}><TextHTwoIcon className="size-4" /></button>
        <button type="button" aria-label="Bulleted list" title="Bulleted list" {...run("insertUnorderedList")}><ListBulletsIcon className="size-4" /></button>
        <button type="button" aria-label="Numbered list" title="Numbered list" {...run("insertOrderedList")}><ListNumbersIcon className="size-4" /></button>
        <i />
        <button type="button" className="uh-dock-ask" title="Ask Chipi" onClick={() => live?.ask()}>
          <SparkleIcon className="size-4" />
          <span>Ask Chipi</span>
        </button>
      </div>
    </>
  )
}

function useLiveDemo() {
  const [live, setLive] = useState<S | null>(null)
  const [tab, setTab] = useState<Tab>("Chipi")
  const [draft, setDraft] = useState("")
  const [busy, setBusy] = useState(false)
  const [look, setLook] = useState<Look>(DEFAULT_LOOK)
  const [version, setVersion] = useState<VersionId | null>(null)
  const [viewMode, setViewMode] = useState<ViewMode>("pages")
  const [panelOpen, setPanelOpen] = useState(true)
  const [notice, setNotice] = useState<string | null>(null)
  const frame = useRef<S>(initial)
  const docRef = useRef<HTMLDivElement>(null)
  const composerRef = useRef<HTMLTextAreaElement>(null)
  const focus = useRef<null | { at: "composer" } | { at: "page"; x: number; y: number }>(null)
  const timers = useRef<number[]>([])
  const noticeTimer = useRef<number | null>(null)

  useEffect(() => () => {
    timers.current.forEach((timer) => window.clearTimeout(timer))
    if (noticeTimer.current !== null) window.clearTimeout(noticeTimer.current)
  }, [])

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
      window.getSelection()?.removeAllRanges()
      window.getSelection()?.addRange(range)
    })
  }, [live])

  function clearTimers() {
    timers.current.forEach((timer) => window.clearTimeout(timer))
    timers.current = []
  }

  function notify(message: string) {
    setNotice(message)
    if (noticeTimer.current !== null) window.clearTimeout(noticeTimer.current)
    noticeTimer.current = window.setTimeout(() => setNotice(null), 3200)
  }

  function takeOver(event?: React.PointerEvent<HTMLDivElement> | React.FocusEvent<HTMLDivElement>) {
    if (live) return
    const target = event?.target as HTMLElement | undefined
    if (event && target) {
      if (target === event.currentTarget || target.closest(".uh-composer")) focus.current = { at: "composer" }
      else if ("clientX" in event && target.closest("[data-editable]")) focus.current = { at: "page", x: event.clientX, y: event.clientY }
    }
    const s = frame.current
    setLive(s.section && !s.restored ? POSTER : initial)
    if (!s.sent) setDraft(s.typed)
  }

  function stop() {
    clearTimers()
    setBusy(false)
    setLive((v) => v && {
      ...v,
      read: v.read === "running" ? "done" : v.read,
      edit: v.edit === "running" ? "done" : v.edit,
      check: v.check === "running" ? "done" : v.check,
    })
  }

  function send() {
    if (!live || busy) return
    const asked = draft.trim() || (live.section ? "" : PROMPT)
    if (!asked) return
    const writes = !live.section && /result|plot|chart|figure|section/i.test(asked)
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
      t += 350
      for (let count = 1; count <= WORDS; count += 1) at(55, { words: count })
      at(200, { chart: true })
      at(600, { edit: "done", check: "running" })
      at(900, { check: "done" })
    } else at(900, { read: "done" })
    const words = answer.split(" ").length
    for (let count = 1; count <= words; count += 1) at(70, { reply: count })
    timers.current.push(window.setTimeout(() => setBusy(false), t))
  }

  function restore(item: VersionItem) {
    if (!live) return
    clearTimers()
    setBusy(false)
    setDraft("")
    setLive((v) => v && { ...v, ...(item.snapshot === "results" ? POSTER : initial) })
    setVersion(null)
    notify(`Restored the version from ${item.when}.`)
  }

  function ask() {
    setPanelOpen(true)
    setTab("Chipi")
    requestAnimationFrame(() => composerRef.current?.focus())
  }

  const state: Live | null = live ? {
    tab, onTab: setTab, draft, onDraft: setDraft, onSend: send, onStop: stop, busy,
    look, onLook: setLook, docRef, composerRef, version, onVersion: setVersion, onRestore: restore,
    panelOpen, onPanelOpen: setPanelOpen, ask,
  } : null
  return { live, state, frame, takeOver, docRef, notice, viewMode, setViewMode, panelOpen, setPanelOpen }
}

export function HeroDemo() {
  const { live, state, frame, takeOver, docRef, notice, viewMode, setViewMode, panelOpen, setPanelOpen } = useLiveDemo()
  const scrolled = useHasScrolled()

  function jump(target: string) {
    const el = docRef.current?.querySelector<HTMLElement>(`[data-anchor="${target}"]`)
    if (!el) return
    el.removeAttribute("data-flash")
    requestAnimationFrame(() => {
      el.setAttribute("data-flash", "true")
      window.setTimeout(() => el.removeAttribute("data-flash"), 900)
    })
  }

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
          const compact = layout !== "wide"
          const selectedItem = state ? versionById(state.version) : s.restored ? versionById("before") : undefined
          const viewS = selectedItem ? snapshotS(s, selectedItem.snapshot) : s
          const look = state?.look ?? DEFAULT_LOOK
          const activeTab: Tab = state ? state.tab : s.restored ? "History" : "Chipi"
          const selectedVersion: VersionId | null = state ? state.version : s.restored ? "before" : null
          const toastText = notice ?? (!live && s.restored ? RESTORE_TEXT : null)
          return (
            <>
              {!live && <Track s={scripted} to={frame} />}
              {!compact ? (
                <div className="uh-win uh-card">
                  <div className="uh-main">
                    <header className="uh-head">
                      <span className="uh-lights" aria-hidden><i /><i /><i /></span>
                      <span className="uh-head-title">Sorting under noise</span>
                      <span />
                    </header>
                    {selectedItem && (
                      <div className="uh-version" role="toolbar" aria-label="Saved version">
                        <span className="uh-version-when">{selectedItem.when}</span>
                        <button type="button" className="uh-version-btn" disabled={!state} onClick={() => state?.onVersion(null)}>Done</button>
                        <button type="button" className="uh-version-btn uh-primary" disabled={!state} onClick={() => state?.onRestore(selectedItem)}>Restore</button>
                      </div>
                    )}
                    <div className="uh-body">
                      <aside className="uh-side">
                        <Outline section={viewS.section} onJump={jump} />
                        <div className="uh-view-toggle" role="group" aria-label="View">
                          <button type="button" aria-label="Pages" title="Pages" aria-pressed={viewMode === "pages"} onClick={() => setViewMode("pages")}><FileTextIcon className="size-3.5" /></button>
                          <button type="button" aria-label="Continuous" title="Continuous" aria-pressed={viewMode === "continuous"} onClick={() => setViewMode("continuous")}><RowsIcon className="size-3.5" /></button>
                        </div>
                      </aside>
                      <div className="uh-desk" data-view={viewMode}>
                        <div className="uh-sheet-frame">
                          <div className="uh-sheet" data-dark-paper={SURFACES[look.surface].dark ? "" : undefined} style={documentStyle(look)}>
                            <Paper s={viewS} compact={false} look={look} editable={Boolean(live) && !selectedItem} docRef={docRef} />
                          </div>
                        </div>
                        {!selectedItem && <Dock live={state} />}
                      </div>
                    </div>
                  </div>
                  {panelOpen && (
                    <aside className="uh-panel">
                      <div className="uh-panel-top" aria-hidden />
                      <AgentPanel s={s} compact={false} live={state} tab={activeTab} onTab={(name) => state?.onTab(name)} selectedVersion={selectedVersion} />
                    </aside>
                  )}
                  <button
                    type="button"
                    className="uh-sidebar-toggle"
                    aria-label="Sidebar"
                    aria-expanded={panelOpen}
                    title={panelOpen ? "Hide sidebar" : "Show sidebar"}
                    onClick={() => setPanelOpen(!panelOpen)}
                  >
                    <SidebarSimpleIcon className="size-4 -scale-x-100" />
                  </button>
                </div>
              ) : (
                <>
                  <div className="uh-page uh-card" data-dark-paper={SURFACES[look.surface].dark ? "" : undefined} style={documentStyle(look)}>
                    <Paper s={viewS} compact look={look} editable={Boolean(live) && !selectedItem} docRef={docRef} />
                  </div>
                  <div className="uh-panel-card uh-card">
                    <AgentPanel s={s} compact live={state} tab="Chipi" onTab={() => undefined} selectedVersion={null} />
                  </div>
                </>
              )}
              <div className="uh-toast">
                <Toast show={Boolean(toastText)}>{compact ? "Version restored" : toastText ?? ""}</Toast>
              </div>
            </>
          )
        }}
      </Stage>
    </div>
  )
}
