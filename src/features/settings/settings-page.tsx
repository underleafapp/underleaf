import { Link } from "@tanstack/react-router"
import { useEffect, useState } from "react"
import { ArrowLeftIcon } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { useBreakpoint } from "@/lib/use-media-query"
import { SectionContent, SectionNav, SettingsSidebar, SECTIONS, type SectionId } from "./settings-navigation"

export function SettingsPage({ initialSection }: { initialSection?: SectionId } = {}) {
  const isMobile = useBreakpoint("mobile")
  const [activeSection, setActiveSection] = useState<SectionId>(initialSection ?? "account")
  const [mobileSection, setMobileSection] = useState<SectionId | null>(initialSection ?? null)

  useEffect(() => {
    setActiveSection(initialSection ?? "account")
    setMobileSection(initialSection ?? null)
  }, [initialSection])

  if (isMobile && mobileSection) {
    return (
      <div className="flex flex-col h-dvh bg-muted dark:bg-card">
        <header className="flex items-center gap-2 px-4 h-11 border-b border-border/30 shrink-0 bg-background dark:bg-card">
          <Button variant="ghost" size="icon-sm" onClick={() => setMobileSection(null)} aria-label="Back to settings">
            <ArrowLeftIcon className="size-4" />
          </Button>
          <h1 className="font-medium text-sm">{SECTIONS.find((s) => s.id === mobileSection)?.label}</h1>
        </header>
        <div className="flex-1 min-h-0 bg-background">
          <SectionContent activeSection={mobileSection} />
        </div>
      </div>
    )
  }

  return (
    <div className="flex flex-col h-dvh overflow-hidden bg-muted dark:bg-card mac:bg-transparent mac:dark:bg-transparent">
      <div className="flex flex-1 min-h-0 relative">
        {!isMobile && (
          <aside className="flex w-80 shrink-0 flex-col bg-muted dark:bg-card mac:w-[260px] mac:border-r mac:border-border/60 mac:bg-transparent mac:dark:bg-transparent">
            <SettingsSidebar activeSection={activeSection} onSectionChange={setActiveSection} />
          </aside>
        )}

        <main className="relative m-0 flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden border border-border/40 bg-background shadow-xs md:mb-3 md:mr-3 md:mt-3 md:rounded-2xl mac:md:m-0 mac:md:rounded-none">
          {isMobile ? (
            <>
              <header className="flex h-11 shrink-0 items-center gap-2 border-b border-border/30 px-4">
                <Link
                  to="/home"
                  aria-label="Back to documents"
                  className="-ml-1 flex size-8 items-center justify-center rounded-md text-foreground/70 transition-colors hover:bg-neutral-200 dark:hover:bg-neutral-800"
                >
                  <ArrowLeftIcon className="size-4" />
                </Link>
                <h1 className="text-sm font-medium">Settings</h1>
              </header>
              <div className="flex-1 overflow-y-auto bg-background p-4 pt-5">
                <SectionNav
                  activeSection={activeSection}
                  onSectionChange={(section) => {
                    setActiveSection(section)
                    setMobileSection(section)
                  }}
                />
              </div>
            </>
          ) : (
            <SectionContent activeSection={activeSection} />
          )}
        </main>
      </div>
    </div>
  )
}
