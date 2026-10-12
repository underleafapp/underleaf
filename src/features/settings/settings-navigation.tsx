import { Link } from "@tanstack/react-router"
import { motion } from "motion/react"
import { ArrowLeftIcon, CreditCardIcon, RobotIcon, ShieldIcon, UserCircleIcon } from "@phosphor-icons/react"
import { cn } from "@/lib/utils"
import { AccountSection } from "./account-section"
import { PrivacySection } from "./privacy-section"
import { AiUsageSection } from "./usage-section"
import { BillingSection } from "./billing-section"
import { AgentConnectionsSection } from "./agent-connections-section"

export const SECTIONS = [
  { id: "account", label: "Account", icon: UserCircleIcon },
  { id: "privacy", label: "Privacy", icon: ShieldIcon },
  { id: "ai-usage", label: "AI & Usage", icon: RobotIcon },
  { id: "billing", label: "Billing", icon: CreditCardIcon },
  { id: "agents", label: "Agent connections", icon: RobotIcon },
] as const

export type SectionId = (typeof SECTIONS)[number]["id"]

export function SectionNav({
  activeSection,
  onSectionChange,
  onClose,
}: {
  activeSection: SectionId
  onSectionChange: (s: SectionId) => void
  onClose?: () => void
}) {
  return (
    <nav className="space-y-0.5">
      {SECTIONS.map(({ id, label, icon: Icon }) => (
        <button type="button"
          key={id}
          onClick={() => { onSectionChange(id); onClose?.() }}
          className={cn(
            "flex w-full items-center gap-2.5 px-3 py-2 rounded-xl transition-colors cursor-pointer text-left text-sm",
            activeSection === id
              ? "bg-neutral-200/60 dark:bg-neutral-800/70 text-foreground font-medium"
              : "text-muted-foreground hover:text-foreground hover:bg-neutral-200/50 dark:hover:bg-neutral-800/60"
          )}
        >
          <Icon className="size-4 shrink-0" />
          <span>{label}</span>
        </button>
      ))}
    </nav>
  )
}

export function SettingsSidebar({
  activeSection,
  onSectionChange,
}: {
  activeSection: SectionId
  onSectionChange: (section: SectionId) => void
}) {
  return (
    <div className="flex h-full flex-col">
      <div className="flex h-13 shrink-0 items-center px-3 mac:pl-[76px]">
        <Link
          to="/home"
          aria-label="Back to documents"
          className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-neutral-200/50 hover:text-foreground dark:hover:bg-neutral-800/60"
        >
          <ArrowLeftIcon className="size-4" />
          <span>Back</span>
        </Link>
      </div>

      <div className="mx-3 border-t border-border/40" />

      <div className="px-3 pt-4">
        <p className="px-1 pb-3 text-xs font-medium uppercase tracking-wider text-muted-foreground">Settings</p>
        <SectionNav activeSection={activeSection} onSectionChange={onSectionChange} />
      </div>
    </div>
  )
}

export function SectionContent({ activeSection }: { activeSection: SectionId }) {
  return (
    <div className="flex-1 overflow-y-auto px-6 py-6">
      <motion.div key={activeSection} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.15 }} className="max-w-xl mx-auto">
        {activeSection === "account" && <AccountSection />}
        {activeSection === "privacy" && <PrivacySection />}
        {activeSection === "ai-usage" && <AiUsageSection />}
        {activeSection === "billing" && <BillingSection />}
        {activeSection === "agents" && <AgentConnectionsSection />}
      </motion.div>
    </div>
  )
}

