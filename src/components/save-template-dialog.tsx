import { useState } from "react"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogClose } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Label } from "@/components/ui/label"
import { Checkbox } from "@/components/ui/checkbox"
import { toast } from "sonner"
import { saveCustomTemplate } from "@/lib/template-storage"
import { publishMarketplaceTemplate } from "@/lib/marketplace"
import { Analytics } from "@/lib/analytics"
import type { Block, StyleDefaults } from "@/types/block"
import type { PdfOptions } from "@/lib/api"
import type { InitialBlock } from "@/types/template"
import { BookIcon, CheckIcon, SpinnerGapIcon, GlobeIcon, LockKeyIcon } from "@phosphor-icons/react"
import { useDraftStore } from "@/lib/draft-store"

interface SaveTemplateDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  showMarketplaceOption?: boolean
  isPremium?: boolean
  onUpgrade?: () => void
}

export function extractStyleDefaults(blocks: Block[]): StyleDefaults {
  const result: StyleDefaults = {}
  const variantCounts: Record<string, Record<string, number>> = {}

  for (const block of blocks) {
    const data = block.data as Record<string, unknown>
    const variant = data.variant as string | undefined
    if (!variant) continue
    if (!variantCounts[block.type]) variantCounts[block.type] = {}
    variantCounts[block.type][variant] = (variantCounts[block.type][variant] || 0) + 1
  }

  for (const [type, counts] of Object.entries(variantCounts)) {
    const sorted = Object.entries(counts).sort((a, b) => b[1] - a[1])
    if (sorted.length > 0) {
      ;(result as any)[type] = sorted[0][0]
    }
  }

  return result
}

export function blocksToInitialBlocks(blocks: Block[]): InitialBlock[] {
  return blocks.map(b => {
    const data = b.data as Record<string, unknown>
    const overrides: Record<string, unknown> = {}

    for (const [key, value] of Object.entries(data)) {
      if (key === "file" || key === "preview") continue
      if (key === "_imageId" || key === "_ext") continue
      if (value === "" || value === null || value === undefined) continue
      if (Array.isArray(value) && value.length === 0) continue
      if (typeof value === "object" && value !== null && !Array.isArray(value)) {
        const hasContent = Object.values(value as Record<string, unknown>).some(v => v !== "" && v !== null && v !== undefined)
        if (!hasContent) continue
      }
      overrides[key] = value
    }

    const initial: InitialBlock = { type: b.type }
    if (b.name) initial.name = b.name
    if (Object.keys(overrides).length > 0) initial.overrides = overrides
    return initial
  })
}

export function SaveTemplateDialog({ open, onOpenChange, showMarketplaceOption, isPremium, onUpgrade }: SaveTemplateDialogProps) {
  const blocks = useDraftStore((s) => s.blocks)
  const pdfOptions = useDraftStore((s) => s.pdfOptions)
  const title = useDraftStore((s) => s.title)
  const [name, setName] = useState(title === "Untitled Document" ? "" : title)
  const [description, setDescription] = useState("")
  const [publishToMarketplace, setPublishToMarketplace] = useState(false)
  const [saving, setSaving] = useState(false)

  const enabledBlocks = blocks.filter(b => !b.disabled)

  const blockCounts = enabledBlocks.reduce((acc, b) => {
    acc[b.type] = (acc[b.type] || 0) + 1
    return acc
  }, {} as Record<string, number>)

  const handleSave = async () => {
    if (!name.trim()) return

    if (publishToMarketplace && !isPremium) {
      if (onUpgrade) {
        onUpgrade()
        return
      }
      toast.error("Publishing to marketplace requires a Premium plan")
      return
    }

    setSaving(true)
    try {
      const id = publishToMarketplace ? `market-${crypto.randomUUID().slice(0, 8)}` : `custom-${crypto.randomUUID().slice(0, 8)}`
      const initialBlocks = blocksToInitialBlocks(enabledBlocks)
      const styleDefaults = extractStyleDefaults(enabledBlocks)
      const pdfDefaults: Record<string, unknown> = {}

      const pdfOptionKeys: (keyof PdfOptions)[] = [
        "margin", "paperSize", "pageNumbers", "pageNumberStart", "pageNumberOffset",
        "header", "footer", "syntaxHighlighting", "lineNumbers", "figureLabels", "figureLabelPrefix",
        "tableLabels", "tableLabelPrefix",
        "mathLabels", "mathLabelPrefix", "accentColor",
      ]
      for (const key of pdfOptionKeys) {
        const val = pdfOptions[key]
        if (val !== undefined && val !== "") {
          pdfDefaults[key] = val
        }
      }

      const templateDef = {
        id,
        name: name.trim(),
        description: description.trim(),
        category: "custom" as const,
        initialBlocks,
        pdfDefaults: Object.keys(pdfDefaults).length > 0 ? pdfDefaults : undefined,
        styleDefaults: Object.keys(styleDefaults).length > 0 ? styleDefaults : undefined,
      }

      if (publishToMarketplace && isPremium) {
        await publishMarketplaceTemplate(templateDef)
        Analytics.templateSaved(name.trim())
        toast.success(`Template "${name.trim()}" published to marketplace`)
      } else {
        await saveCustomTemplate(templateDef)
        Analytics.templateSaved(name.trim())
        toast.success(`Template "${name.trim()}" saved`)
      }

      onOpenChange(false)
      setName("")
      setDescription("")
      setPublishToMarketplace(false)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save template")
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!saving) onOpenChange(next) }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <BookIcon className="size-4" />
            Save as Template
          </DialogTitle>
          <DialogDescription>
            Save the current document as a reusable template.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-2">
            <Label>Template name</Label>
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="My Template"
              autoFocus
            />
          </div>

          <div className="space-y-2">
            <Label>Description</Label>
            <Textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="What is this template for?"
              rows={2}
            />
          </div>

          <div className="rounded-lg border border-border/50 p-3 space-y-2">
            <div className="text-xs font-medium text-muted-foreground">
              Will save {enabledBlocks.length} block{enabledBlocks.length !== 1 ? "s" : ""}
            </div>
            <div className="flex flex-wrap gap-1">
              {Object.entries(blockCounts).map(([type, count]) => (
                <span key={type} className="inline-flex items-center gap-1 text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-muted text-muted-foreground">
                  {type}
                  {count > 1 && <span className="text-muted-foreground/60">×{count}</span>}
                </span>
              ))}
            </div>
          </div>

          {showMarketplaceOption && (
            <label className="flex items-start gap-2.5 cursor-pointer group">
              <Checkbox
                checked={publishToMarketplace}
                onCheckedChange={(checked) => setPublishToMarketplace(checked === true)}
                className="mt-0.5"
              />
              <div className="space-y-0.5">
                <div className="flex items-center gap-1.5 text-sm font-medium">
                  {isPremium ? (
                    <GlobeIcon className="size-3.5 text-muted-foreground" />
                  ) : (
                    <LockKeyIcon className="size-3.5 text-muted-foreground" />
                  )}
                  Publish to marketplace
                  {!isPremium && (
                    <span className="text-[10px] font-normal text-muted-foreground/60 px-1.5 py-0.5 rounded-full bg-muted">
                      Premium
                    </span>
                  )}
                </div>
                <p className="text-xs text-muted-foreground/60 leading-relaxed">
                  {isPremium
                    ? "Share this template with the Underleaf community."
                    : "Upgrade to Premium to publish templates to the marketplace."}
                </p>
              </div>
            </label>
          )}
        </div>

        <div className="flex justify-end gap-2">
          <DialogClose render={<Button variant="outline" size="sm" disabled={saving}>Cancel</Button>} />
          <Button variant="default" size="sm" onClick={handleSave} disabled={!name.trim() || saving}>
            {saving ? <SpinnerGapIcon className="size-3.5 animate-spin" /> : <CheckIcon className="size-3.5" />}
            Save Template
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
