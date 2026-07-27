import { createFileRoute, Link } from "@tanstack/react-router"
import { useState, useEffect, useCallback } from "react"
import { z } from "zod"
import { motion } from "motion/react"
import {
  SunIcon,
  MoonIcon,
  MonitorIcon,
  SignOutIcon,
  KeyIcon,
  SparkleIcon,
  TrashIcon,
  SpinnerGapIcon,
  ArrowLeftIcon,
  GearSixIcon,
  ShieldIcon,
  CreditCardIcon,
  ClockIcon,
  UserCircleIcon,
  RobotIcon,
  ListIcon,
  CheckIcon,
} from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Separator } from "@/components/ui/separator"
import { ColorPicker } from "@/components/ui/color-picker"
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectGroup,
  SelectItem,
} from "@/components/ui/select"
import { cn } from "@/lib/utils"
import { useBreakpoint } from "@/lib/use-media-query"
import { useAuth } from "@/lib/auth"
import { useTheme } from "@/lib/theme-provider"
import { usePrivacySettings } from "@/lib/use-privacy-settings"
import { useAnalyticsConsent } from "@/hooks/use-analytics-consent"
import { createCheckoutSession, createPortalSession } from "@/lib/payments"
import { loadDraft, saveDraft } from "@/lib/draft-storage"
import { ApiKeySettings } from "@/components/api-key-settings"
import { Analytics } from "@/lib/analytics"
import { toast } from "sonner"
import type { PdfOptions } from "@/lib/api"
import type { VariableDefinition } from "@/types/block"

const settingsSearchSchema = z.object({
  draft: z.string().optional(),
})

export const Route = createFileRoute("/settings")({
  validateSearch: settingsSearchSchema,
  component: SettingsPage,
})

const SECTIONS = [
  { id: "account", label: "Account", icon: UserCircleIcon },
  { id: "editor", label: "Editor", icon: GearSixIcon },
  { id: "privacy", label: "Privacy", icon: ShieldIcon },
  { id: "ai-usage", label: "AI & Usage", icon: RobotIcon },
  { id: "billing", label: "Billing", icon: CreditCardIcon },
  { id: "activity", label: "Activity", icon: ClockIcon },
] as const

type SectionId = (typeof SECTIONS)[number]["id"]

function Switch({
  id,
  checked,
  onChange,
}: {
  id?: string
  checked: boolean
  onChange: () => void
}) {
  return (
    <button
      id={id}
      role="switch"
      aria-checked={checked}
      onClick={onChange}
      className={cn(
        "relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors",
        checked ? "bg-foreground/80 dark:bg-foreground/70" : "bg-neutral-200 dark:bg-neutral-700"
      )}
    >
      <span
        className={cn(
          "pointer-events-none block size-4 rounded-full bg-background shadow-sm ring-0 transition-transform",
          checked ? "translate-x-4" : "translate-x-0"
        )}
      />
    </button>
  )
}

function CardGroup({ title, children }: { title?: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl bg-neutral-100/70 dark:bg-neutral-800/40 border border-border/30">
      {title && (
        <div className="px-4 pt-3 pb-1">
          <p className="text-xs font-medium text-muted-foreground/70 uppercase tracking-wider">{title}</p>
        </div>
      )}
      <div className="px-4 pt-1 pb-3 space-y-3">{children}</div>
    </div>
  )
}

function SettingRow({
  label,
  description,
  control,
  id,
}: {
  label: string
  description?: string
  control: React.ReactNode
  id?: string
}) {
  return (
    <div className="flex items-center justify-between gap-4">
      <div className="flex flex-col gap-0.5 min-w-0">
        <Label htmlFor={id} className="text-sm font-medium">
          {label}
        </Label>
        {description && (
          <span className="text-[11px] text-muted-foreground/70">{description}</span>
        )}
      </div>
      <div className="shrink-0">{control}</div>
    </div>
  )
}

function AccountSection() {
  const { user, signOut } = useAuth()
  const { theme, setTheme } = useTheme()
  const [showApiKeys, setShowApiKeys] = useState(false)
  const [showDelete, setShowDelete] = useState(false)
  const [deleteConfirm, setDeleteConfirm] = useState("")
  const [deleting, setDeleting] = useState(false)
  const [loading, setLoading] = useState<string | null>(null)

  if (!user) return null

  const isPremium = user.plan === "premium"

  const handleUpgrade = async (plan: "monthly" | "quarterly") => {
    setLoading(plan)
    try {
      const url = await createCheckoutSession(plan)
      window.location.href = url
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to start checkout")
      setLoading(null)
    }
  }

  const handlePortal = async () => {
    setLoading("portal")
    try {
      const url = await createPortalSession()
      window.location.href = url
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to open subscription management")
      setLoading(null)
    }
  }

  const handleDeleteAccount = async () => {
    setDeleting(true)
    try {
      const res = await fetch("/api/auth/delete-account", {
        method: "POST",
        credentials: "same-origin",
      })
      if (!res.ok) {
        const data = await res.json().catch(() => ({ error: "Unknown error" }))
        toast.error(data.error ?? "Failed to deactivate account")
        setDeleting(false)
        return
      }
      toast.success("Account deactivated. You can reactivate it by signing in again.")
      await signOut()
      window.location.reload()
    } catch {
      toast.error("Failed to deactivate account")
      setDeleting(false)
    }
  }

  return (
    <div className="space-y-4">
      <CardGroup>
        <div className="flex items-center gap-4 py-2">
          <Avatar size="lg" className="shrink-0">
            {user.avatar_url ? (
              <AvatarImage src={user.avatar_url} alt={user.name ?? user.email} />
            ) : (
              <AvatarFallback className="text-lg">{(user.name ?? user.email).charAt(0).toUpperCase()}</AvatarFallback>
            )}
          </Avatar>
          <div className="flex flex-col gap-0.5 min-w-0">
            <span className="font-semibold text-base truncate">{user.name ?? "User"}</span>
            <span className="text-sm text-muted-foreground truncate">{user.email}</span>
            <span className="text-xs">
              {isPremium ? (
                <span className="text-amber-500 font-medium">Premium</span>
              ) : (
                <span className="text-muted-foreground capitalize">Plan: {user.plan}</span>
              )}
            </span>
          </div>
        </div>
      </CardGroup>

      <CardGroup title="Preferences">
        <SettingRow
          label="Theme"
          control={
            <div className="flex gap-1 bg-muted dark:bg-neutral-800/60 p-0.5 rounded-full">
              {([
                { value: "light" as const, icon: SunIcon },
                { value: "dark" as const, icon: MoonIcon },
                { value: "system" as const, icon: MonitorIcon },
              ]).map(({ value, icon: Icon }) => (
                <button
                  key={value}
                  onClick={() => setTheme(value)}
                  className={cn(
                    "inline-flex size-7 items-center justify-center rounded-full transition-all",
                    theme === value
                      ? "bg-background text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                  title={value}
                >
                  <Icon className="size-4" />
                </button>
              ))}
            </div>
          }
        />
      </CardGroup>

      <CardGroup title="Account">
        <SettingRow
          label="API Keys"
          description="Configure OpenAI and Gemini API keys"
          control={
            <Button variant="outline" size="sm" className="text-xs gap-1.5" onClick={() => setShowApiKeys(true)}>
              <KeyIcon className="size-3.5" />
              Manage
            </Button>
          }
        />
        {isPremium ? (
          <SettingRow
            label="Subscription"
            description="Manage your Premium plan"
            control={
              <Button variant="outline" size="sm" className="text-xs gap-1.5" onClick={handlePortal} disabled={loading === "portal"}>
                {loading === "portal" ? (
                  <SpinnerGapIcon className="size-3.5 animate-spin" />
                ) : (
                  <SparkleIcon className="size-3.5" />
                )}
                Manage
              </Button>
            }
          />
        ) : (
          <SettingRow
            label="Upgrade"
            description="Start a 7-day free trial of Premium"
            control={
              <Button size="sm" className="text-xs gap-1.5" onClick={() => handleUpgrade("monthly")} disabled={loading !== null}>
                {loading === "monthly" ? (
                  <SpinnerGapIcon className="size-3.5 animate-spin" />
                ) : (
                  <SparkleIcon className="size-3.5" />
                )}
                Start trial
              </Button>
            }
          />
        )}
      </CardGroup>

      <CardGroup title="Session">
        <SettingRow
          label="Sign out"
          description="Sign out of your account"
          control={
            <Button
              variant="outline"
              size="sm"
              className="text-xs gap-1.5"
              onClick={async () => {
                await signOut()
                window.location.reload()
              }}
            >
              <SignOutIcon className="size-3.5" />
              Sign out
            </Button>
          }
        />
      </CardGroup>

      <CardGroup title="Danger Zone">
        <div className="flex items-center justify-between gap-4">
          <div className="flex flex-col gap-0.5 min-w-0">
            <Label className="text-sm font-medium text-destructive">Delete Account</Label>
            <span className="text-[11px] text-muted-foreground/70">
              Deactivate your account and all associated data
            </span>
          </div>
          <Button
            variant="destructive"
            size="sm"
            className="text-xs gap-1.5 shrink-0"
            onClick={() => {
              setShowDelete(true)
              setDeleteConfirm("")
            }}
          >
            <TrashIcon className="size-3.5" />
            Delete
          </Button>
        </div>
      </CardGroup>

      <ApiKeySettings open={showApiKeys} onOpenChange={setShowApiKeys} />

      {/* Delete confirmation dialog */}
      {showDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/20 backdrop-blur-sm">
          <div className="bg-background rounded-xl border shadow-lg max-w-md w-full mx-4 p-6 space-y-4">
            <div>
              <h3 className="font-semibold text-destructive text-lg">Delete Account</h3>
              <p className="text-sm text-muted-foreground mt-1">
                This will deactivate your account. Your drafts and data will be preserved.
                You can reactivate your account at any time by signing in again.
                {isPremium && " If you have an active subscription, please cancel it through the billing portal first."}
              </p>
            </div>
            <p className="text-sm text-muted-foreground">
              Type <span className="font-semibold text-foreground">DELETE</span> to confirm:
            </p>
            <Input
              value={deleteConfirm}
              onChange={(e) => setDeleteConfirm(e.target.value)}
              placeholder="DELETE"
              disabled={deleting}
              autoComplete="off"
            />
            <div className="flex gap-3 justify-end">
              <Button variant="outline" onClick={() => setShowDelete(false)} disabled={deleting}>
                Cancel
              </Button>
              <Button
                variant="destructive"
                onClick={handleDeleteAccount}
                disabled={deleteConfirm !== "DELETE" || deleting}
              >
                {deleting ? <SpinnerGapIcon className="size-4 animate-spin" /> : "Delete Account"}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function EditorSection({
  pdfOptions,
  setPdfOptions,
  variables,
  setVariables,
  hasDraftContext,
}: {
  pdfOptions: PdfOptions
  setPdfOptions: (updater: (prev: PdfOptions) => PdfOptions) => void
  variables: { key: string; value: string }[]
  setVariables: (v: { key: string; value: string }[]) => void
  hasDraftContext: boolean
}) {
  if (!hasDraftContext) {
    return (
      <div className="flex flex-col items-center justify-center py-20 text-center">
        <GearSixIcon className="size-12 text-muted-foreground/20 mb-4" />
        <p className="text-sm text-muted-foreground">Editor settings are document-specific</p>
        <p className="text-xs text-muted-foreground/50 mt-1">
          Open a document and access settings from the editor to configure layout, typography, and content options.
        </p>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <CardGroup title="Appearance">
        <SettingRow
          label="Typst Source Tab"
          control={
            <Switch
              checked={pdfOptions.showSourceTab}
              onChange={() => setPdfOptions((p) => ({ ...p, showSourceTab: !p.showSourceTab }))}
            />
          }
        />
        <SettingRow
          label="AI Agent Tab"
          control={
            <Switch
              checked={pdfOptions.showAgentTab}
              onChange={() => setPdfOptions((p) => ({ ...p, showAgentTab: !p.showAgentTab }))}
            />
          }
        />
        <SettingRow
          label="Syntax Highlighting"
          control={
            <Switch
              checked={pdfOptions.syntaxHighlighting}
              onChange={() => setPdfOptions((p) => ({ ...p, syntaxHighlighting: !p.syntaxHighlighting }))}
            />
          }
        />
        <SettingRow
          label="Code Line Numbers"
          control={
            <Switch
              checked={pdfOptions.lineNumbers}
              onChange={() => setPdfOptions((p) => ({ ...p, lineNumbers: !p.lineNumbers }))}
            />
          }
        />
        <Separator className="my-1" />
        <SettingRow
          label="Accent Color"
          control={
            <ColorPicker
              value={pdfOptions.accentColor || ""}
              onChange={(v) => {
                Analytics.pdfOptionChanged("accentColor", v || "none")
                setPdfOptions((p) => ({ ...p, accentColor: v }))
              }}
            />
          }
        />
      </CardGroup>

      <CardGroup title="Layout">
        <SettingRow
          label="Page Numbers"
          control={
            <Switch
              checked={pdfOptions.pageNumbers}
              onChange={() => setPdfOptions((p) => ({ ...p, pageNumbers: !p.pageNumbers }))}
            />
          }
        />
        <SettingRow
          label="Header"
          control={
            <Switch
              checked={pdfOptions.header}
              onChange={() => setPdfOptions((p) => ({ ...p, header: !p.header }))}
            />
          }
        />
        <SettingRow
          label="Footer"
          control={
            <Switch
              checked={pdfOptions.footer}
              onChange={() => setPdfOptions((p) => ({ ...p, footer: !p.footer }))}
            />
          }
        />
        <Separator className="my-1" />
        <SettingRow
          label="Page Margins"
          control={
            <Select
              value={pdfOptions.margin || "normal"}
              onValueChange={(v) => setPdfOptions((p) => ({ ...p, margin: v as any }))}
            >
              <SelectTrigger className="w-32 h-8 text-xs bg-muted dark:bg-neutral-800/50 border-none shadow-none">
                <SelectValue placeholder="Normal" />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectItem value="compact">Compact (1.5cm)</SelectItem>
                  <SelectItem value="normal">Normal (2.5cm)</SelectItem>
                  <SelectItem value="wide">Wide (3.5cm)</SelectItem>
                </SelectGroup>
              </SelectContent>
            </Select>
          }
        />
        <SettingRow
          label="Paper Size"
          control={
            <Select
              value={pdfOptions.paperSize || "a4"}
              onValueChange={(v) => setPdfOptions((p) => ({ ...p, paperSize: v as any }))}
            >
              <SelectTrigger className="w-32 h-8 text-xs bg-muted dark:bg-neutral-800/50 border-none shadow-none">
                <SelectValue placeholder="A4" />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectItem value="a4">A4</SelectItem>
                  <SelectItem value="us-letter">US Letter</SelectItem>
                  <SelectItem value="legal">Legal</SelectItem>
                  <SelectItem value="a3">A3</SelectItem>
                  <SelectItem value="a5">A5</SelectItem>
                  <SelectItem value="b5">B5</SelectItem>
                </SelectGroup>
              </SelectContent>
            </Select>
          }
        />
        <SettingRow
          label="Page Number Start"
          control={
            <Input
              type="number"
              min={1}
              value={pdfOptions.pageNumberStart}
              onChange={(e) => {
                const v = parseInt(e.target.value)
                setPdfOptions((p) => ({ ...p, pageNumberStart: isNaN(v) ? 1 : Math.max(1, Math.min(9999, v)) }))
              }}
              className="w-20 h-8 text-xs text-right bg-muted dark:bg-neutral-800/50 border-none shadow-none [&::-webkit-inner-spin-button]:appearance-none [appearance:textfield]"
            />
          }
        />
        <SettingRow
          label="Page Offset"
          control={
            <Input
              type="number"
              min={0}
              value={pdfOptions.pageNumberOffset}
              onChange={(e) => {
                const v = parseInt(e.target.value)
                setPdfOptions((p) => ({ ...p, pageNumberOffset: isNaN(v) ? 0 : Math.max(0, Math.min(9999, v)) }))
              }}
              className="w-20 h-8 text-xs text-right bg-muted dark:bg-neutral-800/50 border-none shadow-none [&::-webkit-inner-spin-button]:appearance-none [appearance:textfield]"
            />
          }
        />
        <Separator className="my-1" />
        <SettingRow
          label="PDF Bookmarks"
          control={
            <Switch
              checked={pdfOptions.pdfBookmarks !== false}
              onChange={() =>
                setPdfOptions((p) => ({
                  ...p,
                  pdfBookmarks: p.pdfBookmarks === false ? true : false,
                }))
              }
            />
          }
        />
      </CardGroup>

      <CardGroup title="Typography">
        <SettingRow
          label="Font Family"
          control={
            <Select
              value={pdfOptions.fontFamily || ""}
              onValueChange={(v) => setPdfOptions((p) => ({ ...p, fontFamily: v ?? "" }))}
            >
              <SelectTrigger className="w-36 h-8 text-xs bg-muted dark:bg-neutral-800/50 border-none shadow-none">
                <SelectValue placeholder="Default" />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectItem value="">Default (Latin Modern Roman)</SelectItem>
                  <SelectItem value="Latin Modern Sans">Latin Modern Sans</SelectItem>
                  <SelectItem value="Latin Modern Mono">Latin Modern Mono</SelectItem>
                  <SelectItem value="Times New Roman">Times New Roman</SelectItem>
                  <SelectItem value="Arial">Arial</SelectItem>
                  <SelectItem value="Helvetica">Helvetica</SelectItem>
                  <SelectItem value="Palatino">Palatino</SelectItem>
                  <SelectItem value="New Computer Modern">New Computer Modern</SelectItem>
                  <SelectItem value="DejaVu Serif">DejaVu Serif</SelectItem>
                  <SelectItem value="DejaVu Sans">DejaVu Sans</SelectItem>
                  <SelectItem value="DejaVu Sans Mono">DejaVu Sans Mono</SelectItem>
                  <SelectItem value="Noto Serif">Noto Serif</SelectItem>
                  <SelectItem value="Noto Sans">Noto Sans</SelectItem>
                  <SelectItem value="Source Serif 4">Source Serif 4</SelectItem>
                  <SelectItem value="Source Sans 3">Source Sans 3</SelectItem>
                  <SelectItem value="Georgia">Georgia</SelectItem>
                </SelectGroup>
              </SelectContent>
            </Select>
          }
        />
        <SettingRow
          label="Font Size"
          control={
            <div className="relative">
              <Input
                type="number"
                min={0}
                max={72}
                value={pdfOptions.fontSize || ""}
                onChange={(e) => {
                  const v = parseInt(e.target.value)
                  setPdfOptions((p) => ({ ...p, fontSize: isNaN(v) ? 0 : Math.max(0, Math.min(72, v)) }))
                }}
                placeholder="11"
                className="w-24 h-8 text-xs text-right pr-7 bg-muted dark:bg-neutral-800/50 border-none shadow-none [&::-webkit-inner-spin-button]:appearance-none [appearance:textfield]"
              />
              <span className="absolute right-2 top-1/2 -translate-y-1/2 text-xs text-muted-foreground pointer-events-none">pt</span>
            </div>
          }
        />
        <SettingRow
          label="Line Spacing"
          control={
            <div className="relative">
              <Input
                type="number"
                min={0}
                max={10}
                step={0.1}
                value={pdfOptions.lineSpacing || ""}
                onChange={(e) => {
                  const v = parseFloat(e.target.value)
                  setPdfOptions((p) => ({ ...p, lineSpacing: isNaN(v) ? 0 : Math.max(0, Math.min(10, Math.round(v * 10) / 10)) }))
                }}
                placeholder="0.65"
                className="w-24 h-8 text-xs text-right pr-7 bg-muted dark:bg-neutral-800/50 border-none shadow-none [&::-webkit-inner-spin-button]:appearance-none [appearance:textfield]"
              />
              <span className="absolute right-2 top-1/2 -translate-y-1/2 text-xs text-muted-foreground pointer-events-none">em</span>
            </div>
          }
        />
        <SettingRow
          label="Justify Text"
          control={
            <Switch
              checked={pdfOptions.justify || false}
              onChange={() => setPdfOptions((p) => ({ ...p, justify: !p.justify }))}
            />
          }
        />
        <Separator className="my-1" />
        <SettingRow
          label="Heading Numbering"
          control={
            <Select
              value={pdfOptions.headingNumbering || "1.1"}
              onValueChange={(v) => setPdfOptions((p) => ({ ...p, headingNumbering: v as any }))}
            >
              <SelectTrigger className="w-24 h-8 text-xs bg-muted dark:bg-neutral-800/50 border-none shadow-none">
                <SelectValue placeholder="1.1" />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectItem value="1">1, 2, 3</SelectItem>
                  <SelectItem value="1.1">1.1, 1.2</SelectItem>
                  <SelectItem value="1.1.1">1.1.1, 1.1.2</SelectItem>
                  <SelectItem value="I">I, II, III</SelectItem>
                  <SelectItem value="I.1">I.1, I.2</SelectItem>
                  <SelectItem value="a">a, b, c</SelectItem>
                  <SelectItem value="a.1">a.1, a.2</SelectItem>
                </SelectGroup>
              </SelectContent>
            </Select>
          }
        />
      </CardGroup>

      <CardGroup title="Labels">
        <SettingRow
          label="Figure Labels"
          control={
            <Switch
              checked={pdfOptions.figureLabels}
              onChange={() => setPdfOptions((p) => ({ ...p, figureLabels: !p.figureLabels }))}
            />
          }
        />
        {pdfOptions.figureLabels && (
          <SettingRow
            label="Figure Prefix"
            control={
              <Input
                value={pdfOptions.figureLabelPrefix}
                onChange={(e) => setPdfOptions((p) => ({ ...p, figureLabelPrefix: e.target.value }))}
                className="w-24 h-8 text-xs bg-muted dark:bg-neutral-800/50 border-none shadow-none"
              />
            }
          />
        )}
        <SettingRow
          label="Table Labels"
          control={
            <Switch
              checked={pdfOptions.tableLabels}
              onChange={() => setPdfOptions((p) => ({ ...p, tableLabels: !p.tableLabels }))}
            />
          }
        />
        {pdfOptions.tableLabels && (
          <SettingRow
            label="Table Prefix"
            control={
              <Input
                value={pdfOptions.tableLabelPrefix}
                onChange={(e) => setPdfOptions((p) => ({ ...p, tableLabelPrefix: e.target.value }))}
                className="w-24 h-8 text-xs bg-muted dark:bg-neutral-800/50 border-none shadow-none"
              />
            }
          />
        )}
        <SettingRow
          label="Math Labels"
          control={
            <Switch
              checked={pdfOptions.mathLabels}
              onChange={() => setPdfOptions((p) => ({ ...p, mathLabels: !p.mathLabels }))}
            />
          }
        />
        {pdfOptions.mathLabels && (
          <SettingRow
            label="Math Prefix"
            control={
              <Input
                value={pdfOptions.mathLabelPrefix}
                onChange={(e) => setPdfOptions((p) => ({ ...p, mathLabelPrefix: e.target.value }))}
                className="w-24 h-8 text-xs bg-muted dark:bg-neutral-800/50 border-none shadow-none"
              />
            }
          />
        )}
        <Separator className="my-1" />
        <SettingRow
          label="Figure Numbering"
          control={
            <Select
              value={pdfOptions.figureNumbering || "1.1"}
              onValueChange={(v) =>
                setPdfOptions((p) => ({
                  ...p,
                  figureNumbering: v as any,
                  figureLabels: p.figureLabels ?? true,
                }))
              }
            >
              <SelectTrigger className="w-24 h-8 text-xs bg-muted dark:bg-neutral-800/50 border-none shadow-none">
                <SelectValue placeholder="1.1" />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectItem value="1">1, 2, 3</SelectItem>
                  <SelectItem value="1.1">1.1, 1.2</SelectItem>
                  <SelectItem value="I">I, II, III</SelectItem>
                </SelectGroup>
              </SelectContent>
            </Select>
          }
        />
        <SettingRow
          label="Table Numbering"
          control={
            <Select
              value={pdfOptions.tableNumbering || "1.1"}
              onValueChange={(v) =>
                setPdfOptions((p) => ({
                  ...p,
                  tableNumbering: v as any,
                  tableLabels: p.tableLabels ?? true,
                }))
              }
            >
              <SelectTrigger className="w-24 h-8 text-xs bg-muted dark:bg-neutral-800/50 border-none shadow-none">
                <SelectValue placeholder="1.1" />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectItem value="1">1, 2, 3</SelectItem>
                  <SelectItem value="1.1">1.1, 1.2</SelectItem>
                  <SelectItem value="I">I, II, III</SelectItem>
                </SelectGroup>
              </SelectContent>
            </Select>
          }
        />
        <SettingRow
          label="Math Numbering"
          control={
            <Select
              value={pdfOptions.mathNumbering || "1.1"}
              onValueChange={(v) =>
                setPdfOptions((p) => ({
                  ...p,
                  mathNumbering: v as any,
                  mathLabels: p.mathLabels ?? true,
                }))
              }
            >
              <SelectTrigger className="w-24 h-8 text-xs bg-muted dark:bg-neutral-800/50 border-none shadow-none">
                <SelectValue placeholder="1.1" />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectItem value="1">1, 2, 3</SelectItem>
                  <SelectItem value="1.1">1.1, 1.2</SelectItem>
                  <SelectItem value="I">I, II, III</SelectItem>
                </SelectGroup>
              </SelectContent>
            </Select>
          }
        />
      </CardGroup>

      <CardGroup title="Metadata">
        <SettingRow
          label="PDF Title"
          control={
            <Input
              value={pdfOptions.pdfTitle || ""}
              onChange={(e) => setPdfOptions((p) => ({ ...p, pdfTitle: e.target.value }))}
              placeholder="Use document title"
              className="w-36 h-8 text-xs bg-muted dark:bg-neutral-800/50 border-none shadow-none"
            />
          }
        />
        <SettingRow
          label="PDF Author"
          control={
            <Input
              value={pdfOptions.pdfAuthor || ""}
              onChange={(e) => setPdfOptions((p) => ({ ...p, pdfAuthor: e.target.value }))}
              placeholder="Optional"
              className="w-36 h-8 text-xs bg-muted dark:bg-neutral-800/50 border-none shadow-none"
            />
          }
        />
        <SettingRow
          label="PDF Keywords"
          control={
            <Input
              value={pdfOptions.pdfKeywords || ""}
              onChange={(e) => setPdfOptions((p) => ({ ...p, pdfKeywords: e.target.value }))}
              placeholder="keyword1, keyword2"
              className="w-36 h-8 text-xs bg-muted dark:bg-neutral-800/50 border-none shadow-none"
            />
          }
        />
      </CardGroup>

      <CardGroup title="Variables">
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] text-muted-foreground/70 font-medium">Custom</span>
            <button
              onClick={() => setVariables([...variables, { key: "", value: "" }])}
              className="text-[11px] text-primary hover:underline"
            >
              + Add
            </button>
          </div>
          {variables.length === 0 ? (
            <span className="text-[11px] text-muted-foreground/40 italic">No custom variables defined</span>
          ) : (
            variables.map((v, i) => (
              <div key={i} className="flex items-center gap-1">
                <Input
                  value={v.key}
                  onChange={(e) => {
                    const next = [...variables]
                    next[i] = { ...next[i], key: e.target.value }
                    setVariables(next)
                  }}
                  placeholder="name"
                  className="h-6 w-20 text-[11px] bg-muted dark:bg-neutral-800/50 border-none shadow-none"
                />
                <span className="text-muted-foreground/30">=</span>
                <Input
                  value={v.value}
                  onChange={(e) => {
                    const next = [...variables]
                    next[i] = { ...next[i], value: e.target.value }
                    setVariables(next)
                  }}
                  placeholder="value"
                  className="h-6 flex-1 text-[11px] bg-muted dark:bg-neutral-800/50 border-none shadow-none"
                />
                <button
                  onClick={() => setVariables(variables.filter((_, j) => j !== i))}
                  className="text-[11px] text-destructive/60 hover:text-destructive shrink-0"
                >
                  {"\u2715"}
                </button>
              </div>
            ))
          )}
        </div>
      </CardGroup>
    </div>
  )
}

function PrivacySection() {
  const { draftSync, setDraftSync } = usePrivacySettings()
  const { analyticsOptedOut, setAnalyticsOptOut } = useAnalyticsConsent()

  return (
    <div className="space-y-4">
      <CardGroup title="Data & Sync">
        <SettingRow
          id="s-page-cloud-sync"
          label="Cloud Sync"
          description="Back up drafts to the cloud"
          control={
            <Switch checked={draftSync} onChange={() => setDraftSync(!draftSync)} />
          }
        />
        <SettingRow
          id="s-page-analytics"
          label="Share anonymous usage data"
          description="Help us improve Underleaf with usage analytics"
          control={
            <Switch
              checked={!analyticsOptedOut}
              onChange={() => setAnalyticsOptOut(!analyticsOptedOut)}
            />
          }
        />
      </CardGroup>
      <div className="text-xs text-muted-foreground/60 px-1">
        <Link to="/privacy" className="text-primary hover:underline">
          Read our privacy policy
        </Link>{" "}
        for details on how your data is handled.
      </div>
    </div>
  )
}

function AiUsageSection() {
  return (
    <div className="space-y-4">
      <CardGroup title="AI Usage">
        <div className="flex flex-col items-center justify-center py-8 text-center">
          <RobotIcon className="size-10 text-muted-foreground/20 mb-3" />
          <p className="text-sm text-muted-foreground">AI usage tracking coming soon</p>
          <p className="text-xs text-muted-foreground/50 mt-1">
            Your AI agent usage and limits will appear here once the feature is available.
          </p>
        </div>
      </CardGroup>
    </div>
  )
}

function BillingSection() {
  const { user } = useAuth()
  const [loading, setLoading] = useState<string | null>(null)

  if (!user) return null

  const isPremium = user.plan === "premium"

  const handleUpgrade = async (plan: "monthly" | "quarterly") => {
    setLoading(plan)
    try {
      const url = await createCheckoutSession(plan)
      window.location.href = url
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to start checkout")
      setLoading(null)
    }
  }

  const handlePortal = async () => {
    setLoading("portal")
    try {
      const url = await createPortalSession()
      window.location.href = url
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to open subscription management")
      setLoading(null)
    }
  }

  return (
    <div className="space-y-4">
      <CardGroup title="Current Plan">
        <div className="py-2">
          <div className="flex items-center justify-between">
            <div>
              <p className="font-semibold text-base capitalize">{user.plan}</p>
              <p className="text-sm text-muted-foreground">
                {isPremium
                  ? "You have access to all Premium features"
                  : "You are on the free plan"}
              </p>
            </div>
            {isPremium ? (
              <span className="px-2.5 py-0.5 rounded-full text-xs font-medium bg-amber-100 dark:bg-amber-900/30 text-amber-600 dark:text-amber-400">
                Active
              </span>
            ) : (
              <span className="px-2.5 py-0.5 rounded-full text-xs font-medium bg-muted text-muted-foreground">
                Free
              </span>
            )}
          </div>
        </div>
      </CardGroup>

      {isPremium ? (
        <CardGroup title="Subscription">
          <SettingRow
            label="Manage Subscription"
            description="View or change your plan, billing details, and payment history"
            control={
              <Button
                variant="outline"
                size="sm"
                className="text-xs gap-1.5"
                onClick={handlePortal}
                disabled={loading === "portal"}
              >
                {loading === "portal" ? (
                  <SpinnerGapIcon className="size-3.5 animate-spin" />
                ) : (
                  <SparkleIcon className="size-3.5" />
                )}
                Open portal
              </Button>
            }
          />
        </CardGroup>
      ) : (
        <CardGroup title="Upgrade">
          <div className="space-y-3 py-1">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="rounded-lg border border-border/40 p-3 space-y-2">
                <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">Free</p>
                <p className="text-2xl font-semibold">
                  $0
                  <span className="text-xs font-normal text-muted-foreground">/mo</span>
                </p>
                <ul className="text-xs text-muted-foreground space-y-1">
                  <li className="flex items-center gap-1.5">
                    <CheckIcon className="size-3 text-green-500" weight="bold" />
                    Core PDF editor
                  </li>
                  <li className="flex items-center gap-1.5">
                    <CheckIcon className="size-3 text-green-500" weight="bold" />
                    Local drafts
                  </li>
                  <li className="flex items-center gap-1.5">
                    <CheckIcon className="size-3 text-green-500" weight="bold" />
                    Basic templates
                  </li>
                </ul>
                <div className="pt-1">
                  <Button variant="outline" size="sm" className="w-full text-xs" disabled>
                    Current plan
                  </Button>
                </div>
              </div>
              <div className="rounded-lg border border-amber-200 dark:border-amber-800/40 bg-amber-50/50 dark:bg-amber-900/10 p-3 space-y-2">
                <p className="text-xs font-medium text-amber-600 dark:text-amber-400 uppercase tracking-wider">Premium</p>
                <p className="text-2xl font-semibold">
                  ₹99
                  <span className="text-xs font-normal text-muted-foreground">/mo</span>
                </p>
                <ul className="text-xs text-muted-foreground space-y-1">
                  <li className="flex items-center gap-1.5">
                    <CheckIcon className="size-3 text-green-500" weight="bold" />
                    Everything in Free
                  </li>
                  <li className="flex items-center gap-1.5">
                    <CheckIcon className="size-3 text-green-500" weight="bold" />
                    AI Agent access
                  </li>
                  <li className="flex items-center gap-1.5">
                    <CheckIcon className="size-3 text-green-500" weight="bold" />
                    Cloud sync
                  </li>
                  <li className="flex items-center gap-1.5">
                    <CheckIcon className="size-3 text-green-500" weight="bold" />
                    DOCX export
                  </li>
                </ul>
                <div className="pt-1">
                  <Button
                    size="sm"
                    className="w-full text-xs gap-1.5"
                    onClick={() => handleUpgrade("monthly")}
                    disabled={loading !== null}
                  >
                    {loading === "monthly" ? (
                      <SpinnerGapIcon className="size-3.5 animate-spin" />
                    ) : (
                      <SparkleIcon className="size-3.5" />
                    )}
                    Start 7-day free trial
                  </Button>
                </div>
              </div>
            </div>
            <p className="text-xs text-center text-muted-foreground/60">
              <span
                className="underline underline-offset-2 cursor-pointer hover:text-foreground transition-colors"
                onClick={() => toast("Ultra is coming soon with 10x higher AI limits, white-label PDFs, and more.")}
              >
                Ultra tier
              </span>{" "}
              coming soon with 10x higher AI limits.
            </p>
          </div>
        </CardGroup>
      )}

      <CardGroup title="Payment Method">
        <div className="flex flex-col items-center justify-center py-6 text-center">
          <CreditCardIcon className="size-8 text-muted-foreground/20 mb-2" />
          <p className="text-sm text-muted-foreground">No payment method on file</p>
          <p className="text-xs text-muted-foreground/50 mt-0.5">
            {isPremium
              ? "Your subscription is managed through Dodo Payments"
              : "Payment information will appear after upgrading"}
          </p>
        </div>
      </CardGroup>
    </div>
  )
}

function ActivitySection() {
  return (
    <div className="space-y-4">
      <CardGroup title="Recent Activity">
        <div className="flex flex-col items-center justify-center py-10 text-center">
          <ClockIcon className="size-10 text-muted-foreground/20 mb-3" />
          <p className="text-sm text-muted-foreground">Activity log coming soon</p>
          <p className="text-xs text-muted-foreground/50 mt-1">
            Your recent document edits, exports, and other actions will appear here.
          </p>
        </div>
      </CardGroup>
    </div>
  )
}

function SectionNav({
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
        <button
          key={id}
          onClick={() => {
            onSectionChange(id)
            onClose?.()
          }}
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

function SectionContent({ activeSection, pdfOptions, setPdfOptions, variables, setVariables, hasDraftContext: showEditor }: {
  activeSection: SectionId
  pdfOptions: PdfOptions
  setPdfOptions: (updater: (prev: PdfOptions) => PdfOptions) => void
  variables: { key: string; value: string }[]
  setVariables: (v: { key: string; value: string }[]) => void
  hasDraftContext: boolean
}) {
  return (
    <div className="flex-1 overflow-y-auto px-6 py-6">
      <motion.div
        key={activeSection}
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.15 }}
      >
        {activeSection === "account" && <AccountSection />}
        {activeSection === "editor" && (
          <EditorSection
            pdfOptions={pdfOptions}
            setPdfOptions={setPdfOptions}
            variables={variables}
            setVariables={setVariables}
            hasDraftContext={showEditor}
          />
        )}
        {activeSection === "privacy" && <PrivacySection />}
        {activeSection === "ai-usage" && <AiUsageSection />}
        {activeSection === "billing" && <BillingSection />}
        {activeSection === "activity" && <ActivitySection />}
      </motion.div>
    </div>
  )
}

async function updateDraftPdfOptions(
  draftId: string,
  pdfOptions: PdfOptions,
  variables?: VariableDefinition[]
): Promise<void> {
  try {
    const draft = await loadDraft(draftId)
    if (!draft) return
    await saveDraft(
      draftId,
      draft.title,
      pdfOptions,
      draft.blocks,
      draft.selectedId,
      draft.template,
      draft.agentSessionId,
      undefined,
      variables ?? draft.variables,
    )
  } catch {
    // silent
  }
}

function SettingsPage() {
  const { draft: draftId } = Route.useSearch()
  const isMobile = useBreakpoint("mobile")
  const [activeSection, setActiveSection] = useState<SectionId>("account")
  const [settingsNavOpen, setSettingsNavOpen] = useState(false)
  const [mobileSection, setMobileSection] = useState<SectionId | null>(null)

  const [draftPdfOptions, setDraftPdfOptions] = useState<PdfOptions | null>(null)
  const [draftVariables, setDraftVariables] = useState<{ key: string; value: string }[]>([])
  const [draftTitle, setDraftTitle] = useState("")

  useEffect(() => {
    if (!draftId) {
      setDraftPdfOptions(null)
      setDraftVariables([])
      return
    }
    loadDraft(draftId).then((draft) => {
      if (draft) {
        setDraftPdfOptions(draft.pdfOptions)
        setDraftVariables(draft.variables ?? [])
        setDraftTitle(draft.title)
      }
    }).catch(() => {})
  }, [draftId])

  const handlePdfOptionsChange = useCallback(
    (updater: (prev: PdfOptions) => PdfOptions) => {
      setDraftPdfOptions((prev) => {
        if (!prev) return prev
        const next = updater(prev)
        if (draftId) {
          updateDraftPdfOptions(draftId, next, draftVariables)
        }
        return next
      })
    },
    [draftId, draftVariables]
  )

  const handleVariablesChange = useCallback(
    (vars: { key: string; value: string }[]) => {
      setDraftVariables(vars)
      if (draftId && draftPdfOptions) {
        updateDraftPdfOptions(draftId, draftPdfOptions, vars)
      }
    },
    [draftId, draftPdfOptions]
  )

  const defaultPdfOptions: PdfOptions = {
    pageNumbers: true,
    pageNumberStart: 1,
    pageNumberOffset: 0,
    header: false,
    footer: true,
    syntaxHighlighting: true,
    lineNumbers: true,
    figureLabels: true,
    figureLabelPrefix: "Figure",
    tableLabels: true,
    tableLabelPrefix: "Table",
    mathLabels: true,
    mathLabelPrefix: "Equation",
    enforceMandatory: false,
    showSourceTab: false,
    showAgentTab: true,
    pinchToResize: false,
    accentColor: "",
    margin: "normal",
    paperSize: "a4",
    fontFamily: "",
    fontSize: 0,
    lineSpacing: 0,
    justify: false,
    headingNumbering: "1.1",
    figureNumbering: "1.1",
    tableNumbering: "1.1",
    mathNumbering: "1.1",
    pdfBookmarks: true,
    pdfTitle: "",
    pdfAuthor: "",
    pdfKeywords: "",
    imageCompression: { enabled: false, level: 70 },
  }

  const resolvedPdfOptions = draftPdfOptions ?? defaultPdfOptions
  const resolvedVariables = draftVariables

  const backPath = draftId ? `/new?draft=${draftId}` : "/home"

  if (isMobile && mobileSection) {
    return (
      <div className="flex flex-col h-dvh bg-muted dark:bg-card">
        <header className="flex items-center gap-2 px-4 h-11 border-b border-border/30 shrink-0 bg-background dark:bg-card">
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={() => setMobileSection(null)}
            aria-label="Back"
          >
            <ArrowLeftIcon className="size-4" />
          </Button>
          <h1 className="font-medium text-sm">
            {SECTIONS.find((s) => s.id === mobileSection)?.label}
          </h1>
        </header>
        <div className="flex-1 min-h-0 bg-background">
          <SectionContent
            activeSection={mobileSection}
            pdfOptions={resolvedPdfOptions}
            setPdfOptions={handlePdfOptionsChange}
            variables={resolvedVariables}
            setVariables={handleVariablesChange}
            hasDraftContext={!!draftId}
          />
        </div>
      </div>
    )
  }

  return (
    <div className="flex flex-col h-dvh bg-muted dark:bg-card">
      <header className="flex items-center justify-between px-4 h-12 border-b border-border/30 shrink-0 bg-background dark:bg-card">
        <div className="flex items-center gap-3">
          <Link to={backPath} className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors">
            <ArrowLeftIcon className="size-4" />
            <img src="/underleaf-icon.png" alt="Underleaf" className="h-5 hidden sm:block" />
          </Link>
          <span className="text-sm text-muted-foreground/50 hidden sm:inline">/</span>
          <h1 className="text-sm font-medium">Settings</h1>
          {draftId && draftTitle && (
            <>
              <span className="text-sm text-muted-foreground/50">/</span>
              <span className="text-sm text-muted-foreground truncate max-w-32">{draftTitle}</span>
            </>
          )}
        </div>
        <div className="flex items-center gap-2">
          {isMobile && (
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={() => setSettingsNavOpen(!settingsNavOpen)}
              aria-label="Toggle settings navigation"
            >
              <ListIcon className="size-4" />
            </Button>
          )}
        </div>
      </header>
      <div className="flex-1 flex min-h-0">
        <aside className={cn(
          "shrink-0 border-r border-border/30 bg-muted/30 dark:bg-neutral-900/20",
          isMobile
            ? settingsNavOpen ? "w-56" : "hidden"
            : "w-56"
        )}>
          <div className="p-4 pt-5">
            <SectionNav
              activeSection={activeSection}
              onSectionChange={(s) => {
                if (isMobile) {
                  setMobileSection(s)
                  setSettingsNavOpen(false)
                } else {
                  setActiveSection(s)
                }
              }}
            />
          </div>
        </aside>
        <main className="flex-1 min-w-0 bg-background">
          <SectionContent
            activeSection={activeSection}
            pdfOptions={resolvedPdfOptions}
            setPdfOptions={handlePdfOptionsChange}
            variables={resolvedVariables}
            setVariables={handleVariablesChange}
            hasDraftContext={!!draftId}
          />
        </main>
      </div>
    </div>
  )
}
