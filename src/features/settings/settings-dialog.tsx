import { useEffect, useState, type ReactNode } from "react"
import { ArrowSquareOutIcon, GearSixIcon, LifebuoyIcon, RobotIcon, InfoIcon, type Icon } from "@underleaf/document-export/product-icons"

import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { Segmented } from "@/components/ui/segmented"
import { Switch } from "@/components/ui/switch"
import { AboutUpdates } from "@/features/app-update/update-settings"
import { AgentSettings } from "@/features/local-agent/agent-settings"
import { ConnectApps } from "@/features/local-agent/connect-apps"
import { setAnalyticsCapturing } from "@/lib/analytics"
import { desktopApp, type CommandLineStatus } from "@/lib/desktop-app"
import { ACCENTS, setAccent, useAccent } from "@/lib/app-accent"
import { appIconImage, useAppIcon, type AppIcon } from "@/lib/app-icon"
import { localTelemetry } from "@/lib/product-mode"
import { useThemeStore } from "@/lib/theme-store"
import { setSidebarSide, useSidebarSide } from "@/features/page-settings/sidebar-side"
import { cn } from "@/lib/utils"

import { useSettingsStore, type SettingsSection } from "./settings-store"
import { readAnalyticsChoice, saveAnalyticsChoice, type AnalyticsChoice } from "./analytics-choice-client"
import { SUPPORT_LINKS } from "./support-links"

const SECTIONS: readonly { id: SettingsSection; label: string; icon: Icon }[] = [
  { id: "general", label: "General", icon: GearSixIcon },
  { id: "agents", label: "AI agents", icon: RobotIcon },
  { id: "help", label: "Help & support", icon: LifebuoyIcon },
  { id: "about", label: "About", icon: InfoIcon },
]

/** A group of rows on a faint inset, as a macOS settings pane draws them. */
function Group({ children }: { children: ReactNode }) {
  return <div className="rounded-lg bg-background/60 px-3 ring-1 ring-line">{children}</div>
}

function Row({ title, hint, children, wide = false }: { title: string; hint?: string; children: ReactNode; wide?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-4 border-b border-line py-2 last:border-b-0">
      <div className="min-w-0">
        <p className="text-ui">{title}</p>
        {hint ? <p className="text-2xs leading-snug text-muted-foreground" aria-live="polite">{hint}</p> : null}
      </div>
      <div className={cn("shrink-0", wide ? "w-auto" : "w-44")}>{children}</div>
    </div>
  )
}

/** The app's accent as a row of color wells, as macOS draws its own accent choice. */
function AccentPicker() {
  const accent = useAccent()
  return (
    <div role="radiogroup" aria-label="Accent color" className="flex items-center justify-end gap-1.5">
      {ACCENTS.map((option) => (
        <button
          key={option.id}
          type="button"
          role="radio"
          aria-checked={accent === option.id}
          aria-label={option.label}
          title={option.label}
          onClick={() => setAccent(option.id)}
          className="flex size-[18px] cursor-default items-center justify-center rounded-full outline-none ring-offset-2 ring-offset-background focus-visible:ring-2 focus-visible:ring-ring/50"
          style={{ backgroundColor: option.swatch }}
        >
          {accent === option.id ? <span className="size-1.5 rounded-full bg-white" /> : null}
        </button>
      ))}
    </div>
  )
}

function IconPicker({ icon, onChange }: { icon: AppIcon; onChange: (icon: AppIcon) => void }) {
  return (
    <div role="radiogroup" aria-label="App icon" className="flex items-start justify-end gap-3">
      {(["light", "dark"] as const).map((option) => (
        <button key={option} type="button" role="radio" aria-checked={icon === option} onClick={() => onChange(option)} className="group flex cursor-default flex-col items-center gap-1 outline-none">
          <span className={cn("rounded-[12px] p-0.5 ring-2 transition-colors", icon === option ? "ring-brand" : "ring-transparent group-hover:ring-line-strong")}>
            <img src={appIconImage(option)} alt="" draggable={false} className="size-10" />
          </span>
          <span className={cn("text-2xs", icon === option ? "text-foreground" : "text-muted-foreground")}>{option === "light" ? "Light" : "Dark"}</span>
        </button>
      ))}
    </div>
  )
}

/** The usage-analytics choice, kept by the app in its settings file. */
function useAnalyticsChoice() {
  const [state, setState] = useState<AnalyticsChoice | null>(null)
  useEffect(() => {
    let current = true
    readAnalyticsChoice().then((value) => { if (current) setState(value) }).catch(() => undefined)
    return () => { current = false }
  }, [])
  const change = (enabled: boolean) => {
    const before = state
    setState((now) => now ? { ...now, enabled } : now)
    saveAnalyticsChoice(enabled)
      .then((value) => { setState(value); setAnalyticsCapturing(value.enabled) })
      .catch(() => setState(before))
  }
  return { state, change }
}

/** `underleaf` in a terminal: the app's own program, put on the PATH and updated with the app. */
function CommandLine() {
  const commandLine = desktopApp()?.commandLine
  const [state, setState] = useState<CommandLineStatus | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  useEffect(() => {
    let current = true
    commandLine?.status().then((value) => { if (current) setState(value) }, () => undefined)
    return () => { current = false }
  }, [commandLine])
  if (!commandLine || !state) return null
  const ready = state.installed && state.onPath
  const install = () => {
    setBusy(true)
    setError("")
    commandLine.install().then(setState, (reason: unknown) => setError(String(reason))).finally(() => setBusy(false))
  }
  const hint = error || (ready
    ? `Run underleaf in a new terminal to read, check and print documents, or serve them to agents. It updates with the app.`
    : `Read, check and print documents from a terminal, and serve them to agents. Installs ${state.path} and adds it to your PATH.`)
  return (
    <Row title="Command line" hint={hint}>
      <div className="flex justify-end">
        {ready ? <span className="text-ui text-muted-foreground" data-testid="command-line-installed">Installed</span> : <Button size="sm" variant="outline" disabled={busy} onClick={install}>{busy ? "Installing…" : "Install"}</Button>}
      </div>
    </Row>
  )
}

function General() {
  const theme = useThemeStore((state) => state.theme)
  const setTheme = useThemeStore((state) => state.setTheme)
  const analytics = useAnalyticsChoice()
  const sidebarSide = useSidebarSide()
  const [icon, setIcon] = useAppIcon()
  return (
    <Group>
      <Row title="Appearance" hint="Light, dark, or follow the system.">
        <Segmented label="Appearance" value={theme} onChange={setTheme} options={[{ value: "light", label: "Light" }, { value: "dark", label: "Dark" }, { value: "system", label: "Auto" }]} />
      </Row>
      <Row title="Accent color" hint="The caret, selection, menus and buttons." wide>
        <AccentPicker />
      </Row>
      {setIcon ? (
        <Row title="App icon" hint="The icon in the Dock or taskbar while Underleaf runs." wide>
          <IconPicker icon={icon} onChange={setIcon} />
        </Row>
      ) : null}
      <Row title="Sidebar" hint="The side the document panel opens on. The outline takes the other side.">
        <Segmented label="Sidebar" value={sidebarSide} onChange={setSidebarSide} options={[{ value: "left", label: "Left" }, { value: "right", label: "Right" }]} />
      </Row>
      {analytics.state ? (
        <Row title="Usage analytics" hint={analytics.state.locked ? "Set by an environment variable (DO_NOT_TRACK, UNDERLEAF_TELEMETRY or CI) on this computer." : "Anonymous, and never your documents. Turning it back on takes effect the next time Underleaf starts."}>
          <div className="flex justify-end"><Switch aria-label="Usage analytics" checked={analytics.state.enabled} disabled={analytics.state.locked} onCheckedChange={analytics.change} /></div>
        </Row>
      ) : null}
      <CommandLine />
    </Group>
  )
}

function LinkList({ links }: { links: readonly { label: string; hint: string; href: string }[] }) {
  return (
    <ul className="divide-y divide-line rounded-lg bg-background/60 px-3 ring-1 ring-line">
      {links.map((link) => (
        <li key={link.href}>
          <a href={link.href} target="_blank" rel="noreferrer" className="flex items-center justify-between gap-4 py-2">
            <span className="min-w-0">
              <span className="block text-ui">{link.label}</span>
              <span className="block text-2xs text-muted-foreground">{link.hint}</span>
            </span>
            <ArrowSquareOutIcon className="size-4 shrink-0 text-muted-foreground" />
          </a>
        </li>
      ))}
    </ul>
  )
}

function About() {
  const app = desktopApp()
  const version = app?.appVersion ?? localTelemetry()?.version
  return (
    <div className="flex flex-col gap-4">
      <AboutUpdates version={version} />
      <LinkList links={SUPPORT_LINKS.legal} />
    </div>
  )
}

const TITLES: Record<SettingsSection, { title: string; line: string }> = {
  general: { title: "General", line: "How Underleaf looks." },
  agents: { title: "AI agents", line: "The assistants in the Agent panel. They run on this computer with your own account; Underleaf never sees your sign-in." },
  help: { title: "Help & support", line: "Guides, answers and a way to reach us." },
  about: { title: "About", line: "Version, updates and legal." },
}

function AgentPreferences() {
  const [side, setSide] = useState<"inside" | "outside">("inside")
  return (
    <>
      <Segmented label="AI setup" value={side} onChange={setSide} options={[
        { value: "inside", label: "AI in Underleaf" },
        { value: "outside", label: "Underleaf in other apps" },
      ]} />
      <div className="mt-4" hidden={side !== "inside"}>
        <p className="mb-3 px-1 text-xs text-muted-foreground">{TITLES.agents.line}</p>
        <AgentSettings />
      </div>
      {side === "outside" && <ConnectApps />}
    </>
  )
}

function Pane({ section }: { section: SettingsSection }) {
  if (section === "agents") return <AgentPreferences />
  const head = TITLES[section]
  return (
    <>
      <p className="mb-3 px-1 text-2xs text-muted-foreground">{head.line}</p>
      {section === "general" ? <General /> : null}
      {section === "help" ? <LinkList links={SUPPORT_LINKS.help} /> : null}
      {section === "about" ? <About /> : null}
    </>
  )
}

function Toolbar({ section, onSection, title }: { section: SettingsSection; onSection: (id: SettingsSection) => void; title: ReactNode }) {
  return (
    <>
      {title}
      <nav aria-label="Settings sections" className="mt-1.5 flex justify-center gap-0.5 px-4">
        {SECTIONS.map(({ id, label, icon: Glyph }) => (
          <button
            key={id}
            type="button"
            aria-current={section === id ? "page" : undefined}
            onClick={() => onSection(id)}
            className={cn("flex w-[76px] cursor-default flex-col items-center gap-0.5 rounded-md px-2 py-1 text-2xs outline-none transition-colors focus-visible:outline-none", section === id ? "bg-black/[0.07] text-foreground dark:bg-white/10" : "text-muted-foreground hover:text-foreground")}
          >
            <Glyph className="size-[22px]" />{label}
          </button>
        ))}
      </nav>
    </>
  )
}

/**
 * Settings as a window of its own (the desktop app, route `/settings`): a
 * toolbar of tabs under the title, then the pane, as a macOS settings window.
 */
export function SettingsWindow({ section, onSection }: { section: SettingsSection; onSection: (id: SettingsSection) => void }) {
  useEffect(() => {
    document.documentElement.classList.add("launcher-window")
    document.title = "Settings"
    // Escape closes the Settings window, as it closes the dialog in the browser.
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) void desktopApp()?.closeWindow?.()
    }
    document.addEventListener("keydown", onKeyDown)
    return () => {
      document.removeEventListener("keydown", onKeyDown)
      document.documentElement.classList.remove("launcher-window")
    }
  }, [])
  return (
    <div className="flex h-screen cursor-default select-none flex-col">
      <div data-app-drag className="shrink-0 border-b border-line pb-2 pt-3">
        <Toolbar section={section} onSection={onSection} title={<h1 className="pt-0.5 text-center font-sans text-ui font-semibold">{TITLES[section].title}</h1>} />
      </div>
      <div className="min-h-0 flex-1 select-text overflow-y-auto px-5 py-4"><Pane section={section} /></div>
    </div>
  )
}

/** Settings in a dialog, for the editor in a browser. In the desktop app they are a window (`SettingsWindow`). */
export function SettingsDialog() {
  const open = useSettingsStore((state) => state.open)
  const section = useSettingsStore((state) => state.section)
  const close = useSettingsStore((state) => state.close)
  const openSettings = useSettingsStore((state) => state.openSettings)
  if (section === "agents") return <AgentPreferences />
  const head = TITLES[section]
  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) close() }}>
      <DialogContent showCloseButton className="flex h-[min(560px,calc(100vh-4rem))] w-[600px] max-w-[calc(100%-2rem)] cursor-default select-none flex-col gap-0 overflow-hidden rounded-xl bg-background/90 p-0 shadow-2xl ring-1 ring-black/10 backdrop-blur-2xl sm:max-w-[600px] dark:ring-white/10">
        <div className="relative shrink-0 border-b border-line bg-desk/70 pb-2 pt-3">
          <Toolbar section={section} onSection={openSettings} title={<><DialogTitle className="text-center font-sans text-ui font-semibold">{head.title}</DialogTitle><DialogDescription className="sr-only">{head.line}</DialogDescription></>} />
        </div>
        <div className="min-h-0 flex-1 select-text overflow-y-auto px-5 py-4"><Pane section={section} /></div>
      </DialogContent>
    </Dialog>
  )
}
