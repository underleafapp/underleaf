import { useState } from "react"
import { motion } from "motion/react"
import { ArrowLeftIcon, SunIcon, MoonIcon, MonitorIcon } from "@phosphor-icons/react"
import { useBreakpoint } from "@/lib/use-media-query"
import { Analytics } from "@/lib/analytics"


import { Button } from "@/components/ui/button"
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog"
import {
  Tabs,
  TabsList,
  TabsTrigger,
  TabsContent,
} from "@/components/ui/tabs"
import { Label } from "@/components/ui/label"
import { Input } from "@/components/ui/input"
import { ColorPicker } from "@/components/ui/color-picker"
import { Separator } from "@/components/ui/separator"
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectGroup,
  SelectItem,
} from "@/components/ui/select"
import { cn } from "@/lib/utils"
import { useDraftStore } from "@/lib/draft-store"
import { useEditorUIStore } from "@/lib/editor-ui-store"
import type { PdfOptions } from "@/lib/api"
import type { Block } from "@/types/block"

interface SettingsDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  theme: string
  setTheme: (theme: "light" | "dark" | "system") => void
}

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
    <button type="button"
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

function AppearanceTab({
  theme,
  setTheme,
  pdfOptions,
  setPdfOptions,
}: {
  theme: string
  setTheme: (t: "light" | "dark" | "system") => void
  pdfOptions: PdfOptions
  setPdfOptions: (v: PdfOptions | ((prev: PdfOptions) => PdfOptions)) => void
}) {
  const showBlockIconColors = useEditorUIStore((s) => s.showBlockIconColors)
  const setShowBlockIconColors = useEditorUIStore((s) => s.setShowBlockIconColors)
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <Label>Theme</Label>
        <div className="flex gap-1 bg-muted dark:bg-neutral-800/60 p-0.5 rounded-full">
          {([
            { value: "light", icon: SunIcon },
            { value: "dark", icon: MoonIcon },
            { value: "system", icon: MonitorIcon },
          ] as const).map(({ value, icon: Icon }) => (
            <button type="button"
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
      </div>
      <div className="flex items-center justify-between">
        <Label htmlFor="s-dialog-show-source">Typst Source Tab</Label>
        <Switch
          id="s-dialog-show-source"
          checked={pdfOptions.showSourceTab}
          onChange={() => {
            Analytics.sourceViewToggled(!pdfOptions.showSourceTab)
            setPdfOptions((p) => ({ ...p, showSourceTab: !p.showSourceTab }))
          }}
        />
      </div>
      <div className="flex items-center justify-between">
        <Label htmlFor="s-dialog-show-agent">AI Agent Tab</Label>
        <Switch
          id="s-dialog-show-agent"
          checked={pdfOptions.showAgentTab}
          onChange={() => setPdfOptions((p) => ({ ...p, showAgentTab: !p.showAgentTab }))}
        />
      </div>
      <div className="flex items-center justify-between">
        <Label htmlFor="s-dialog-syntax-hl">Syntax Highlighting</Label>
        <Switch
          id="s-dialog-syntax-hl"
          checked={pdfOptions.syntaxHighlighting}
          onChange={() => setPdfOptions((p) => ({ ...p, syntaxHighlighting: !p.syntaxHighlighting }))}
        />
      </div>
      <div className="flex items-center justify-between">
        <Label htmlFor="s-dialog-line-numbers">Code Line Numbers</Label>
        <Switch
          id="s-dialog-line-numbers"
          checked={pdfOptions.lineNumbers}
          onChange={() => setPdfOptions((p) => ({ ...p, lineNumbers: !p.lineNumbers }))}
        />
      </div>
      <div className="flex items-center justify-between">
        <Label htmlFor="s-dialog-block-colors">Block Icon Colors</Label>
        <Switch
          id="s-dialog-block-colors"
          checked={showBlockIconColors}
          onChange={() => setShowBlockIconColors(!showBlockIconColors)}
        />
      </div>
      <Separator />
      <div className="flex items-center justify-between">
        <Label>Accent Color</Label>
        <ColorPicker
          value={pdfOptions.accentColor || ""}
          onChange={(v) => {
            Analytics.pdfOptionChanged("accentColor", v || "none")
            setPdfOptions((p) => ({ ...p, accentColor: v }))
          }}
        />
      </div>
    </div>
  )
}

function LayoutTab({
  pdfOptions,
  setPdfOptions,
}: {
  pdfOptions: PdfOptions
  setPdfOptions: (v: PdfOptions | ((prev: PdfOptions) => PdfOptions)) => void
}) {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <Label htmlFor="s-dialog-page-numbers">Page Numbers</Label>
        <Switch
          id="s-dialog-page-numbers"
          checked={pdfOptions.pageNumbers}
          onChange={() => setPdfOptions((p) => ({ ...p, pageNumbers: !p.pageNumbers }))}
        />
      </div>
      <div className="flex items-center justify-between">
        <Label htmlFor="s-dialog-header">Header</Label>
        <Switch
          id="s-dialog-header"
          checked={pdfOptions.header}
          onChange={() => setPdfOptions((p) => ({ ...p, header: !p.header }))}
        />
      </div>
      <div className="flex items-center justify-between">
        <Label htmlFor="s-dialog-footer">Footer</Label>
        <Switch
          id="s-dialog-footer"
          checked={pdfOptions.footer}
          onChange={() => setPdfOptions((p) => ({ ...p, footer: !p.footer }))}
        />
      </div>
      <Separator />
      <div className="flex items-center justify-between">
        <Label htmlFor="s-dialog-page-margin">Page Margins</Label>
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
      </div>
      <div className="flex items-center justify-between">
        <Label htmlFor="s-dialog-paper-size">Paper Size</Label>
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
      </div>
      <div className="flex items-center justify-between">
        <Label htmlFor="s-dialog-page-start">Start Page</Label>
        <Input
          id="s-dialog-page-start"
          type="number"
          min={1}
          value={pdfOptions.pageNumberStart}
          onChange={(e) => {
            const v = parseInt(e.target.value)
            setPdfOptions((p) => ({ ...p, pageNumberStart: isNaN(v) ? 1 : Math.max(1, Math.min(9999, v)) }))
          }}
          className="w-20 h-8 text-xs text-right bg-muted dark:bg-neutral-800/50 border-none shadow-none [&::-webkit-inner-spin-button]:appearance-none [appearance:textfield]"
        />
      </div>
      <div className="flex items-center justify-between">
        <Label htmlFor="s-dialog-page-offset">Page Offset</Label>
        <Input
          id="s-dialog-page-offset"
          type="number"
          min={0}
          value={pdfOptions.pageNumberOffset}
          onChange={(e) => {
            const v = parseInt(e.target.value)
            setPdfOptions((p) => ({ ...p, pageNumberOffset: isNaN(v) ? 0 : Math.max(0, Math.min(9999, v)) }))
          }}
          className="w-20 h-8 text-xs text-right bg-muted dark:bg-neutral-800/50 border-none shadow-none [&::-webkit-inner-spin-button]:appearance-none [appearance:textfield]"
        />
      </div>
      <Separator />
      <div className="flex items-center justify-between">
        <Label htmlFor="s-dialog-pdf-bookmarks">PDF Bookmarks</Label>
        <Switch
          id="s-dialog-pdf-bookmarks"
          checked={pdfOptions.pdfBookmarks !== false}
          onChange={() =>
            setPdfOptions((p) => ({
              ...p,
              pdfBookmarks: p.pdfBookmarks === false ? true : false,
            }))
          }
        />
      </div>
      <Separator />
      <div className="flex items-center justify-between">
        <Label htmlFor="s-dialog-image-compression">Image Compression</Label>
        <Switch
          id="s-dialog-image-compression"
          checked={pdfOptions.imageCompression?.enabled ?? false}
          onChange={() =>
            setPdfOptions((p) => ({
              ...p,
              imageCompression: p.imageCompression?.enabled
                ? { enabled: false }
                : { enabled: true, level: p.imageCompression?.level ?? 70 },
            }))
          }
        />
      </div>
      {pdfOptions.imageCompression?.enabled && (
        <div className="flex items-center justify-between pl-4">
          <Label className="text-xs text-muted-foreground">Quality</Label>
          <div className="flex items-center gap-2">
            <span className="text-[11px] text-muted-foreground">Smaller</span>
            <input
              type="range"
              min={1}
              max={100}
              value={pdfOptions.imageCompression.level ?? 70}
              onChange={(e) =>
                setPdfOptions((p) => ({
                  ...p,
                  imageCompression: { enabled: true, level: parseInt(e.target.value) },
                }))
              }
              className="w-20 h-1.5 accent-foreground cursor-pointer rounded-full appearance-none bg-neutral-200 dark:bg-neutral-700 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:size-3 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-foreground"
            />
            <span className="text-[11px] text-muted-foreground">Quality</span>
          </div>
        </div>
      )}
    </div>
  )
}

function TypographyTab({
  pdfOptions,
  setPdfOptions,
}: {
  pdfOptions: PdfOptions
  setPdfOptions: (v: PdfOptions | ((prev: PdfOptions) => PdfOptions)) => void
}) {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <Label htmlFor="s-dialog-font-family">Font Family</Label>
        <Select
          value={pdfOptions.fontFamily || ""}
          onValueChange={(v) => setPdfOptions((p) => ({ ...p, fontFamily: v ?? "" }))}
        >
          <SelectTrigger className="w-36 h-8 text-xs bg-muted dark:bg-neutral-800/50 border-none shadow-none" id="s-dialog-font-family">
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
      </div>
      <div className="flex items-center justify-between">
        <Label htmlFor="s-dialog-font-size">Font Size</Label>
        <div className="relative">
          <Input
            id="s-dialog-font-size"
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
      </div>
      <div className="flex items-center justify-between">
        <Label htmlFor="s-dialog-line-spacing">Line Spacing</Label>
        <div className="relative">
          <Input
            id="s-dialog-line-spacing"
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
      </div>
      <div className="flex items-center justify-between">
        <Label htmlFor="s-dialog-justify">Justify Text</Label>
        <Switch
          id="s-dialog-justify"
          checked={pdfOptions.justify || false}
          onChange={() => setPdfOptions((p) => ({ ...p, justify: !p.justify }))}
        />
      </div>
      <Separator />
      <div className="flex items-center justify-between">
        <Label htmlFor="s-dialog-heading-num">Heading Numbering</Label>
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
      </div>
    </div>
  )
}

function ContentTab({
  pdfOptions,
  setPdfOptions,
  variables,
  setVariables,
  coverBlock,
}: {
  pdfOptions: PdfOptions
  setPdfOptions: (v: PdfOptions | ((prev: PdfOptions) => PdfOptions)) => void
  variables: { key: string; value: string }[]
  setVariables: (v: { key: string; value: string }[]) => void
  coverBlock?: Block
}) {
  return (
    <div className="flex flex-col gap-3">
      <p className="text-xs font-medium text-muted-foreground/70 uppercase tracking-wider">Figure, Table &amp; Math Labels</p>
      <div className="flex items-center justify-between">
        <Label htmlFor="s-dialog-figure-labels">Figure Prefix</Label>
        <Switch
          id="s-dialog-figure-labels"
          checked={pdfOptions.figureLabels}
          onChange={() => setPdfOptions((p) => ({ ...p, figureLabels: !p.figureLabels }))}
        />
      </div>
      {pdfOptions.figureLabels && (
        <div className="flex items-center justify-between pl-4">
          <Label htmlFor="s-dialog-figure-prefix">Prefix</Label>
          <Input
            id="s-dialog-figure-prefix"
            value={pdfOptions.figureLabelPrefix}
            onChange={(e) => setPdfOptions((p) => ({ ...p, figureLabelPrefix: e.target.value }))}
            className="w-24 h-8 text-xs bg-muted dark:bg-neutral-800/50 border-none shadow-none"
          />
        </div>
      )}
      <div className="flex items-center justify-between">
        <Label htmlFor="s-dialog-table-labels">Table Prefix</Label>
        <Switch
          id="s-dialog-table-labels"
          checked={pdfOptions.tableLabels}
          onChange={() => setPdfOptions((p) => ({ ...p, tableLabels: !p.tableLabels }))}
        />
      </div>
      {pdfOptions.tableLabels && (
        <div className="flex items-center justify-between pl-4">
          <Label htmlFor="s-dialog-table-prefix">Prefix</Label>
          <Input
            id="s-dialog-table-prefix"
            value={pdfOptions.tableLabelPrefix}
            onChange={(e) => setPdfOptions((p) => ({ ...p, tableLabelPrefix: e.target.value }))}
            className="w-24 h-8 text-xs bg-muted dark:bg-neutral-800/50 border-none shadow-none"
          />
        </div>
      )}
      <div className="flex items-center justify-between">
        <Label htmlFor="s-dialog-math-labels">Math Prefix</Label>
        <Switch
          id="s-dialog-math-labels"
          checked={pdfOptions.mathLabels}
          onChange={() => setPdfOptions((p) => ({ ...p, mathLabels: !p.mathLabels }))}
        />
      </div>
      {pdfOptions.mathLabels && (
        <div className="flex items-center justify-between pl-4">
          <Label htmlFor="s-dialog-math-prefix">Prefix</Label>
          <Input
            id="s-dialog-math-prefix"
            value={pdfOptions.mathLabelPrefix}
            onChange={(e) => setPdfOptions((p) => ({ ...p, mathLabelPrefix: e.target.value }))}
            className="w-24 h-8 text-xs bg-muted dark:bg-neutral-800/50 border-none shadow-none"
          />
        </div>
      )}
      <Separator />
      <div className="flex items-center justify-between">
        <Label htmlFor="s-dialog-figure-num">Figure Numbering</Label>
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
      </div>
      <div className="flex items-center justify-between">
        <Label htmlFor="s-dialog-table-num">Table Numbering</Label>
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
          <SelectTrigger className="w-24 h-8 text-xs">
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
      </div>
      <div className="flex items-center justify-between">
        <Label htmlFor="s-dialog-math-num">Math Numbering</Label>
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
      </div>
      <Separator />
      <p className="text-xs font-medium text-muted-foreground/70 uppercase tracking-wider">Metadata</p>
      <div className="flex items-center justify-between">
        <Label htmlFor="s-dialog-pdf-title">PDF Title</Label>
        <Input
          id="s-dialog-pdf-title"
          value={pdfOptions.pdfTitle || ""}
          onChange={(e) => setPdfOptions((p) => ({ ...p, pdfTitle: e.target.value }))}
          placeholder="Use document title"
          className="w-36 h-8 text-xs bg-muted dark:bg-neutral-800/50 border-none shadow-none"
        />
      </div>
      <div className="flex items-center justify-between">
        <Label htmlFor="s-dialog-pdf-author">PDF Author</Label>
        <Input
          id="s-dialog-pdf-author"
          value={pdfOptions.pdfAuthor || ""}
          onChange={(e) => setPdfOptions((p) => ({ ...p, pdfAuthor: e.target.value }))}
          placeholder="Optional"
          className="w-36 h-8 text-xs bg-muted dark:bg-neutral-800/50 border-none shadow-none"
        />
      </div>
      <div className="flex items-center justify-between">
        <Label htmlFor="s-dialog-pdf-keywords">PDF Keywords</Label>
        <Input
          id="s-dialog-pdf-keywords"
          value={pdfOptions.pdfKeywords || ""}
          onChange={(e) => setPdfOptions((p) => ({ ...p, pdfKeywords: e.target.value }))}
          placeholder="keyword1, keyword2"
          className="w-36 h-8 text-xs bg-muted dark:bg-neutral-800/50 border-none shadow-none"
        />
      </div>
      <Separator />
      <p className="text-xs font-medium text-muted-foreground/70 uppercase tracking-wider">Variables</p>
      <div className="flex flex-col gap-2">
        {coverBlock && (
          <div className="flex flex-col gap-1">
            <span className="text-[11px] text-muted-foreground/70 font-medium">From Cover Page</span>
            {(["title", "author", "subject", "date", "college", "registrationNumber"] as const).map(
              (field) => {
                const coverData = coverBlock.data as Record<string, unknown>
                return (
                  <div key={field} className="flex items-center justify-between text-xs">
                    <code className="text-muted-foreground">{`{{${field}}}`}</code>
                    <span className="text-muted-foreground/50 truncate ml-2 max-w-24 text-right">
                      {coverData[field] ? String(coverData[field]) : "\u2014"}
                    </span>
                  </div>
                )
              }
            )}
          </div>
        )}
        <div className="flex flex-col gap-1">
          <span className="text-[11px] text-muted-foreground/70 font-medium">Built-in</span>
          <div className="flex items-center justify-between text-xs">
            <code className="text-muted-foreground">{"{{currentDate}}"}</code>
            <span className="text-muted-foreground/50">
              {new Date().toLocaleDateString("en-US", {
                month: "short",
                day: "numeric",
                year: "numeric",
              })}
            </span>
          </div>
          <div className="flex items-center justify-between text-xs">
            <code className="text-muted-foreground">{"{{currentYear}}"}</code>
            <span className="text-muted-foreground/50">{String(new Date().getFullYear())}</span>
          </div>
        </div>
        <div className="flex flex-col gap-1">
          <div className="flex items-center justify-between">
            <span className="text-[11px] text-muted-foreground/70 font-medium">Custom</span>
            <button type="button"
              onClick={() => {
                setVariables([...variables, { key: "", value: "" }])
              }}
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
                <button type="button"
                  onClick={() => {
                    setVariables(variables.filter((_, j) => j !== i))
                  }}
                  className="text-[11px] text-destructive/60 hover:text-destructive shrink-0"
                >
                  {"\u2715"}
                </button>
              </div>
            ))
          )}
        </div>
      </div>
      <div className="flex items-center justify-between">
        <Label htmlFor="s-dialog-enforce-mandatory">Enforce Mandatory Fields</Label>
        <Switch
          id="s-dialog-enforce-mandatory"
          checked={pdfOptions.enforceMandatory}
          onChange={() => setPdfOptions((p) => ({ ...p, enforceMandatory: !p.enforceMandatory }))}
        />
      </div>
    </div>
  )
}

const tabs = [
  { value: "appearance", label: "Appearance" },
  { value: "layout", label: "Layout" },
  { value: "typography", label: "Typography" },
  { value: "content", label: "Content" },
] as const

function SettingsDialog({
  open,
  onOpenChange,
  theme,
  setTheme,
}: SettingsDialogProps) {
  const isMobile = useBreakpoint("mobile")
  const pdfOptions = useDraftStore((s) => s.pdfOptions)
  const setPdfOptions = useDraftStore((s) => s.setPdfOptions)
  const variables = useDraftStore((s) => s.variables)
  const setVariables = useDraftStore((s) => s.setVariables)
  const coverBlock = useDraftStore((s) => s.blocks.find((b) => b.type === "cover" && !b.disabled))
  const [activeTab, setActiveTab] = useState("appearance")

  if (!open) return null

  const content = (
    <Tabs value={activeTab} onValueChange={setActiveTab} className="flex flex-col flex-1 min-h-0 gap-0">
      <TabsList className="h-9 rounded-full p-0 bg-neutral-200/50 dark:bg-neutral-800/60 border-none shadow-none inline-flex items-center overflow-hidden relative shrink-0 self-start">
        {tabs.map((t) => (
          <TabsTrigger
            key={t.value}
            value={t.value}
            className="!h-full py-0 rounded-full px-3 text-xs font-medium text-muted-foreground hover:text-foreground !border-none !border-transparent dark:!border-transparent dark:data-active:!border-transparent dark:data-[state=active]:!border-transparent data-active:!border-transparent shadow-none !shadow-none relative cursor-pointer select-none !bg-transparent data-[active]:!bg-transparent data-[state=active]:!bg-transparent data-[selected]:!bg-transparent dark:data-[active]:!bg-transparent dark:data-[state=active]:!bg-transparent dark:data-[selected]:!bg-transparent data-[selected]:text-foreground dark:data-[selected]:text-white z-10 transition-colors duration-300 ease-in-out"
          >
            {activeTab === t.value && (
              <motion.div
                layoutId="settingsTabActivePill"
                className="absolute inset-0 rounded-full bg-zinc-300 dark:bg-neutral-700 -z-10 transition-colors duration-300 ease-in-out"
                transition={{ type: "spring", stiffness: 420, damping: 26 }}
              />
            )}
            <span className="relative z-10 transition-colors duration-300 ease-in-out whitespace-nowrap">{t.label}</span>
          </TabsTrigger>
        ))}
      </TabsList>
      <div className="flex-1 overflow-y-auto min-h-0 pt-4 pb-1">
        <TabsContent value="appearance" className="px-px">
          <AppearanceTab
            theme={theme}
            setTheme={setTheme}
            pdfOptions={pdfOptions}
            setPdfOptions={setPdfOptions}
          />
        </TabsContent>
        <TabsContent value="layout" className="px-px">
          <LayoutTab pdfOptions={pdfOptions} setPdfOptions={setPdfOptions} />
        </TabsContent>
        <TabsContent value="typography" className="px-px">
          <TypographyTab pdfOptions={pdfOptions} setPdfOptions={setPdfOptions} />
        </TabsContent>
        <TabsContent value="content" className="px-px">
          <ContentTab
            pdfOptions={pdfOptions}
            setPdfOptions={setPdfOptions}
            variables={variables}
            setVariables={setVariables}
            coverBlock={coverBlock}
          />
        </TabsContent>

      </div>
    </Tabs>
  )

  if (isMobile) {
    return (
      <div className="fixed inset-0 z-50 bg-muted dark:bg-card flex flex-col">
        <header className="flex items-center gap-2 px-4 h-11 border-b border-border/30 shrink-0">
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={() => onOpenChange(false)}
            aria-label="Back"
          >
            <ArrowLeftIcon className="size-4" />
          </Button>
          <h1 className="font-medium text-sm">Settings</h1>
        </header>
        <div className="px-4 pt-3 pb-4 flex flex-col flex-1 min-h-0">
          {content}
        </div>
      </div>
    )
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="sm:max-w-xl flex flex-col h-[85vh] max-h-[680px]"
        showCloseButton
      >
        <DialogHeader>
          <DialogTitle>Settings</DialogTitle>
          <DialogDescription>
            Configure theme, page layout, and formatting options
          </DialogDescription>
        </DialogHeader>
        {content}
      </DialogContent>
    </Dialog>
  )
}

function DocumentSettingsSheet(props: SettingsDialogProps) {
  return (
    <Sheet open={props.open} onOpenChange={props.onOpenChange}>
      <SheetContent side="right" className="sm:max-w-lg w-full flex flex-col gap-0 p-0">
        <SheetHeader className="px-5 pt-4 pb-2 shrink-0 border-b border-border/30">
          <div className="flex items-center justify-between">
            <SheetTitle className="text-sm font-medium">Document Settings</SheetTitle>
            <SheetDescription className="sr-only">Configure document layout, typography, and content options</SheetDescription>
          </div>
        </SheetHeader>
        <DocumentSettingsContent />
      </SheetContent>
    </Sheet>
  )
}

const sheetTabs = [
  { value: "layout", label: "Layout" },
  { value: "content", label: "Content" },
] as const

function DocumentSettingsContent() {
  const [activeTab, setActiveTab] = useState("layout")
  const pdfOptions = useDraftStore((s) => s.pdfOptions)
  const setPdfOptions = useDraftStore((s) => s.setPdfOptions)
  const variables = useDraftStore((s) => s.variables)
  const setVariables = useDraftStore((s) => s.setVariables)
  const coverBlock = useDraftStore((s) => s.blocks.find((b) => b.type === "cover" && !b.disabled))

  return (
    <Tabs value={activeTab} onValueChange={setActiveTab} className="flex flex-col flex-1 min-h-0 gap-0">
      <div className="px-5 pt-3 pb-2 shrink-0 overflow-x-auto">
        <TabsList className="h-9 rounded-full p-0 bg-neutral-200/50 dark:bg-neutral-800/60 border-none shadow-none inline-flex items-center overflow-hidden relative shrink-0">
          {sheetTabs.map((t) => (
            <TabsTrigger
              key={t.value}
              value={t.value}
              className="!h-full py-0 rounded-full px-3 text-xs font-medium text-muted-foreground hover:text-foreground !border-none shadow-none relative cursor-pointer select-none !bg-transparent data-[selected]:text-foreground data-[selected]:dark:text-white z-10 transition-colors duration-300"
            >
              {activeTab === t.value && (
                <motion.div
                  layoutId="docSettingsTabPill"
                  className="absolute inset-0 rounded-full bg-zinc-300 dark:bg-neutral-700 -z-10"
                  transition={{ type: "spring", stiffness: 420, damping: 26 }}
                />
              )}
              <span className="relative z-10 whitespace-nowrap">{t.label}</span>
            </TabsTrigger>
          ))}
        </TabsList>
      </div>
      <div className="flex-1 overflow-y-auto min-h-0 px-5 pt-3 pb-5">
        <TabsContent value="layout" className="space-y-4">
          <LayoutTab pdfOptions={pdfOptions} setPdfOptions={setPdfOptions} />
          <TypographyTab pdfOptions={pdfOptions} setPdfOptions={setPdfOptions} />
        </TabsContent>
        <TabsContent value="content">
          <ContentTab pdfOptions={pdfOptions} setPdfOptions={setPdfOptions} variables={variables} setVariables={setVariables} coverBlock={coverBlock} />
        </TabsContent>
      </div>
    </Tabs>
  )
}

export { SettingsDialog, DocumentSettingsSheet }
