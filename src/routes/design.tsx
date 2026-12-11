import { useState, type ReactNode } from "react"
import { createFileRoute } from "@tanstack/react-router"
import { ExportIcon, MagnifyingGlassIcon, PlusIcon } from "@phosphor-icons/react"

import { NotFoundPage } from "@/components/not-found"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Kbd } from "@/components/ui/kbd"
import { Segmented } from "@/components/ui/segmented"
import { Switch } from "@/components/ui/switch"

/**
 * The design system, rendered: every token and shared component on one page
 * (docs/design-system.md). Development builds only; it is a reference for
 * people working on the product, not a product page.
 */
export const Route = createFileRoute("/design")({
  component: import.meta.env.DEV ? DesignSystemPage : NotFoundPage,
})

const COLORS = [
  ["desk", "bg-desk", "App background around pages and panels"],
  ["background", "bg-background", "Surfaces: cards, the home inset"],
  ["popover", "bg-popover", "Floating surfaces and panels"],
  ["foreground", "bg-foreground", "Ink: text and the selected switch"],
  ["muted-foreground", "bg-muted-foreground", "Secondary text"],
  ["ink-faint", "bg-ink-faint", "Meta text, icons at rest, group labels"],
  ["line", "bg-line", "Hairlines and borders"],
  ["line-strong", "bg-line-strong", "Edges of floating surfaces, inputs"],
  ["fill-hover", "bg-fill-hover", "The one hover fill"],
  ["fill-pressed", "bg-fill-pressed", "Pressed, open and current items"],
  ["fill-selected", "bg-fill-selected", "Selected rows"],
  ["brand", "bg-brand", "The accent: caret, selection, focus, main action"],
] as const

const TYPE = [
  ["text-2xs", "11", "Meta, group labels, kbd"],
  ["text-xs", "12", "Secondary labels, small controls"],
  ["text-ui", "13", "Default for menus, rows and buttons"],
  ["text-sm", "14", "Body text in dialogs and lists"],
  ["text-base", "16", "Card titles (serif)"],
  ["text-lg", "18", "Section and dialog titles (serif)"],
  ["text-xl", "20", "Page titles (serif)"],
] as const

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-4 border-line border-t py-8 first:border-t-0">
      <h2 className="font-title text-lg">{title}</h2>
      {children}
    </section>
  )
}

function DesignSystemPage() {
  const [segment, setSegment] = useState<"one" | "two" | "three">("two")
  const [on, setOn] = useState(true)
  return (
    <div className="min-h-dvh bg-desk">
      <main className="mx-auto max-w-4xl px-6 py-12">
        <h1 className="font-title text-3xl">Design system</h1>
        <p className="mt-2 max-w-xl text-sm text-muted-foreground">
          Tokens live in <code className="font-mono text-xs">src/index.css</code>; rules in{" "}
          <code className="font-mono text-xs">docs/design-system.md</code>. The page is the hero; everything around it is quieter.
        </p>

        <Section title="Color">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {COLORS.map(([name, swatch, use]) => (
              <div key={name} className="flex items-center gap-3 rounded-lg bg-background p-2.5 shadow-[0_0_0_0.5px_var(--line)]">
                <span className={`size-9 shrink-0 rounded-md shadow-[inset_0_0_0_0.5px_var(--line-strong)] ${swatch}`} />
                <span className="min-w-0">
                  <span className="block font-mono text-xs">{name}</span>
                  <span className="block text-2xs text-ink-faint">{use}</span>
                </span>
              </div>
            ))}
          </div>
        </Section>

        <Section title="Type">
          <div className="flex flex-col gap-3">
            {TYPE.map(([cls, px, use]) => (
              <div key={cls} className="flex items-baseline gap-4">
                <span className="w-24 shrink-0 font-mono text-2xs text-ink-faint">{cls} · {px}</span>
                <span className={`${cls} ${Number(px) >= 16 ? "font-title" : ""}`}>Submission-ready documents</span>
                <span className="ml-auto hidden text-2xs text-ink-faint sm:block">{use}</span>
              </div>
            ))}
          </div>
        </Section>

        <Section title="Radius and elevation">
          <div className="flex flex-wrap gap-6">
            {([["rounded-md", "6 · controls"], ["rounded-lg", "10 · cards"], ["surface-floating", "12 · menus"], ["surface-panel", "16 · panels"]] as const).map(([cls, label]) => (
              <div key={cls} className="flex flex-col items-center gap-2">
                <span className={`size-20 bg-background shadow-[0_0_0_0.5px_var(--line-strong)] ${cls}`} />
                <span className="text-2xs text-ink-faint">{label}</span>
              </div>
            ))}
            {(["shadow-xs", "shadow-md", "shadow-lg", "shadow-page"] as const).map((cls) => (
              <div key={cls} className="flex flex-col items-center gap-2">
                <span className={`size-20 rounded-lg bg-background ${cls}`} />
                <span className="text-2xs text-ink-faint">{cls}</span>
              </div>
            ))}
          </div>
        </Section>

        <Section title="Controls">
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="brand"><PlusIcon data-icon="inline-start" />New document</Button>
            <Button>Primary</Button>
            <Button variant="secondary">Secondary</Button>
            <Button variant="ghost">Ghost</Button>
            <Button variant="ghost" size="icon" aria-label="Search"><MagnifyingGlassIcon /></Button>
            <Button variant="ghost" size="icon" aria-label="Export"><ExportIcon /></Button>
            <Button variant="destructive">Delete</Button>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <Input placeholder="Search documents" className="w-56" />
            <Segmented label="Example" className="w-56" value={segment} onChange={setSegment} options={[{ value: "one", label: "One" }, { value: "two", label: "Two" }, { value: "three", label: "Three" }]} />
            <Switch checked={on} onCheckedChange={setOn} />
            <span className="flex items-center gap-1"><Kbd>⌘</Kbd><Kbd>K</Kbd></span>
          </div>
        </Section>

        <Section title="Menu">
          <div className="surface-floating w-64 p-1">
            <div className="px-2 pt-1.5 pb-1 font-medium text-2xs text-ink-faint">Document</div>
            <div className="menu-row bg-fill-hover">Page settings</div>
            <div className="menu-row">Version history<span className="ml-auto text-2xs text-ink-faint tracking-wide">⌘⌥Y</span></div>
            <div className="menu-row">Export<span className="ml-auto text-2xs text-ink-faint tracking-wide">⌘E</span></div>
          </div>
        </Section>
      </main>
    </div>
  )
}
