import { lazy, Suspense, useState, useRef, useEffect, useLayoutEffect, useMemo, useCallback } from "react"
import { compileEquationPreview } from "@/lib/typst"
import { sanitizeLabel } from "@/lib/templates/escape-typst"
import type { BlockLabel } from "@/lib/block-labels"
import Editor from "react-simple-code-editor"
import Prism from "prismjs"
import "prismjs/themes/prism.css"
import "prismjs/components/prism-python"
import "prismjs/components/prism-javascript"
import "prismjs/components/prism-typescript"
import "prismjs/components/prism-java"
import "prismjs/components/prism-c"
import ReactMarkdown from "react-markdown"
import remarkGfm from "remark-gfm"
import { logger } from "@/lib/client-logger"
import { captureSentryException } from "@/lib/sentry"
import "prismjs/components/prism-cpp"
import "prismjs/components/prism-csharp"
import "prismjs/components/prism-go"
import "prismjs/components/prism-rust"
import "prismjs/components/prism-bash"
import "prismjs/components/prism-sql"
import "prismjs/components/prism-json"
import "prismjs/components/prism-yaml"
import "prismjs/components/prism-markdown"
import { Icon } from "@iconify/react"
import { PlusIcon, XIcon, WarningCircleIcon, WarningIcon, InfoIcon, XCircleIcon, LightbulbIcon, NotePencilIcon, TextAlignLeftIcon, TextAlignCenterIcon, TextAlignRightIcon, SpinnerGapIcon, PlayIcon, CopyIcon, CheckIcon, CaretDownIcon, ArrowClockwiseIcon, ListBulletsIcon, ListNumbersIcon, TextIndentIcon, TextOutdentIcon, TrashIcon } from "@phosphor-icons/react"

import { MarkdownEditor } from "@/components/markdown-editor"
import { RichTextEditor } from "@/components/rich-text-editor"
import { FontFamilyPicker, fontStyle } from "@/components/font-family-picker"
import { VariantPicker } from "@/components/variant-picker"
import { BlockSettings, SettingsRow, SettingsSection, BlockAiRegister } from "@/components/block-shell"
import { Input } from "@/components/ui/input"
import { InputBorderless } from "@/components/ui/input-borderless"
import { TextareaBorderless } from "@/components/ui/textarea-borderless"
import { Button } from "@/components/ui/button"
import { Slider } from "@/components/ui/slider"
import { Checkbox } from "@/components/ui/checkbox"

import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { cn } from "@/lib/utils"
import { useDraftImageUpload } from "@/hooks/use-draft-image-upload"
import { useInView } from "@/hooks/use-in-view"
import { useDraftStore } from "@/lib/draft-store"
import { useUploadStore } from "@/lib/upload-store"
import { releasePreviewUrl } from "@/lib/image-preview-lifecycle"
import { toast } from "sonner"
import { useCopyToClipboard } from "usehooks-ts"
import { validateImageFile, validateChartData } from "@/lib/validation"
import { createImagePreview } from "@/lib/image-preview"
import { isCropSupported, assertImageDecodable } from "@/lib/image-compression"
import ReactCrop, { type Crop } from "react-image-crop"
import "react-image-crop/dist/ReactCrop.css"

import { useAuth } from "@/lib/auth"
import type { Block, BlockType, HeadingBlockData, ParagraphBlockData, SectionBlockData, CodeBlockData, ImageBlockData, ProblemBlockData, TableBlockData, TocBlockData, AppendixBlockData, HrBlockData, MathBlockData, BarChartBlockData, MermaidBlockData, DrawingBlockData, CalloutBlockData, BlockquoteBlockData, DefinitionBlockData, ContactBlockData, ExperienceBlockData, EducationBlockData, ProjectBlockData, ShapeBlockData, ListBlockData, FootnoteBlockData, RefBlockData, BibliographyBlockData, Alignment, HeadingLevel } from "@/types/block"
import { getRunner, previewCommand, slugifyFileName } from "@/lib/code-runners"
import { isDesktop } from "@/lib/desktop-env"
import { getDefaultBlockName } from "@/types/block"
import { renderMermaid } from "@/lib/mermaid"
import { DRAWING_BOARD, advanceStrokeIdCounter } from "@/lib/drawing"
import { useBreakpoint } from "@/lib/use-media-query"
import { Draw, SWATCHES_COMPACT, type DrawHandle, type Stroke } from "drawesome"
import "drawesome/styles.css"
import { serializeTableForAi, serializeChartForAi, displayTable, displayChart, bulletsToText, textToBullets } from "@/lib/inline-ai-format"
import { ColorPicker } from "@/components/ui/color-picker"
import { useActiveBlockActions, ActiveBlockActionsProvider } from "@/components/active-block-actions"
import { createBlockWithText } from "@/lib/block-operations"
import { focusEditorBlock } from "@/lib/editor-navigation"

const EquationPdfPreview = lazy(() => import("@/components/equation-pdf-preview").then((m) => ({ default: m.EquationPdfPreview })))

import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  BarController,
  BarElement,
  Title,
  Tooltip,
  Legend,
} from "chart.js"

ChartJS.register(BarController, CategoryScale, LinearScale, BarElement, Title, Tooltip, Legend)

function FieldError({ message }: { message?: string | null }) {
  if (!message) return null
  return (
    <p className="flex items-center gap-1 mt-1 text-xs text-destructive">
      <WarningCircleIcon className="size-3 shrink-0" />
      {message}
    </p>
  )
}

interface BlockEditorProps {
  block: Block
  onUpdate: (id: string, data: Record<string, unknown>) => void
  onNameChange?: (id: string, name: string) => void
  enforceMandatory?: boolean
  syntaxHighlighting?: boolean
  onRunCodeBlock?: (blockId: string, code: string, language: string, args: string) => void
  onSaveBlockDefaults?: (type: BlockType, data: Record<string, unknown>) => void
  onClearBlockDefaults?: (type: BlockType) => void
  blockDefaultsExist?: boolean
  availableLabels?: BlockLabel[]
}

export function BlockEditor({ block, onUpdate, onNameChange, enforceMandatory, syntaxHighlighting, onRunCodeBlock, onSaveBlockDefaults, onClearBlockDefaults, blockDefaultsExist, availableLabels }: BlockEditorProps) {
  return (
    <div className="space-y-4 w-full min-w-0" data-editor-block-id={block.id} tabIndex={-1}>
      <BlockEditorInner block={block} onUpdate={onUpdate} onNameChange={onNameChange} enforceMandatory={enforceMandatory} syntaxHighlighting={syntaxHighlighting} onRunCodeBlock={onRunCodeBlock} onSaveBlockDefaults={onSaveBlockDefaults} onClearBlockDefaults={onClearBlockDefaults} blockDefaultsExist={blockDefaultsExist} availableLabels={availableLabels} />
    </div>
  )
}

function BlockEditorInner(props: BlockEditorProps) {
  switch (props.block.type) {
    case "heading": return <HeadingEditor {...props} />
    case "paragraph": return <ParagraphEditor {...props} />
    case "section": return <SectionEditor {...props} />
    case "code": return <CodeEditor {...props} />
    case "image": return <ImageEditor {...props} />
    case "problem": return <ProblemEditor {...props} />
    case "table": return <TableEditor {...props} />
    case "toc": return <TocEditor {...props} />
    case "appendix": return <AppendixEditor {...props} />
    case "hr": return <HrEditor {...props} />
    case "callout": return <CalloutEditor {...props} />
    case "blockquote": return <BlockquoteEditor {...props} />
    case "definition": return <DefinitionEditor {...props} />
    case "pagebreak": return <PageBreakEditor />
    case "math": return <MathEditor {...props} />
    case "barchart": return <BarChartEditor {...props} />
    case "mermaid": return <MermaidEditor {...props} />
    case "drawing": return <DrawingEditor {...props} />
    case "contact": return <ContactEditor {...props} />
    case "experience": return <ExperienceEditor {...props} />
    case "education": return <EducationEditor {...props} />
    case "project": return <ProjectEditor {...props} />
    case "shape": return <ShapeEditor {...props} />
    case "list": return <ListEditor {...props} />
    case "footnote": return <FootnoteEditor {...props} />
    case "ref": return <RefEditor {...props} />
    case "bibliography": return <BibliographyEditor {...props} />
    default: return <div className="p-4 text-sm text-muted-foreground">Unknown block type</div>
  }
}

function handleTabKey(e: React.KeyboardEvent<HTMLTextAreaElement>) {
  if (e.key === "Tab") {
    e.preventDefault()
    const ta = e.currentTarget
    const start = ta.selectionStart
    const end = ta.selectionEnd
    const val = ta.value
    const newVal = val.substring(0, start) + "  " + val.substring(end)
    ta.value = newVal
    ta.selectionStart = ta.selectionEnd = start + 2
    ta.dispatchEvent(new Event("input", { bubbles: true }))
  }
}

const HEADING_LEVELS: { label: string; value: HeadingLevel }[] = [
  { label: "H1", value: 1 },
  { label: "H2", value: 2 },
  { label: "H3", value: 3 },
  { label: "H4", value: 4 },
  { label: "H5", value: 5 },
  { label: "H6", value: 6 },
]

const GHOST_INPUT_CLASS = "h-auto border-none bg-transparent px-0 shadow-none focus-visible:ring-0 dark:bg-transparent"

function HeadingEditor({ block, onUpdate }: BlockEditorProps) {
  const d = block.data as HeadingBlockData
  const level = d.level || 1
  const activeActions = useActiveBlockActions()
  const decorative = d.variant === "decorative"
  const headingSizeClass =
    level === 1 ? "text-[1.875rem] md:text-[2.125rem] font-bold tracking-tight text-foreground leading-[1.25] mt-4 mb-1"
    : level === 2 ? "text-[1.375rem] md:text-[1.55rem] font-semibold tracking-tight text-foreground leading-[1.3] mt-3.5 mb-0.5"
    : level === 3 ? "text-[1.125rem] md:text-[1.25rem] font-semibold tracking-tight text-foreground leading-[1.35] mt-3 mb-0.5"
    : level === 4 ? "text-base md:text-lg font-semibold tracking-tight text-foreground leading-normal mt-2.5 mb-0.5"
    : level === 5 ? "text-sm md:text-base font-semibold tracking-tight text-foreground leading-normal mt-2 mb-0.5"
    : "text-xs md:text-sm font-semibold tracking-tight text-foreground leading-normal mt-1.5 mb-0.5"

  return (
    <div className="space-y-0.5 w-full min-w-0">
      <BlockSettings>
        <SettingsSection title="Heading Style">
          <VariantPicker
            value={d.variant || "plain"}
            onChange={(v) => onUpdate(block.id, { variant: v })}
            options={[
              { value: "plain", label: "Plain", preview: <div className="flex items-center justify-center h-full"><span className="text-xs font-bold"><span className="text-muted-foreground">1.</span> Heading</span></div> },
              { value: "decorative", label: "Decorative", preview: <div className="flex items-center justify-center h-full gap-1"><div className="w-[3px] h-4 bg-indigo-500 rounded-full shrink-0"></div><span className="text-xs font-bold">Heading</span></div> },
            ]}
          />
        </SettingsSection>
        {decorative && (
          <SettingsRow label="Accent">
            <ColorPicker
              value={d.accentColor || ""}
              onChange={(v) => onUpdate(block.id, { accentColor: v || undefined })}
            />
          </SettingsRow>
        )}
        <SettingsSection title="Level">
          <SettingsRow label="Level">
            <div className="flex gap-1">
              {HEADING_LEVELS.map(({ label, value }) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => onUpdate(block.id, { level: value })}
                  aria-label={`Heading level ${value}`}
                  aria-pressed={level === value}
                  className={cn(
                    "flex h-7 min-w-7 items-center justify-center rounded-md px-2 text-xs font-semibold transition-colors cursor-pointer",
                    level === value
                      ? "bg-primary text-primary-foreground"
                      : "bg-secondary text-secondary-foreground hover:bg-secondary/80",
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          </SettingsRow>
          <SettingsRow label="Font">
            <FontFamilyPicker value={d.fontFamily} onChange={(v) => onUpdate(block.id, { fontFamily: v })} />
          </SettingsRow>
        </SettingsSection>
        <SettingsSection title="Cross-reference">
          <InputBorderless
            value={d.label || ""}
            onChange={(e) => onUpdate(block.id, { label: e.target.value })}
            placeholder="sec:intro"
            className="h-8 text-xs font-mono bg-transparent dark:bg-transparent"
          />
        </SettingsSection>
      </BlockSettings>
      <div
        className={cn("flex items-center gap-2 rounded-sm w-full min-w-0", decorative && "border-l-[3px] py-0.5 pl-2")}
        style={decorative ? { borderColor: d.accentColor || "#6366f1" } : undefined}
      >
        <RichTextEditor
          value={d.text || ""}
          onChange={(v) => onUpdate(block.id, { text: v })}
          placeholder={`Heading ${level}`}
          ariaLabel="Heading text"
          singleLine={true}
          hideMenuBar={true}
          minHeight="28px"
          style={fontStyle(d.fontFamily)}
          editorClass={cn("h-auto border-none bg-transparent px-0 font-semibold tracking-tight shadow-none focus-visible:ring-0 dark:bg-transparent w-full placeholder:text-muted-foreground/30", headingSizeClass)}
          onSubmitAtEnd={activeActions ? () => { activeActions.createNextBlock("paragraph"); return true } : undefined}
          onDeleteEmpty={activeActions ? () => {
            if (activeActions.transformCurrentBlock) {
              activeActions.transformCurrentBlock("paragraph", { content: "" })
            } else {
              activeActions.removeCurrentBlock()
            }
            return true
          } : undefined}
        />
      </div>
    </div>
  )
}

function ParagraphEditor({ block, onUpdate }: BlockEditorProps) {
  const d = block.data as ParagraphBlockData
  const activeActions = useActiveBlockActions()

  return (
    <div className="space-y-0.5 w-full min-w-0">
      <BlockSettings>
        <SettingsSection title="Typography">
          <SettingsRow label="Align">
            <AlignmentPicker value={d.alignment} onChange={(v) => onUpdate(block.id, { alignment: v })} />
          </SettingsRow>
          <SettingsRow label="Font">
            <FontFamilyPicker value={d.fontFamily} onChange={(v) => onUpdate(block.id, { fontFamily: v })} />
          </SettingsRow>
        </SettingsSection>
      </BlockSettings>
      <BlockAiRegister
        targets={[{
          id: "content",
          label: "Text",
          kind: "text",
          props: {
            text: d.content,
            onResult: (newText) => onUpdate(block.id, { content: newText }),
          },
        }]}
      />
      <MarkdownEditor
        value={d.content}
        onChange={(v) => onUpdate(block.id, { content: v })}
        placeholder="Write text or type '/' for commands..."
        style={fontStyle(d.fontFamily)}
        variant="inline"
        minHeight="28px"
        onSubmitAtEnd={activeActions ? () => { activeActions.createNextBlock("paragraph"); return true } : undefined}
        onDeleteEmpty={activeActions ? () => { activeActions.removeCurrentBlock(); return true } : undefined}
      />
    </div>
  )
}

function SectionEditor({ block, onUpdate }: BlockEditorProps) {
  const d = block.data as SectionBlockData
  const level = d.level || 1
  const columns = d.columns || 1
  const activeActions = useActiveBlockActions()
  const decorative = d.variant === "decorative"
  const headingSizeClass =
    level <= 1 ? "text-[1.875rem] md:text-[2.125rem] font-bold tracking-tight text-foreground leading-[1.25] mt-4 mb-1"
    : level === 2 ? "text-[1.375rem] md:text-[1.55rem] font-semibold tracking-tight text-foreground leading-[1.3] mt-3.5 mb-0.5"
    : level === 3 ? "text-[1.125rem] md:text-[1.25rem] font-semibold tracking-tight text-foreground leading-[1.35] mt-3 mb-0.5"
    : level === 4 ? "text-base md:text-lg font-semibold tracking-tight text-foreground leading-normal mt-2.5 mb-0.5"
    : "text-sm md:text-base font-semibold tracking-tight text-foreground leading-normal mt-2 mb-0.5"

  return (
    <div className="space-y-1 w-full min-w-0">
      <BlockSettings>
        <SettingsSection title="Style">
          <VariantPicker
            value={d.variant || "plain"}
            onChange={(v) => onUpdate(block.id, { variant: v })}
            options={[
              { value: "plain", label: "Plain", preview: <div className="flex items-center justify-center h-full"><span className="text-xs font-bold"><span className="text-muted-foreground">1.</span> Heading</span></div> },
              { value: "decorative", label: "Decorative", preview: <div className="flex items-center justify-center h-full gap-1"><div className="w-[3px] h-4 bg-indigo-500 rounded-full shrink-0"></div><span className="text-xs font-bold">Heading</span></div> },
            ]}
          />
        </SettingsSection>
        {decorative && (
          <SettingsRow label="Accent">
            <ColorPicker
              value={d.accentColor || ""}
              onChange={(v) => onUpdate(block.id, { accentColor: v || undefined })}
            />
          </SettingsRow>
        )}
        <SettingsSection title="Layout">
          <SettingsRow label="Level">
            <div className="flex gap-1">
              {HEADING_LEVELS.map(({ label, value }) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => onUpdate(block.id, { level: value })}
                  aria-label={`Heading level ${value}`}
                  aria-pressed={level === value}
                  className={cn(
                    "flex h-7 min-w-7 items-center justify-center rounded-md px-2 text-xs font-semibold transition-colors cursor-pointer",
                    level === value
                      ? "bg-primary text-primary-foreground"
                      : "bg-secondary text-secondary-foreground hover:bg-secondary/80",
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          </SettingsRow>
          <SettingsRow label="Columns">
            <div className="flex gap-1">
              {([1, 2, 3] as const).map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => onUpdate(block.id, { columns: n === 1 ? undefined : n })}
                  aria-label={`${n} column${n > 1 ? "s" : ""}`}
                  aria-pressed={columns === n}
                  className={cn(
                    "flex h-7 min-w-7 items-center justify-center rounded-md px-2 text-xs font-semibold transition-colors cursor-pointer",
                    columns === n
                      ? "bg-primary text-primary-foreground"
                      : "bg-secondary text-secondary-foreground hover:bg-secondary/80",
                  )}
                >
                  {n}
                </button>
              ))}
            </div>
          </SettingsRow>
          <SettingsRow label="Align">
            <AlignmentPicker value={d.alignment} onChange={(v) => onUpdate(block.id, { alignment: v })} />
          </SettingsRow>
          <SettingsRow label="Font">
            <FontFamilyPicker value={d.fontFamily} onChange={(v) => onUpdate(block.id, { fontFamily: v })} />
          </SettingsRow>
          <SettingsRow label="Background">
            <ColorPicker
              value={d.backgroundColor || ""}
              onChange={(v) => onUpdate(block.id, { backgroundColor: v || undefined })}
            />
          </SettingsRow>
        </SettingsSection>
        <SettingsSection title="Cross-reference">
          <InputBorderless
            value={d.label || ""}
            onChange={(e) => onUpdate(block.id, { label: e.target.value })}
            placeholder="sec:intro"
            className="h-8 text-xs font-mono bg-transparent dark:bg-transparent"
          />
        </SettingsSection>
      </BlockSettings>
      <BlockAiRegister
        targets={[{
          id: "content",
          label: "Content",
          kind: "text",
          props: {
            text: d.content,
            onResult: (newContent) => onUpdate(block.id, { content: newContent }),
          },
        }]}
      />
      <div
        className={cn("flex items-center gap-2 rounded-sm w-full min-w-0", decorative && "border-l-[3px] py-0.5 pl-2")}
        style={decorative ? { borderColor: d.accentColor || "#6366f1" } : undefined}
      >
        <RichTextEditor
          value={d.heading || ""}
          onChange={(v) => onUpdate(block.id, { heading: v })}
          placeholder={`Heading ${level}`}
          ariaLabel="Section heading"
          singleLine={true}
          hideMenuBar={true}
          minHeight="28px"
          style={fontStyle(d.fontFamily)}
          editorClass={cn("h-auto border-none bg-transparent px-0 font-semibold tracking-tight shadow-none focus-visible:ring-0 dark:bg-transparent w-full placeholder:text-muted-foreground/30", headingSizeClass)}
          onSubmitAtEnd={activeActions ? () => { activeActions.createNextBlock(); return true } : undefined}
        />
      </div>
      <MarkdownEditor
        value={d.content}
        onChange={(v) => onUpdate(block.id, { content: v })}
        placeholder="Write content..."
        style={fontStyle(d.fontFamily)}
        variant="inline"
        minHeight="72px"
        onSubmitAtEnd={activeActions ? () => { activeActions.createNextBlock(); return true } : undefined}
        onDeleteEmpty={activeActions ? () => {
          if (!d.heading.trim()) {
            activeActions.removeCurrentBlock()
            return true
          }
          return false
        } : undefined}
      />
    </div>
  )
}

const CODE_UPDATE_DEBOUNCE_MS = 200

function CodeEditor({ block, onUpdate, syntaxHighlighting, onRunCodeBlock }: BlockEditorProps) {
  const activeActions = useActiveBlockActions()
  const d = block.data as CodeBlockData
  const [cliArgs, setCliArgs] = useState("")
  const [running, setRunning] = useState(false)
  const [copied, setCopied] = useState(false)
  const [, copy] = useCopyToClipboard()
  const [localCode, setLocalCode] = useState(d.code)
  const emittedCodeRef = useRef(d.code)
  const codeUpdateTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const flushCodeUpdate = () => {
    if (!codeUpdateTimerRef.current) return
    clearTimeout(codeUpdateTimerRef.current)
    codeUpdateTimerRef.current = null
    onUpdate(block.id, { code: emittedCodeRef.current })
  }
  const flushCodeUpdateRef = useRef(flushCodeUpdate)
  flushCodeUpdateRef.current = flushCodeUpdate

  useEffect(() => {
    if (d.code !== emittedCodeRef.current) {
      emittedCodeRef.current = d.code
      setLocalCode(d.code)
      if (codeUpdateTimerRef.current) {
        clearTimeout(codeUpdateTimerRef.current)
        codeUpdateTimerRef.current = null
      }
    }
  }, [d.code])

  useEffect(() => {
    return () => {
      flushCodeUpdateRef.current()
    }
  }, [])

  const handleCodeChange = (code: string) => {
    setLocalCode(code)
    emittedCodeRef.current = code
    if (codeUpdateTimerRef.current) clearTimeout(codeUpdateTimerRef.current)
    codeUpdateTimerRef.current = setTimeout(() => {
      codeUpdateTimerRef.current = null
      onUpdate(block.id, { code })
    }, CODE_UPDATE_DEBOUNCE_MS)
  }

  const handleCopy = async () => {
    const ok = await copy(localCode)
    if (!ok) return
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }
  // Prism.highlight is O(code) and runs synchronously on every re-render of
  // the code editor (route-wide re-renders happen constantly while the user
  // types elsewhere). Cache the last result keyed by code + language so those
  // re-renders don't re-tokenize identical code.
  const highlightCacheRef = useRef<{ language: string; code: string; html: string } | null>(null)
  const highlight = (code: string) => {
    if (!syntaxHighlighting) return code
    const cached = highlightCacheRef.current
    if (cached && cached.language === d.language && cached.code === code) return cached.html
    // Unknown languages (e.g. "plaintext" run output) render verbatim instead
    // of being mis-highlighted as JavaScript.
    const lang = Prism.languages[d.language]
    if (!lang) {
      highlightCacheRef.current = { language: d.language, code, html: code }
      return code
    }
    const html = Prism.highlight(code, lang, d.language)
    highlightCacheRef.current = { language: d.language, code, html }
    return html
  }

  const runner = getRunner(d.language || "python")
  const isDesktopEnv = isDesktop()
  const canRun = isDesktopEnv && runner !== null && localCode.trim().length > 0
  const commandPreview = previewCommand(d.language || "python", slugifyFileName(block.name ?? "code"))

  const handleRun = async () => {
    if (!onRunCodeBlock || !localCode.trim()) return
    setRunning(true)
    try {
      await onRunCodeBlock(block.id, localCode, d.language || "python", cliArgs)
    } catch {}
    setRunning(false)
  }

  return (
    <div className="space-y-2 w-full min-w-0">
      <BlockSettings>
        <SettingsSection title="Appearance">
          <SettingsRow label="Background">
            <ColorPicker
              value={d.backgroundColor || ""}
              onChange={(v) => onUpdate(block.id, { backgroundColor: v || undefined })}
            />
          </SettingsRow>
        </SettingsSection>
      </BlockSettings>
      {(canRun || (isDesktopEnv && !runner)) && (
        <div className="flex items-center gap-2 flex-wrap">
          {canRun && (
            <>
              <Button
                variant={running ? "secondary" : "default"}
                size="xs"
                onClick={handleRun}
                disabled={running}
                className="gap-1 shrink-0"
              >
                {running ? <SpinnerGapIcon className="size-3 animate-spin" /> : <PlayIcon weight="regular" className="size-3" />}
                {running ? "Running" : "Run"}
              </Button>
              <div className="flex items-center gap-1 text-xs text-muted-foreground">
                <span className="font-mono text-[11px] text-muted-foreground/60">{commandPreview ?? ""}</span>
                <InputBorderless
                  value={cliArgs}
                  onChange={(e) => setCliArgs(e.target.value)}
                  placeholder="args"
                  className="w-28 h-7 text-xs font-mono"
                  onKeyDown={(e) => { if (e.key === "Enter") handleRun() }}
                />
              </div>
            </>
          )}
          {isDesktopEnv && !runner && (
            <span className="text-[11px] text-muted-foreground/60">Not executable</span>
          )}
        </div>
      )}
      <BlockAiRegister
        targets={[{
          id: "code",
          label: "Code",
          kind: "text",
          props: {
            text: d.code,
            onResult: (newCode) => onUpdate(block.id, { code: newCode }),
            context: "code",
          },
        }]}
      />
      <div
        className="w-full min-h-[100px] rounded-lg bg-muted/40 dark:bg-muted/20 overflow-hidden relative group"
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey || e.shiftKey) && e.key === "Enter") {
            e.preventDefault()
            flushCodeUpdate()
            activeActions?.createNextBlock("paragraph")
          }
        }}
      >
        <div className="absolute top-2 right-2 z-10 flex items-center gap-1 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity">
          <Select value={d.language || "python"} onValueChange={(value) => onUpdate(block.id, { language: value ?? "python" })}>
            <SelectTrigger size="sm" className="h-6 px-2 text-[11px] font-mono bg-background/80 hover:bg-background border border-border/50 shadow-xs text-muted-foreground hover:text-foreground">
              <SelectValue placeholder="Language" />
            </SelectTrigger>
            <SelectContent align="end">
              <SelectGroup>
                <SelectItem value="python">Python</SelectItem>
                <SelectItem value="javascript">JavaScript</SelectItem>
                <SelectItem value="typescript">TypeScript</SelectItem>
                <SelectItem value="java">Java</SelectItem>
                <SelectItem value="cpp">C++</SelectItem>
                <SelectItem value="c">C</SelectItem>
                <SelectItem value="csharp">C#</SelectItem>
                <SelectItem value="go">Go</SelectItem>
                <SelectItem value="rust">Rust</SelectItem>
                <SelectItem value="bash">Bash</SelectItem>
                <SelectItem value="sql">SQL</SelectItem>
                <SelectItem value="html">HTML</SelectItem>
                <SelectItem value="css">CSS</SelectItem>
                <SelectItem value="json">JSON</SelectItem>
                <SelectItem value="yaml">YAML</SelectItem>
                <SelectItem value="markdown">Markdown</SelectItem>
              </SelectGroup>
            </SelectContent>
          </Select>
          <button type="button"
            onClick={handleCopy}
            aria-label={copied ? "Copied" : "Copy code"}
            className="size-6 flex items-center justify-center rounded-md bg-background/80 hover:bg-background border border-border/50 shadow-xs text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
          >
            {copied ? <CheckIcon className="size-3.5 text-green-500" /> : <CopyIcon className="size-3.5" />}
          </button>
        </div>
        <Editor
          value={localCode}
          onValueChange={handleCodeChange}
          onBlur={flushCodeUpdate}
          highlight={highlight}
          padding={12}
          className="font-mono text-sm md:text-[13px] md:leading-relaxed w-full"
          textareaClassName="outline-none ring-0 focus:outline-none focus:ring-0 border-0 w-full"
          style={{ minHeight: "100px", width: "100%" }}
        />
      </div>
    </div>
  )
}

function AlignmentPicker({ value, onChange, disabled }: { value?: Alignment; onChange: (v: Alignment) => void; disabled?: boolean }) {
  const options: { value: Alignment; icon: typeof TextAlignLeftIcon; label: string }[] = [
    { value: "left", icon: TextAlignLeftIcon, label: "Left" },
    { value: "center", icon: TextAlignCenterIcon, label: "Center" },
    { value: "right", icon: TextAlignRightIcon, label: "Right" },
  ]
  return (
    <div className="flex gap-1">
      {options.map((opt) => (
        <button type="button"
          key={opt.value}
          disabled={disabled}
          onClick={() => onChange(opt.value)}
          className={cn(
            "flex items-center justify-center w-8 h-8 rounded-md border transition-all cursor-pointer",
            disabled && "opacity-50 cursor-not-allowed",
            !disabled && "hover:border-muted-foreground/30",
            (value || "left") === opt.value
              ? "border-primary bg-primary/5 ring-1 ring-primary"
              : "border-border"
          )}
        >
           <opt.icon className="size-4" />
        </button>
      ))}
    </div>
  )
}

function ImageEditor({ block, onUpdate, onNameChange }: BlockEditorProps) {
  const activeActions = useActiveBlockActions()
  const d = block.data as ImageBlockData
  const [fileError, setFileError] = useState<string | null>(null)
  const [isDragOver, setIsDragOver] = useState(false)
  const [ocrLoading, setOcrLoading] = useState(false)
  const [isCropping, setIsCropping] = useState(false)
  const upload = useUploadStore((s) => s.uploads[block.id])
  const [pendingCrop, setPendingCrop] = useState<Crop>()
  const [cropAspect, setCropAspect] = useState<number | undefined>(undefined)
  const imgRef = useRef<HTMLImageElement>(null)
  const auth = useAuth()
  const isAuthenticated = Boolean(auth?.user && auth.user.plan !== "anonymous")

  const canCrop = Boolean(d.file || d.imageUrl) && isCropSupported(d.file?.type ?? d.contentType, d.imageUrl)

  const ASPECT_PRESETS: { label: string; value: number | undefined }[] = [
    { label: "Freeform", value: undefined },
    { label: "1:1", value: 1 },
    { label: "4:3", value: 4 / 3 },
    { label: "16:9", value: 16 / 9 },
    { label: "3:2", value: 3 / 2 },
    { label: "5:4", value: 5 / 4 },
  ]

  function toFractionalCrop(pixelCrop: Crop): { x: number; y: number; width: number; height: number } | undefined {
    if (!imgRef.current) return
    const rect = imgRef.current.getBoundingClientRect()
    return {
      x: pixelCrop.x / rect.width,
      y: pixelCrop.y / rect.height,
      width: pixelCrop.width / rect.width,
      height: pixelCrop.height / rect.height,
    }
  }

  function startCrop() {
    setPendingCrop(undefined)
    setIsCropping(true)
  }

  function applyCrop() {
    if (pendingCrop) {
      const frac = toFractionalCrop(pendingCrop)
      if (frac) {
        onUpdate(block.id, { crop: frac })
      }
    }
    setIsCropping(false)
    setPendingCrop(undefined)
  }

  function cancelCrop() {
    setIsCropping(false)
    setPendingCrop(undefined)
  }

  function removeCrop() {
    onUpdate(block.id, { crop: undefined })
  }

  const uploadMutation = useDraftImageUpload()

  const processFile = async (f: File) => {
    try {
      await assertImageDecodable(f)
    } catch (err) {
      const msg = err instanceof Error ? err.message : "This image couldn't be opened in your browser."
      toast.error(msg)
      setFileError(msg)
      return
    }
    const file = f
    const previousPreview = d.preview
    const { preview, naturalWidth, naturalHeight } = await createImagePreview(file)
    onUpdate(block.id, { file, preview, naturalWidth, naturalHeight })
    releasePreviewUrl(previousPreview)

    const { enrichImageBlock } = await import("@/lib/ocr")
    enrichImageBlock(file, isAuthenticated).then((meta) => {
      if (meta.description || meta.ocrText) {
        onUpdate(block.id, meta)
      }
    }).catch((err) => {
      logger.warn("[block-editor] enrichImageBlock failed", { error: err instanceof Error ? err.message : String(err) })
      captureSentryException(err instanceof Error ? err : new Error(String(err)), { context: "enrichImageBlock" })
    })

    try {
      const s = useDraftStore.getState()
      await uploadMutation.mutateAsync({ blockId: block.id, file, draftId: s.draftId })
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to upload image"
      toast.error(msg)
      captureSentryException(err instanceof Error ? err : new Error(String(err)), { context: "imageUpload" })
    }
  }

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]
    if (!f) return
    const error = validateImageFile(f)
    if (error) {
      setFileError(error)
      return
    }
    setFileError(null)
    processFile(f)
    if (onNameChange && (!block.name || block.name === getDefaultBlockName("image"))) {
      const name = f.name.replace(/\.[^.]+$/, "")
      onNameChange(block.id, name)
    }
  }

  const handleRetryOcr = async () => {
    if (!d.file || ocrLoading) return
    setOcrLoading(true)
    try {
      const { enrichImageBlock } = await import("@/lib/ocr")
      const meta = await enrichImageBlock(d.file, isAuthenticated)
      if (meta.ocrText) {
        onUpdate(block.id, meta)
      }
    } catch (err) {
      logger.warn("[block-editor] retry OCR failed", { error: err instanceof Error ? err.message : String(err) })
      captureSentryException(err instanceof Error ? err : new Error(String(err)), { context: "retryOcr" })
    }
    setOcrLoading(false)
  }

  // Image is shown from preview (local blob) or directly from remote URL.
  // No re-fetch needed — at compile time, resolveImageFile fetches from imageUrl.

  const handleDragOver = (e: React.DragEvent) => {
    if (e.dataTransfer.types.includes("Files")) {
      e.preventDefault()
      e.dataTransfer.dropEffect = "copy"
      setIsDragOver(true)
    }
  }

  const handleDragLeave = (e: React.DragEvent) => {
    if (e.currentTarget.contains(e.relatedTarget as Node)) return
    setIsDragOver(false)
  }

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault()
    setIsDragOver(false)
    const f = e.dataTransfer.files?.[0]
    if (!f) return
    const error = validateImageFile(f)
    if (error) {
      setFileError(error)
      return
    }
    setFileError(null)
    processFile(f)
  }

  const retryUpload = async () => {
    if (!d.file || uploadMutation.isPending) return
    try {
      const s = useDraftStore.getState()
      await uploadMutation.mutateAsync({ blockId: block.id, file: d.file, draftId: s.draftId })
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to upload image"
      toast.error(msg)
      captureSentryException(err instanceof Error ? err : new Error(String(err)), { context: "imageUpload" })
    }
  }

  const renderUploadOverlay = () => {
    if (!upload) return null
    if (upload.status === "error") {
      return (
        <div className="absolute inset-0 flex items-center justify-center rounded-lg bg-background/70 z-10">
          <div className="flex flex-col items-center gap-2 px-4 text-center">
            <WarningCircleIcon className="size-5 text-destructive" />
            <span className="text-xs font-medium text-foreground/70">Upload failed</span>
            {upload.error && (
              <span className="text-[11px] text-muted-foreground line-clamp-2 max-w-[240px]">{upload.error}</span>
            )}
            {d.file && (
              <Button
                variant="outline"
                size="xs"
                onClick={retryUpload}
                disabled={uploadMutation.isPending}
                className="gap-1"
              >
                {uploadMutation.isPending ? (
                  <SpinnerGapIcon className="size-3.5 animate-spin" />
                ) : (
                  <ArrowClockwiseIcon className="size-3.5" />
                )}
                Retry
              </Button>
            )}
          </div>
        </div>
      )
    }
    if (upload.status === "compressing" || upload.status === "uploading" || upload.status === "pending") {
      return (
        <div className="absolute inset-0 flex items-center justify-center rounded-lg bg-background/70 z-10">
          <div className="flex flex-col items-center gap-2">
            {upload.status === "compressing" ? (
              <>
                <SpinnerGapIcon className="size-5 animate-spin text-foreground/70" />
                <span className="text-xs font-medium text-foreground/70">Compressing...</span>
              </>
            ) : (
              <>
                <SpinnerGapIcon className="size-5 animate-spin text-foreground/70" />
                <span className="text-xs font-medium text-foreground/70">Uploading {upload.progress}%</span>
                <div className="w-28 h-1 rounded-full bg-foreground/10 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-foreground/60 transition-all duration-300 ease-out"
                    style={{ width: `${upload.progress}%` }}
                  />
                </div>
              </>
            )}
          </div>
        </div>
      )
    }
    return null
  }

  return (
    <div className="space-y-2 w-full min-w-0">
      <BlockSettings>
        <SettingsSection title="Appearance">
          <SettingsRow label="Label">
            <InputBorderless value={d.label || ""} onChange={(e) => onUpdate(block.id, { label: e.target.value })} placeholder="fig:my-image" className="w-36 text-xs font-mono" />
          </SettingsRow>
          <SettingsRow label="Align">
            <AlignmentPicker value={d.caption ? "center" : d.alignment} disabled={!!d.caption} onChange={(v) => onUpdate(block.id, { alignment: v })} />
          </SettingsRow>
          {d.caption && <p className="text-[10px] text-muted-foreground -mt-1">Not available when captioned (figure centres in PDF)</p>}
          <SettingsRow label="Width">
            <Slider value={parseInt(d.width || "100")} onValueChange={(v) => onUpdate(block.id, { width: `${v}%` })} aria-label="Image width" className="w-32" />
          </SettingsRow>
          <SettingsRow label="Rounded">
            <Slider
              value={d.borderRadius ?? 0}
              onValueChange={(v) => onUpdate(block.id, { borderRadius: v })}
              min={0}
              max={20}
              step={1}
              suffix=" pt"
              className="w-32"
            />
          </SettingsRow>
          <SettingsRow label="Border">
            <ColorPicker
              value={d.borderColor || ""}
              onChange={(v) => onUpdate(block.id, { borderColor: v || undefined })}
            />
            {d.borderColor && (
              <InputBorderless
                type="number"
                min={0.5}
                max={10}
                step={0.5}
                value={d.borderWidth ?? 1}
                onChange={(e) => onUpdate(block.id, { borderWidth: parseFloat(e.target.value) || 1 })}
                aria-label="Border width"
                className="w-14 h-7 text-xs"
              />
            )}
          </SettingsRow>
        </SettingsSection>
      </BlockSettings>
      <div
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
          >
            {d.preview || d.imageUrl ? (
              <div className={cn("relative", isDragOver && "opacity-70")}>
                {isCropping ? (
                  <div className="relative rounded-lg overflow-hidden">
                    <ReactCrop crop={pendingCrop} onChange={(c) => setPendingCrop(c)} aspect={cropAspect}>
                      <img
                        ref={imgRef}
                        src={d.preview || d.imageUrl}
                        alt="preview"
                        style={{ maxHeight: '12rem', width: '100%', display: 'block' }}
                        onLoad={() => {
                          if (d.crop && !pendingCrop && imgRef.current) {
                            const rect = imgRef.current.getBoundingClientRect()
                            setPendingCrop({
                              unit: "px",
                              x: d.crop.x * rect.width,
                              y: d.crop.y * rect.height,
                              width: d.crop.width * rect.width,
                              height: d.crop.height * rect.height,
                            })
                          }
                        }}
                      />
                    </ReactCrop>
                    {renderUploadOverlay()}
                  </div>
                ) : (
                  <div className="relative rounded-lg overflow-hidden max-h-48">
                    <div className={cn("flex items-center justify-center w-full h-full", d.crop && "block")}>
                      <img
                        ref={imgRef}
                        src={d.preview || d.imageUrl}
                        alt="preview"
                        style={d.crop ? {
                          width: `${100 / d.crop.width}%`,
                          maxWidth: "none",
                          display: "block",
                          marginLeft: `${-(d.crop.x / d.crop.width) * 100}%`,
                          marginTop: `${-(d.crop.y / d.crop.height) * 100}%`,
                        } : {
                          maxHeight: '12rem',
                          width: '100%',
                          objectFit: 'contain',
                        }}
                        onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = "none"; (e.currentTarget.parentElement?.querySelector(".img-fallback") as HTMLElement)?.classList.remove("hidden") }}
                      />
                    </div>
                    <div className="hidden img-fallback flex items-center justify-center h-32 rounded-lg border border-dashed text-sm text-muted-foreground">Image failed to load</div>
                    {renderUploadOverlay()}
                    {isDragOver && (
                      <div className="absolute inset-0 flex items-center justify-center rounded-lg bg-background/60 z-10">
                        <span className="text-sm font-medium">Drop to replace</span>
                      </div>
                    )}
                  </div>
                )}
                <div className="absolute top-1 right-1 flex gap-1">
                  {canCrop && !isCropping && (
                    <Button variant="ghost" size="icon-xs" onClick={startCrop} aria-label="Crop image">
                      <Icon icon="lucide:crop" className="size-3.5" />
                    </Button>
                  )}
                  {d.crop && !isCropping && (
                    <Button variant="ghost" size="icon-xs" onClick={removeCrop} aria-label="Remove crop">
                      <Icon icon="lucide:undo" className="size-3.5" />
                    </Button>
                  )}
                  <Button variant="ghost" size="icon-xs" onClick={() => onUpdate(block.id, { file: null, preview: "", imageUrl: undefined, crop: undefined })} aria-label="Remove image"><XIcon weight="regular" /></Button>
                </div>
              </div>
            ) : (
              <>
                <label className={cn(
                  "flex flex-col items-center justify-center h-32 rounded-lg border border-dashed cursor-pointer hover:bg-muted/50 transition-colors",
                  fileError && "border-destructive",
                  isDragOver && "border-primary bg-muted/50"
                )}>
                  <span className="text-sm text-muted-foreground">Click or drag to upload</span>
                  <input type="file" accept="image/*" className="hidden" onChange={handleFileSelect} />
                </label>
                <FieldError message={fileError} />
              </>
            )}
      </div>
      {isCropping && (
        <div className="flex flex-col gap-2">
          <div className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground shrink-0">Aspect:</span>
            <div className="flex flex-wrap gap-1">
              {ASPECT_PRESETS.map((p) => (
                <Button
                  key={p.label}
                  variant={cropAspect === p.value ? "default" : "ghost"}
                  size="sm"
                  onClick={() => setCropAspect(p.value)}
                >
                  {p.label}
                </Button>
              ))}
            </div>
          </div>
          <div className="flex gap-2">
            <Button size="sm" onClick={applyCrop} className="gap-1">
              <CheckIcon weight="bold" className="size-3.5" />
              Apply Crop
            </Button>
            <Button variant="ghost" size="sm" onClick={cancelCrop}>
              Cancel
            </Button>
          </div>
        </div>
      )}
      <InputBorderless
        value={d.caption}
        onChange={(e) => onUpdate(block.id, { caption: e.target.value })}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault()
            activeActions?.createNextBlock("paragraph")
          }
        }}
        placeholder="Image caption"
        aria-label="Image caption"
        className={cn(GHOST_INPUT_CLASS, "text-sm text-muted-foreground w-full")}
      />
      <DescriptionSection
        ocrText={d.ocrText || ""}
        hasFile={!!d.file}
        ocrLoading={ocrLoading}
        onRetry={handleRetryOcr}
      />
    </div>
  )
}

function DescriptionSection({
  ocrText,
  hasFile,
  ocrLoading,
  onRetry,
}: {
  ocrText: string
  hasFile: boolean
  ocrLoading: boolean
  onRetry: () => void
}) {
  const [open, setOpen] = useState(false)

  return (
    <div className="group/field flex w-full flex-col gap-2 data-[invalid=true]:text-destructive">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
      >
        <CaretDownIcon className={cn("size-3.5 transition-transform", open ? "rotate-0" : "-rotate-90")} />
        Description
        {ocrText && <span className="text-[11px] px-1.5 py-0.5 rounded-full bg-cyan-100 dark:bg-cyan-950 text-cyan-800 dark:text-cyan-200 font-medium">{ocrText.length} chars</span>}
      </button>
      {open && (
        <div className="flex flex-col gap-2 pl-5">
          {hasFile && (
            <Button variant="outline" size="xs" onClick={onRetry} disabled={ocrLoading} className="self-start text-muted-foreground">
              {ocrLoading ? <SpinnerGapIcon className="size-3 animate-spin" data-icon="inline-start" /> : <ArrowClockwiseIcon className="size-3" data-icon="inline-start" />}
              {ocrLoading ? "Analyzing..." : "Re-analyze"}
            </Button>
          )}
          <div className="prose prose-sm dark:prose-invert max-w-none p-3 rounded-lg bg-muted/30 min-h-[60px]">
            <ReactMarkdown remarkPlugins={[remarkGfm]}>{ocrText || "*No description yet*"}</ReactMarkdown>
          </div>
        </div>
      )}
    </div>
  )
}

function ProblemEditor({ block, onUpdate }: BlockEditorProps) {
  const d = block.data as ProblemBlockData
  const [numError, setNumError] = useState<string | null>(null)
  const [solutionOpen, setSolutionOpen] = useState(Boolean(d.solution?.trim()))
  const boxed = (d.variant || "standard") === "boxed"

  return (
    <div className="space-y-1 w-full min-w-0">
      <BlockSettings>
        <SettingsSection title="Style">
          <VariantPicker
            value={d.variant || "standard"}
            onChange={(v) => onUpdate(block.id, { variant: v })}
            options={[
              { value: "standard", label: "Standard", preview: <div className="flex flex-col gap-px w-full text-left"><div className="text-[10px] font-bold leading-tight">Problem 1</div><div className="text-[8px] text-muted-foreground leading-tight">question</div><div className="text-[8px] text-muted-foreground italic leading-tight">solution</div></div> },
              { value: "compact", label: "Compact", preview: <div className="flex flex-col w-full text-left"><div className="text-[8px] leading-tight"><span className="font-bold">Problem 1</span><span className="text-muted-foreground"> question</span></div><div className="text-[7px] text-muted-foreground italic leading-tight">solution</div></div> },
              { value: "boxed", label: "Boxed", preview: <div className="flex flex-col border border-border rounded-sm w-full text-left"><div className="px-1.5 py-1"><div className="flex flex-col gap-px"><div className="text-[10px] font-bold leading-tight">Problem 1</div><div className="text-[8px] text-muted-foreground leading-tight">question</div></div></div></div> },
            ]}
          />
        </SettingsSection>
        <SettingsSection title="Numbering">
          <SettingsRow label="Problem #">
            <InputBorderless
              type="number"
              min={1}
              value={d.number}
              onChange={(e) => {
                const v = parseInt(e.target.value)
                if (isNaN(v) || v < 1) setNumError("Must be a positive number")
                else setNumError(null)
                onUpdate(block.id, { number: v || 1 })
              }}
              className={cn("h-8 w-20", numError && "border-destructive")}
            />
          </SettingsRow>
          <FieldError message={numError} />
        </SettingsSection>
        <SettingsSection title="Appearance">
          <SettingsRow label="Font">
            <FontFamilyPicker value={d.fontFamily} onChange={(v) => onUpdate(block.id, { fontFamily: v })} />
          </SettingsRow>
        </SettingsSection>
      </BlockSettings>
      <div className={cn("space-y-1.5 transition-all w-full min-w-0", boxed ? "rounded-xl border bg-card/60 p-3 shadow-xs" : "py-1")}>
        <div className="flex items-center gap-2">
          <p className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/10 text-amber-700 dark:text-amber-300 font-mono font-semibold text-xs border border-amber-500/20">
            Problem {d.number ?? 1}
          </p>
          <button
            type="button"
            onClick={() => setSolutionOpen((o) => !o)}
            className="text-[11px] text-muted-foreground hover:text-foreground font-medium transition-colors cursor-pointer ml-auto"
          >
            {solutionOpen ? "▾ Hide Solution" : "▸ Show Solution"}
          </button>
        </div>
        <MarkdownEditor
          value={d.question}
          onChange={(v) => onUpdate(block.id, { question: v })}
          placeholder="State the problem / question..."
          style={fontStyle(d.fontFamily)}
          variant="inline"
          minHeight="40px"
        />
        {solutionOpen && (
          <div className="pl-3 border-l-2 border-amber-500/30 dark:border-amber-500/20 mt-2 space-y-1">
            <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">Solution</p>
            <MarkdownEditor
              value={d.solution}
              onChange={(v) => onUpdate(block.id, { solution: v })}
              placeholder="Write the step-by-step solution..."
              style={fontStyle(d.fontFamily)}
              variant="inline"
              minHeight="40px"
            />
          </div>
        )}
      </div>
    </div>
  )
}

function TocEditor({ block, onUpdate }: BlockEditorProps) {
  const d = block.data as TocBlockData
  const activeActions = useActiveBlockActions()
  return (
    <div className="space-y-1 w-full min-w-0">
      <BlockSettings>
        <SettingsSection title="Info">
          <p className="text-xs text-muted-foreground">The table of contents is auto-generated from section headings.</p>
        </SettingsSection>
      </BlockSettings>
      <InputBorderless
        value={d.title}
        onChange={(e) => onUpdate(block.id, { title: e.target.value })}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault()
            activeActions?.createNextBlock("paragraph")
          }
        }}
        placeholder="Table of Contents"
        aria-label="Table of contents title"
        className={cn(GHOST_INPUT_CLASS, "text-lg font-semibold tracking-tight w-full")}
      />
    </div>
  )
}

function AppendixEditor({ block, onUpdate }: BlockEditorProps) {
  const d = block.data as AppendixBlockData
  const activeActions = useActiveBlockActions()
  return (
    <div className="space-y-1 w-full min-w-0">
      <BlockSettings>
        <SettingsSection title="Appearance">
          <SettingsRow label="Font">
            <FontFamilyPicker value={d.fontFamily} onChange={(v) => onUpdate(block.id, { fontFamily: v })} />
          </SettingsRow>
        </SettingsSection>
      </BlockSettings>
      <BlockAiRegister
        targets={[{
          id: "content",
          label: "Appendix",
          kind: "text",
          props: {
            text: d.content,
            onResult: (newText) => onUpdate(block.id, { content: newText }),
          },
        }]}
      />
      <InputBorderless
        value={d.title}
        onChange={(e) => onUpdate(block.id, { title: e.target.value })}
        placeholder="Appendix title"
        aria-label="Appendix title"
        className={cn(GHOST_INPUT_CLASS, "text-xl md:text-2xl font-semibold tracking-tight w-full")}
        style={fontStyle(d.fontFamily)}
      />
      <MarkdownEditor
        value={d.content}
        onChange={(v) => onUpdate(block.id, { content: v })}
        placeholder="Appendix content..."
        style={fontStyle(d.fontFamily)}
        variant="inline"
        minHeight="72px"
        onSubmitAtEnd={activeActions ? () => { activeActions.createNextBlock(); return true } : undefined}
        onDeleteEmpty={activeActions ? () => { activeActions.removeCurrentBlock(); return true } : undefined}
      />
    </div>
  )
}

function TableEditor({ block, onUpdate }: BlockEditorProps) {
  const activeActions = useActiveBlockActions()
  const d = block.data as TableBlockData
  const headers = d.headers || []
  const rows = d.rows || []
  const numCols = Math.max(headers.length, 1)
  const hasTableData = headers.some((h) => h.trim()) || rows.some((r) => r.some((c) => c.trim()))

  const setCell = (ri: number, ci: number, value: string) => {
    if (ri === 0) {
      const h = [...headers]
      h[ci] = value
      onUpdate(block.id, { headers: h })
    } else {
      const r = rows.map((row) => [...row])
      r[ri - 1][ci] = value
      onUpdate(block.id, { rows: r })
    }
  }

  const addCol = () => {
    onUpdate(block.id, { headers: [...headers, ""] })
  }

  const removeCol = (ci: number) => {
    onUpdate(block.id, {
      headers: headers.filter((_, i) => i !== ci),
      rows: rows.map((r) => r.filter((_, i) => i !== ci)),
    })
  }

  const addRow = () => {
    onUpdate(block.id, { rows: [...rows, Array.from({ length: numCols }, () => "")] })
  }

  const removeRow = (ri: number) => {
    onUpdate(block.id, { rows: rows.filter((_, i) => i !== ri) })
  }

  return (
    <div className="space-y-2 w-full min-w-0">
      <BlockSettings>
        <SettingsSection title="Style">
          <VariantPicker
            value={d.variant || "default"}
            onChange={(v) => onUpdate(block.id, { variant: v })}
            options={[
              { value: "default", label: "Default", preview: <div className="grid grid-cols-2 gap-0 w-full border border-border rounded-sm overflow-hidden"><div className="border-r border-b border-border bg-muted/30 h-2"></div><div className="border-b border-border bg-muted/30 h-2"></div><div className="border-r border-border bg-background h-2"></div><div className="bg-background h-2"></div></div> },
              { value: "minimal", label: "Minimal", preview: <div className="grid grid-cols-2 gap-1 w-full"><div className="bg-muted/30 h-2 rounded-sm"></div><div className="bg-muted/30 h-2 rounded-sm"></div><div className="bg-muted/30 h-2 rounded-sm"></div><div className="bg-muted/30 h-2 rounded-sm"></div></div> },
            ]}
          />
        </SettingsSection>
        <SettingsSection title="Table">
          <SettingsRow label="Header row">
            <Checkbox
              checked={d.showHeader !== false}
              onCheckedChange={(checked) => onUpdate(block.id, { showHeader: checked })}
              aria-label="Show header row"
            />
          </SettingsRow>
          <SettingsRow label="Caption">
            <InputBorderless value={d.caption} onChange={(e) => onUpdate(block.id, { caption: e.target.value })} placeholder="Table caption" className="w-40 text-xs" />
          </SettingsRow>
        </SettingsSection>
      </BlockSettings>
      <BlockAiRegister
        targets={[{
          id: "table",
          label: "Table",
          kind: "structured",
          props: {
            context: "table",
            text: serializeTableForAi({ headers, rows }),
            display: displayTable({ headers, rows }),
            hasData: hasTableData,
            current: { headers, rows },
            displayProposed: (data) => displayTable({
              headers: (data.headers ?? []) as string[],
              rows: (data.rows ?? []) as string[][],
            }),
            onApply: (data) => onUpdate(block.id, {
              headers: (data.headers ?? []) as string[],
              rows: (data.rows ?? []) as string[][],
            }),
          },
        }]}
      />
          <div className="overflow-x-auto w-full min-w-0">
            <div className="flex gap-1 items-start w-full">
              <div className="border rounded-lg flex-1 min-w-0 overflow-hidden w-full">
                <table className="w-full border-separate border-spacing-0">
                  {d.showHeader !== false && (
                    <thead>
                      <tr>
                        <th className="w-6 p-0 border-r border-b bg-muted/40" />
                        {Array.from({ length: numCols }).map((_, ci) => (
                          <th key={ci} className={cn("border-b p-1 font-normal relative pt-4 bg-muted/40", ci < numCols - 1 && "border-r")}>
                          <button type="button"
                            tabIndex={-1}
                            onClick={() => removeCol(ci)}
                            className="absolute top-0 left-1/2 -translate-x-1/2 text-xs text-muted-foreground hover:text-destructive leading-none"
                          >
                            ×
                          </button>
                            <Input
                              value={headers[ci] || ""}
                              onChange={(e) => setCell(0, ci, e.target.value)}
                              onKeyDown={(e) => {
                                if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                                  e.preventDefault()
                                  activeActions?.createNextBlock("paragraph")
                                }
                              }}
                              placeholder={`Col ${ci + 1}`}
                              className="h-7 text-xs font-bold border-0 bg-transparent shadow-none focus-visible:ring-0 px-1"
                            />
                          </th>
                        ))}
                      </tr>
                    </thead>
                  )}
                  <tbody>
                    {rows.length === 0 ? (
                      <tr>
                        <td colSpan={numCols + 1} className="p-4 text-center text-xs text-muted-foreground">
                          No rows yet. Click + to add a row.
                        </td>
                      </tr>
                    ) : rows.map((row, ri) => (
                      <tr key={ri} className="border-b last:border-b-0">
                        <td className="w-6 p-0 border-r relative">
                          <button type="button"
                            tabIndex={-1}
                            onClick={() => removeRow(ri)}
                            className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 text-xs text-muted-foreground hover:text-destructive leading-none"
                          >
                            ×
                          </button>
                        </td>
                        {Array.from({ length: numCols }).map((_, ci) => (
                          <td key={ci} className={cn("p-1", ci < numCols - 1 && "border-r")}>
                            <Input
                              value={row[ci] || ""}
                              onChange={(e) => setCell(ri + 1, ci, e.target.value)}
                              onKeyDown={(e) => {
                                if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                                  e.preventDefault()
                                  activeActions?.createNextBlock("paragraph")
                                } else if (e.key === "Enter" && ri === rows.length - 1 && ci === numCols - 1) {
                                  e.preventDefault()
                                  activeActions?.createNextBlock("paragraph")
                                } else if (e.key === "Tab" && !e.shiftKey && ri === rows.length - 1 && ci === numCols - 1) {
                                  e.preventDefault()
                                  addRow()
                                }
                              }}
                              placeholder=""
                              className="h-7 text-xs border-0 bg-transparent shadow-none focus-visible:ring-0 px-1"
                            />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <button type="button"
                onClick={addCol}
                className="mt-5 shrink-0 w-6 h-6 flex items-center justify-center text-xs text-muted-foreground hover:text-primary hover:bg-muted/50 rounded-full border border-border transition-colors"
              >
                +
              </button>
            </div>
            <div className="flex justify-center mt-1">
              <button type="button"
                onClick={addRow}
                className="w-6 h-6 flex items-center justify-center text-xs text-muted-foreground hover:text-primary hover:bg-muted/50 rounded-full border border-border transition-colors cursor-pointer"
              >
                +
              </button>
            </div>
      </div>
    </div>
  )
}

function HrEditor({ block, onUpdate }: BlockEditorProps) {
  const d = block.data as HrBlockData
  const variant = d.variant || "line"
  const activeActions = useActiveBlockActions()
  return (
    <div
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault()
          activeActions?.createNextBlock("paragraph")
        } else if (e.key === "Backspace" || e.key === "Delete") {
          e.preventDefault()
          activeActions?.removeCurrentBlock()
        }
      }}
      className="w-full min-w-0 py-1 cursor-pointer outline-none focus-visible:ring-1 focus-visible:ring-ring rounded-sm"
    >
      <BlockSettings>
        <SettingsSection title="Style">
          <VariantPicker
            value={variant}
            onChange={(v) => onUpdate(block.id, { variant: v })}
            options={[
              { value: "line", label: "Line", preview: <div className="w-full flex items-center justify-center"><div className="w-4/5 border-t border-muted-foreground/40"></div></div> },
              { value: "dashed", label: "Dashed", preview: <div className="w-full flex items-center justify-center"><div className="w-4/5 border-t-2 border-dashed border-muted-foreground/40"></div></div> },
              { value: "dotted", label: "Dotted", preview: <div className="w-full flex items-center justify-center"><div className="w-4/5 border-t-2 border-dotted border-muted-foreground/40"></div></div> },
              { value: "thick", label: "Thick", preview: <div className="w-full flex items-center justify-center"><div className="w-4/5 border-t-4 border-foreground/30"></div></div> },
              { value: "spacer", label: "Spacer", preview: <div className="flex flex-col items-center justify-center gap-1 w-full"><div className="w-3/5 border-t border-muted-foreground/20"></div><div className="w-3/5 border-t border-muted-foreground/20"></div></div> },
            ]}
          />
        </SettingsSection>
      </BlockSettings>
      <div aria-hidden="true" className="pointer-events-none w-full">
        {variant === "line" && <div className="my-3 h-px bg-muted-foreground/40 w-full" />}
        {(variant === "dashed" || variant === "dotted") && (
          <div
            className={cn(
              "my-3 h-[2px] border-t-2 border-muted-foreground/40 w-full",
              variant === "dashed" ? "border-dashed" : "border-dotted",
            )}
          />
        )}
        {variant === "thick" && <div className="my-3 h-1 bg-foreground/30 w-full" />}
        {variant === "spacer" && (
          <div className="my-3 flex flex-col gap-2 w-full">
            <div className="h-px bg-muted-foreground/20 w-full" />
            <div className="h-px bg-muted-foreground/20 w-full" />
          </div>
        )}
      </div>
    </div>
  )
}

const CALLOUT_VARIANTS: Record<string, { icon: typeof InfoIcon; face: string }> = {
  info: { icon: InfoIcon, face: "border-blue-500/30 bg-blue-500/[0.04]" },
  warning: { icon: WarningIcon, face: "border-amber-500/40 bg-amber-500/[0.05]" },
  tip: { icon: LightbulbIcon, face: "border-emerald-500/30 bg-emerald-500/[0.04]" },
  danger: { icon: XCircleIcon, face: "border-red-500/30 bg-red-500/[0.04]" },
  note: { icon: NotePencilIcon, face: "border-border bg-muted/30" },
}

function CalloutEditor({ block, onUpdate }: BlockEditorProps) {
  const d = block.data as CalloutBlockData
  const variant = CALLOUT_VARIANTS[d.variant || "info"] ?? CALLOUT_VARIANTS.info
  const Icon = variant.icon
  return (
    <div className="space-y-1 w-full min-w-0">
      <BlockSettings>
        <SettingsSection title="Style">
          <VariantPicker
            value={d.variant || "info"}
            onChange={(v) => onUpdate(block.id, { variant: v })}
            options={[
              { value: "info", label: "Info", preview: <div className="flex items-center justify-center h-full"><InfoIcon className="size-5 text-blue-500" /></div> },
              { value: "warning", label: "Warning", preview: <div className="flex items-center justify-center h-full"><WarningIcon className="size-5 text-amber-500" /></div> },
              { value: "tip", label: "Tip", preview: <div className="flex items-center justify-center h-full"><LightbulbIcon className="size-5 text-emerald-500" /></div> },
              { value: "danger", label: "Danger", preview: <div className="flex items-center justify-center h-full"><XCircleIcon className="size-5 text-red-500" /></div> },
              { value: "note", label: "Note", preview: <div className="flex items-center justify-center h-full"><NotePencilIcon className="size-5 text-muted-foreground" /></div> },
            ]}
          />
        </SettingsSection>
        <SettingsSection title="Appearance">
          <SettingsRow label="Font">
            <FontFamilyPicker value={d.fontFamily} onChange={(v) => onUpdate(block.id, { fontFamily: v })} />
          </SettingsRow>
        </SettingsSection>
      </BlockSettings>
      <BlockAiRegister
        targets={[{
          id: "content",
          label: "Callout",
          kind: "text",
          props: {
            text: d.content,
            onResult: (newText) => onUpdate(block.id, { content: newText }),
          },
        }]}
      />
      <div className={cn("flex gap-2.5 rounded-lg border p-3 w-full min-w-0", variant.face)}>
        <Icon className="mt-1 size-4 shrink-0" weight="fill" aria-hidden="true" />
        <div className="flex-1 min-w-0">
          <MarkdownEditor
            value={d.content}
            onChange={(v) => onUpdate(block.id, { content: v })}
            placeholder="Callout…"
            style={fontStyle(d.fontFamily)}
            variant="inline"
            minHeight="48px"
          />
        </div>
      </div>
    </div>
  )
}

function BlockquoteEditor({ block, onUpdate }: BlockEditorProps) {
  const d = block.data as BlockquoteBlockData
  const bordered = (d.variant || "bordered") === "bordered"
  return (
    <div className="space-y-1 w-full min-w-0">
      <BlockSettings>
        <SettingsSection title="Style">
          <VariantPicker
            value={d.variant || "bordered"}
            onChange={(v) => onUpdate(block.id, { variant: v })}
            options={[
              { value: "bordered", label: "Bordered", preview: <div className="flex items-center justify-center h-full"><div className="w-4/5 h-3/5 rounded border-l-2 border-foreground/40 bg-muted/20"></div></div> },
              { value: "minimal", label: "Minimal", preview: <div className="flex items-center justify-center h-full"><div className="w-4/5 h-3/5 rounded border border-muted-foreground/20 bg-muted/10"></div></div> },
            ]}
          />
        </SettingsSection>
        <SettingsSection title="Appearance">
          <SettingsRow label="Accent">
            <ColorPicker
              value={d.accentColor || ""}
              onChange={(v) => onUpdate(block.id, { accentColor: v || undefined })}
            />
          </SettingsRow>
          <SettingsRow label="Font">
            <FontFamilyPicker value={d.fontFamily} onChange={(v) => onUpdate(block.id, { fontFamily: v })} />
          </SettingsRow>
        </SettingsSection>
      </BlockSettings>
      <BlockAiRegister
        targets={[{
          id: "quote",
          label: "Quote",
          kind: "text",
          props: {
            text: d.quote,
            onResult: (newText) => onUpdate(block.id, { quote: newText }),
          },
        }]}
      />
      <div
        className={cn(
          "rounded-md py-0.5 w-full min-w-0",
          bordered && "border-l-2 pl-4",
          !bordered && "border px-3",
        )}
        style={d.accentColor ? { borderColor: d.accentColor } : undefined}
      >
        <MarkdownEditor
          value={d.quote}
          onChange={(v) => onUpdate(block.id, { quote: v })}
          placeholder="Quote…"
          style={fontStyle(d.fontFamily)}
          variant="inline"
          minHeight="56px"
        />
        <InputBorderless
          value={d.citation || ""}
          onChange={(e) => onUpdate(block.id, { citation: e.target.value })}
          placeholder="— Author, Source"
          aria-label="Citation"
          className="mt-1 h-auto border-none bg-transparent px-0 text-xs italic text-muted-foreground shadow-none focus-visible:ring-0 dark:bg-transparent w-full"
          style={fontStyle(d.fontFamily)}
        />
      </div>
    </div>
  )
}

function DefinitionEditor({ block, onUpdate }: BlockEditorProps) {
  const d = block.data as DefinitionBlockData
  const card = d.variant === "card"
  return (
    <div className="space-y-1 w-full min-w-0">
      <BlockSettings>
        <SettingsSection title="Style">
          <VariantPicker
            value={d.variant || "inline"}
            onChange={(v) => onUpdate(block.id, { variant: v })}
            options={[
              { value: "inline", label: "Inline", preview: <div className="flex items-center justify-center h-full"><span className="text-xs font-bold text-muted-foreground">T:</span><span className="text-[10px] text-muted-foreground ml-1">definition</span></div> },
              { value: "card", label: "Card", preview: <div className="flex flex-col items-center justify-center h-full gap-0.5"><div className="w-3/4 h-2 rounded bg-muted-foreground/30"></div><div className="w-full h-3 rounded border border-muted-foreground/20 bg-muted/10"></div></div> },
            ]}
          />
        </SettingsSection>
        <SettingsSection title="Appearance">
          {card && (
            <SettingsRow label="Background">
              <ColorPicker
                value={d.cardBackground || ""}
                onChange={(v) => onUpdate(block.id, { cardBackground: v || undefined })}
              />
            </SettingsRow>
          )}
          <SettingsRow label="Font">
            <FontFamilyPicker value={d.fontFamily} onChange={(v) => onUpdate(block.id, { fontFamily: v })} />
          </SettingsRow>
        </SettingsSection>
      </BlockSettings>
      <div
        className={cn("space-y-0.5 rounded-md py-0.5 w-full min-w-0", card && "border p-3")}
        style={card && d.cardBackground ? { backgroundColor: d.cardBackground } : undefined}
      >
        <InputBorderless
          value={d.term}
          onChange={(e) => onUpdate(block.id, { term: e.target.value })}
          placeholder="Term"
          aria-label="Term"
          className="h-auto border-none bg-transparent px-0 font-semibold shadow-none focus-visible:ring-0 dark:bg-transparent w-full"
          style={fontStyle(d.fontFamily)}
        />
        <MarkdownEditor
          value={d.definition}
          onChange={(v) => onUpdate(block.id, { definition: v })}
          placeholder="Definition…"
          style={fontStyle(d.fontFamily)}
          variant="inline"
          minHeight="48px"
        />
      </div>
    </div>
  )
}

function PageBreakEditor() {
  const activeActions = useActiveBlockActions()
  return (
    <div
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault()
          activeActions?.createNextBlock("paragraph")
        } else if (e.key === "Backspace" || e.key === "Delete") {
          e.preventDefault()
          activeActions?.removeCurrentBlock()
        }
      }}
      className="flex items-center gap-3 py-2 text-[11px] uppercase tracking-[0.16em] text-muted-foreground w-full min-w-0 cursor-pointer outline-none focus-visible:ring-1 focus-visible:ring-ring rounded-sm"
    >
      <span className="h-px flex-1 border-t border-dashed" />
      Page break
      <span className="h-px flex-1 border-t border-dashed" />
    </div>
  )
}

function MathEditor({ block, onUpdate }: BlockEditorProps) {
  const activeActions = useActiveBlockActions()
  const d = block.data as MathBlockData
  const { ref, inView } = useInView<HTMLDivElement>()
  const previewTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const compileSeqRef = useRef(0)
  const [pdfBytes, setPdfBytes] = useState<Uint8Array<ArrayBuffer> | null>(null)
  const [compileError, setCompileError] = useState<string | null>(null)

  useEffect(() => {
    if (previewTimerRef.current) clearTimeout(previewTimerRef.current)
    const seq = ++compileSeqRef.current
    setPdfBytes(null)
    setCompileError(null)
    if (!inView) return
    previewTimerRef.current = setTimeout(() => {
      if (!d.equation.trim()) return
      // Compiles are serialized globally on the shared WASM compiler instance
      // (compileCore's compile lock), so equation previews never race each
      // other or a document compile. Stale results (equation changed
      // mid-compile) are discarded via the seq guard.
      compileEquationPreview(d.equation, d.isBlock)
        .then((bytes) => {
          if (seq !== compileSeqRef.current) return
          setPdfBytes(bytes)
        })
        .catch((err) => {
          if (seq !== compileSeqRef.current) return
          setCompileError(err instanceof Error ? err.message : "Equation preview failed")
        })
    }, 600)
    return () => {
      // Invalidate the sequence so a queued compile that resolves after
      // unmount can never setState on the unmounted editor.
      compileSeqRef.current++
      if (previewTimerRef.current) clearTimeout(previewTimerRef.current)
    }
  }, [d.equation, d.isBlock, inView])

  return (
    <div ref={ref} className="space-y-2 w-full min-w-0">
      <BlockSettings>
        <SettingsSection title="Layout">
          <SettingsRow label="Mode">
            <select
              aria-label="Display mode"
              value={d.isBlock ? "block" : "inline"}
              onChange={(e) => onUpdate(block.id, { isBlock: e.target.value === "block" })}
              className="h-8 cursor-pointer rounded-lg border-none bg-muted shadow-none dark:bg-neutral-800/50 px-2 text-sm"
            >
              <option value="block">Block (centered)</option>
              <option value="inline">Inline</option>
            </select>
          </SettingsRow>
          <SettingsRow label="Caption">
            <InputBorderless
              value={d.caption}
              onChange={(e) => onUpdate(block.id, { caption: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault()
                  activeActions?.createNextBlock("paragraph")
                }
              }}
              placeholder="Equation caption (optional)"
              className="w-40 text-xs"
            />
          </SettingsRow>
        </SettingsSection>
      </BlockSettings>
      <BlockAiRegister
        targets={[{
          id: "math",
          label: "Math",
          kind: "math",
          props: {
            text: d.equation,
            onResult: (eq) => onUpdate(block.id, { equation: eq }),
          },
        }]}
      />
      <TextareaBorderless
        value={d.equation}
        onChange={(e) => onUpdate(block.id, { equation: e.target.value })}
        placeholder="x^2 + y^2 = z^2"
        className="min-h-[60px] font-mono text-sm w-full"
        onKeyDown={(e) => {
          handleTabKey(e)
          if ((e.metaKey || e.ctrlKey || e.shiftKey) && e.key === "Enter") {
            e.preventDefault()
            activeActions?.createNextBlock("paragraph")
          }
        }}
      />
      {compileError && <FieldError message={compileError} />}
      {d.equation.trim() && (
        <div className="w-full min-h-[60px] rounded-lg border bg-white overflow-hidden">
          <Suspense fallback={null}>
            <EquationPdfPreview pdfBytes={pdfBytes} width={500} />
          </Suspense>
        </div>
      )}
    </div>
  )
}

function MermaidEditor({ block, onUpdate }: BlockEditorProps) {
  const activeActions = useActiveBlockActions()
  const d = block.data as MermaidBlockData
  const { ref, inView } = useInView<HTMLDivElement>()
  const previewTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const renderSeqRef = useRef(0)
  const [svg, setSvg] = useState<string | null>(null)
  const [renderError, setRenderError] = useState<string | null>(null)
  const [rendering, setRendering] = useState(false)

  useEffect(() => {
    if (previewTimerRef.current) clearTimeout(previewTimerRef.current)
    const seq = ++renderSeqRef.current
    if (!inView) {
      setRendering(false)
      return
    }
    const source = d.source?.trim()
    setRenderError(null)
    if (!source) {
      setSvg(null)
      setRendering(false)
      return
    }
    // Keep the last good SVG on screen during the debounce so the preview
    // doesn't flash "Rendering…" on every keystroke; only clear it once a
    // new render actually fails (or the source becomes empty).
    setRendering(true)
    previewTimerRef.current = setTimeout(() => {
      renderMermaid(source, d.theme)
        .then((result) => {
          if (seq !== renderSeqRef.current) return
          setSvg(result.svg)
          setRenderError(null)
          setRendering(false)
        })
        .catch((err) => {
          if (seq !== renderSeqRef.current) return
          setSvg(null)
          setRenderError(err instanceof Error ? err.message : "Diagram render failed")
          setRendering(false)
        })
    }, 500)
    return () => {
      // Invalidate the sequence so a render that resolves after unmount or a
      // source change can never setState on the wrong editor state.
      renderSeqRef.current++
      if (previewTimerRef.current) clearTimeout(previewTimerRef.current)
    }
  }, [d.source, d.theme, inView])

  return (
    <div ref={ref} className="space-y-2 w-full min-w-0">
      <BlockSettings>
        <SettingsSection title="Theme">
          <select
            aria-label="Mermaid theme"
            value={d.theme || "default"}
            onChange={(e) => onUpdate(block.id, { theme: e.target.value as MermaidBlockData["theme"] })}
            className="h-8 cursor-pointer rounded-lg border-none bg-muted shadow-none dark:bg-neutral-800/50 px-2 text-sm"
          >
            <option value="default">Default</option>
            <option value="neutral">Neutral</option>
            <option value="forest">Forest</option>
            <option value="dark">Dark</option>
          </select>
        </SettingsSection>
        <SettingsSection title="Layout">
          <SettingsRow label="Width">
            <select
              aria-label="Mermaid width"
              value={d.width || "100%"}
              onChange={(e) => onUpdate(block.id, { width: e.target.value })}
              className="h-8 cursor-pointer rounded-lg border-none bg-muted shadow-none dark:bg-neutral-800/50 px-2 text-sm"
            >
              <option value="100%">Full width</option>
              <option value="85%">85%</option>
              <option value="70%">70%</option>
              <option value="50%">50%</option>
            </select>
          </SettingsRow>
          <SettingsRow label="Align">
            <AlignmentPicker value={d.alignment} onChange={(v) => onUpdate(block.id, { alignment: v })} />
          </SettingsRow>
          <SettingsRow label="Caption">
            <InputBorderless
              value={d.caption}
              onChange={(e) => onUpdate(block.id, { caption: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault()
                  activeActions?.createNextBlock("paragraph")
                }
              }}
              placeholder="Diagram caption (optional)"
              className="w-40 text-xs"
            />
          </SettingsRow>
        </SettingsSection>
      </BlockSettings>
      <BlockAiRegister
        targets={[{
          id: "mermaid",
          label: "Diagram",
          kind: "mermaid",
          props: {
            source: d.source ?? "",
            theme: d.theme,
            onResult: (src) => onUpdate(block.id, { source: src }),
          },
        }]}
      />
      <TextareaBorderless
        value={d.source ?? ""}
        onChange={(e) => onUpdate(block.id, { source: e.target.value })}
        placeholder={"flowchart LR\n  A[Start] --> B{Decision}\n  B -->|Yes| C[Continue]"}
        className="min-h-[140px] font-mono text-sm w-full"
        onKeyDown={(e) => {
          handleTabKey(e)
          if ((e.metaKey || e.ctrlKey || e.shiftKey) && e.key === "Enter") {
            e.preventDefault()
            activeActions?.createNextBlock("paragraph")
          }
        }}
        spellCheck={false}
      />
      <div className="w-full min-h-[80px] rounded-lg border bg-white overflow-hidden p-3 relative">
        {svg ? (
          <>
            <div className="svg-fit" dangerouslySetInnerHTML={{ __html: svg }} />
            {rendering && (
              <div className="absolute top-1 right-1 text-[10px] text-muted-foreground bg-background/80 rounded px-1.5 py-0.5">
                Rendering…
              </div>
            )}
          </>
        ) : (
          <div className="text-sm text-muted-foreground flex items-center justify-center min-h-[80px]">
            {rendering ? "Rendering…" : renderError ? <span className="text-destructive">{renderError}</span> : "Enter Mermaid source to preview"}
          </div>
        )}
      </div>
    </div>
  )
}

// Stroke input streams at pointer-move rate; document writes are coalesced to
// this trailing delay so a long stroke doesn't churn the undo stack or
// re-render the editor on every point.
const DRAWING_FLUSH_DELAY = 80

function DrawingEditor({ block, onUpdate }: BlockEditorProps) {
  const activeActions = useActiveBlockActions()
  const d = block.data as DrawingBlockData
  // Corrupt or legacy data may carry a non-array value; treat it as blank
  // rather than crashing (the renderer sanitizes at compile time).
  const strokes = useMemo(() => (Array.isArray(d.strokes) ? d.strokes : []) as Stroke[], [d.strokes])
  const drawRef = useRef<DrawHandle>(null)

  // The exact stroke array the canvas and the document currently agree on.
  // Draw echoes every change — including its own mount — back through
  // onChange with the same array reference, so reference equality tells us a
  // change originated from our side and must not be written back.
  const lastPushedRef = useRef<Stroke[] | null>(null)
  // Strokes waiting for the trailing flush, and its timer.
  const pendingRef = useRef<Stroke[] | null>(null)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // The flush reads these via refs because onUpdate is a fresh function on
  // every parent render; recreating the callbacks to track it would re-run
  // the unmount cleanup (and its trailing flush) on every render.
  const onUpdateRef = useRef(onUpdate)
  const blockIdRef = useRef(block.id)
  useEffect(() => {
    onUpdateRef.current = onUpdate
    blockIdRef.current = block.id
  })

  const flush = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
    const pending = pendingRef.current
    if (pending === null) return
    pendingRef.current = null
    lastPushedRef.current = pending
    onUpdateRef.current(blockIdRef.current, { strokes: pending })
  }, [])

  const handleChange = useCallback((next: Stroke[]) => {
    if (next === lastPushedRef.current) return
    pendingRef.current = next
    if (timerRef.current === null) {
      timerRef.current = setTimeout(() => flush(), DRAWING_FLUSH_DELAY)
    }
  }, [flush])

  // External writes (document undo/redo, version restore, agent edits) arrive
  // through data.strokes. Push them into the canvas — but not on mount, where
  // Draw already initialised from initialStrokes. This is a layout effect so
  // the mount guard is in place before Draw's own (passive) mount onChange
  // fires; otherwise every mount would write a spurious entry.
  useLayoutEffect(() => {
    if (lastPushedRef.current === null) {
      lastPushedRef.current = strokes
      // Stored strokes keep ids from earlier sessions, while drawesome's id
      // counter restarts at 1 on every page load. Seed it past the stored ids
      // so a fresh stroke cannot collide (ids are React keys inside Draw).
      advanceStrokeIdCounter(strokes)
      return
    }
    if (strokes === lastPushedRef.current) return
    // A genuine external restore: drop any pending local strokes so a stale
    // flush cannot fight the restore.
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
    pendingRef.current = null
    lastPushedRef.current = strokes
    drawRef.current?.setStrokes(strokes)
  }, [strokes])

  // Flush trailing strokes when the editor goes away so the last moments of
  // drawing are not lost. If the block was deleted, updateBlockData is a
  // no-op for unknown ids, so the write cannot resurrect it.
  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current)
        timerRef.current = null
      }
      const pending = pendingRef.current
      pendingRef.current = null
      if (pending !== null) {
        lastPushedRef.current = pending
        onUpdateRef.current(blockIdRef.current, { strokes: pending })
      }
    }
  }, [])

  const isMobile = useBreakpoint("mobile")

  return (
    <div
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault()
          activeActions?.createNextBlock("paragraph")
        }
      }}
      className="space-y-2 w-full min-w-0 outline-none"
    >
      {/* The board is 4:3, so the wrapper keeps that ratio at any width and
          the fixed-board surface fills it without letterboxing. The canvas
          is always white (theme pinned to light) because the PDF page it
          lands on is white too. The background is hex, not the "white"
          keyword: drawesome's cursor luminance check only understands hex
          colours, and a named colour would paint the brush cursor
          white-on-white (invisible on the canvas). The swipe-to-reveal
          block gesture must not hijack strokes: horizontal pointer
          movement on the canvas (or its toolbar) is drawing, not a
          swipe, so the wrapper opts out via the same data-no-swipe guard
          the drag handle uses. */}
      <div data-no-swipe className="w-full bg-white rounded-lg border overflow-hidden" style={{ aspectRatio: "4 / 3" }}>
        <Draw
          ref={drawRef}
          board={DRAWING_BOARD}
          background="#ffffff"
          theme="light"
          initialStrokes={strokes}
          onChange={handleChange}
          // Undo/redo live in the document's history, not drawesome's
          // internal stacks (its Ctrl+Z/Y would drift apart from the
          // document, and document-level restore would leave dead entries
          // in the canvas's own history). Hiding the controls and the
          // shortcuts makes the canvas a pure input surface.
          controls={{ undo: false, clear: false, minimize: false, custom: !isMobile }}
          shortcuts={false}
          // On phones the full bar is wider than the canvas and gets
          // clipped, so shed the fixed-position hover tooltips, fold size
          // and opacity into the per-tool popover, offer the short
          // palette, and drop the hex/spectrum picker.
          tooltips={!isMobile}
          settings={isMobile ? "tool" : "bar"}
          swatches={isMobile ? SWATCHES_COMPACT : undefined}
        />
      </div>
      <BlockSettings>
        <SettingsSection title="Appearance">
          <SettingsRow label="Width">
            <select
              aria-label="Drawing width"
              value={d.width || "100%"}
              onChange={(e) => onUpdate(block.id, { width: e.target.value })}
              className="h-8 rounded-lg border-none bg-muted shadow-none dark:bg-neutral-800/50 px-2 text-sm"
            >
              <option value="100%">Full width</option>
              <option value="85%">85%</option>
              <option value="70%">70%</option>
              <option value="50%">50%</option>
            </select>
          </SettingsRow>
          <SettingsRow label="Align">
            <AlignmentPicker value={d.alignment} onChange={(v) => onUpdate(block.id, { alignment: v })} />
          </SettingsRow>
        </SettingsSection>
        <SettingsSection title="Caption">
          <InputBorderless value={d.caption} onChange={(e) => onUpdate(block.id, { caption: e.target.value })} placeholder="Drawing caption (optional)" className="w-full" />
        </SettingsSection>
      </BlockSettings>
    </div>
  )
}

const defaultChartColors = [
  "#3B82F6",
  "#EF4444",
  "#22C55E",
  "#EAB308",
  "#A855F7",
  "#F97316",
  "#EC4899",
  "#14B8A6",
]

function QuietAddButton({ label, children, onClick, className }: { label: string; children: React.ReactNode; onClick: () => void; className?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className={cn(
        "flex cursor-pointer items-center gap-1 rounded-md px-1 py-0.5 text-xs text-muted-foreground/70 transition-colors hover:text-foreground",
        className,
      )}
    >
      {children}
    </button>
  )
}

function LinkInput({ value, onChange, onRemove, style }: { value: { label: string; url: string }; onChange: (v: { label: string; url: string }) => void; onRemove: () => void; style?: React.CSSProperties }) {
  return (
    <div className="group/link-row flex w-full items-center gap-1.5">
      <InputBorderless
        className={cn(GHOST_INPUT_CLASS, "w-24 shrink-0 text-xs")}
        value={value.label}
        onChange={(e) => onChange({ ...value, label: e.target.value })}
        placeholder="Label"
        aria-label="Link label"
        style={style}
      />
      <InputBorderless
        className={cn(GHOST_INPUT_CLASS, "min-w-0 flex-1 text-xs text-muted-foreground")}
        value={value.url}
        onChange={(e) => onChange({ ...value, url: e.target.value })}
        placeholder="https://..."
        aria-label="Link URL"
        style={style}
      />
      <Button
        variant="ghost"
        size="icon-xs"
        onClick={onRemove}
        aria-label="Remove link"
        className="shrink-0 opacity-0 transition-opacity group-focus-within/link-row:opacity-100 group-hover/link-row:opacity-100"
      >
        <XIcon weight="regular" className="size-3" />
      </Button>
    </div>
  )
}

function BulletListEditor({ bullets, onChange, style }: { bullets: string[]; onChange: (v: string[]) => void; style?: React.CSSProperties }) {
  const activeActions = useActiveBlockActions()
  const items = bullets?.length ? bullets : [""]
  return (
    <div className="space-y-0.5 w-full min-w-0">
      {items.map((b, i) => (
        <div key={i} className="group/bullet-row flex items-start gap-1.5 w-full">
          <span className="pt-1 leading-5 text-muted-foreground select-none" aria-hidden="true">•</span>
          <TextareaBorderless
            value={b}
            onChange={(e) => {
              const next = [...items]
              next[i] = e.target.value
              onChange(next)
            }}
            placeholder="Bullet point"
            aria-label={`Bullet ${i + 1}`}
            className={cn(GHOST_INPUT_CLASS, "min-h-[28px] py-1 text-xs w-full min-w-0")}
            style={style}
            onKeyDown={(e) => {
              handleTabKey(e)
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault()
                if (!b.trim()) {
                  if (items.length > 1) {
                    onChange(items.filter((_, j) => j !== i))
                  }
                  activeActions?.createNextBlock("paragraph")
                } else {
                  const next = [...items]
                  next.splice(i + 1, 0, "")
                  onChange(next)
                }
              }
            }}
          />
          <Button
            variant="ghost"
            size="icon-xs"
            onClick={() => onChange(items.filter((_, j) => j !== i))}
            aria-label={`Remove bullet ${i + 1}`}
            className="mt-0.5 shrink-0 opacity-0 transition-opacity group-focus-within/bullet-row:opacity-100 group-hover/bullet-row:opacity-100"
          >
            <XIcon weight="regular" className="size-3" />
          </Button>
        </div>
      ))}
      <QuietAddButton label="Add bullet" className="mt-0.5" onClick={() => onChange([...items, ""])}>
        <PlusIcon weight="regular" className="size-3" /> Bullet
      </QuietAddButton>
    </div>
  )
}

function TagsEditor({ tags, onChange, placeholder, style }: { tags: string[]; onChange: (v: string[]) => void; placeholder?: string; style?: React.CSSProperties }) {
  const items = tags?.length ? tags : [""]
  return (
    <div className="space-y-0.5 w-full min-w-0">
      {items.map((t, i) => (
        <div key={i} className="group/tag-row flex items-center gap-1.5 w-full">
          <InputBorderless
            value={t}
            onChange={(e) => { const next = [...items]; next[i] = e.target.value; onChange(next) }}
            placeholder={placeholder || "Tag"}
            aria-label={`Tag ${i + 1}`}
            className={cn(GHOST_INPUT_CLASS, "h-7 flex-1 min-w-0 text-xs")}
            style={style}
          />
          <Button
            variant="ghost"
            size="icon-xs"
            onClick={() => onChange(items.filter((_, j) => j !== i))}
            aria-label={`Remove tag ${i + 1}`}
            className="shrink-0 opacity-0 transition-opacity group-focus-within/tag-row:opacity-100 group-hover/tag-row:opacity-100"
          >
            <XIcon weight="regular" className="size-3" />
          </Button>
        </div>
      ))}
      <QuietAddButton label="Add technology" className="mt-0.5" onClick={() => onChange([...items, ""])}>
        <PlusIcon weight="regular" className="size-3" /> Technology
      </QuietAddButton>
    </div>
  )
}

function ContactEditor({ block, onUpdate }: BlockEditorProps) {
  const activeActions = useActiveBlockActions()
  const d = block.data as ContactBlockData
  const [links, setLinks] = useState(d.links || [])
  useEffect(() => { setLinks(d.links || []) }, [d.links])

  const updateLink = (i: number, val: { label: string; url: string }) => {
    const next = links.map((l, j) => j === i ? val : l)
    setLinks(next)
    onUpdate(block.id, { links: next })
  }

  const addLink = () => {
    const next = [...links, { label: "", url: "" }]
    setLinks(next)
    onUpdate(block.id, { links: next })
  }

  const removeLink = (i: number) => {
    const next = links.filter((_, j) => j !== i)
    setLinks(next)
    onUpdate(block.id, { links: next })
  }

  const stacked = d.layout === "stacked"

  return (
    <div
      tabIndex={0}
      onKeyDown={(e) => {
        if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
          e.preventDefault()
          activeActions?.createNextBlock("paragraph")
        }
      }}
      className="space-y-2 w-full min-w-0 outline-none"
    >
      <BlockSettings>
        <SettingsSection title="Style">
          <VariantPicker
            value={d.layout || "horizontal"}
            onChange={(v) => onUpdate(block.id, { layout: v })}
            options={[
              { value: "horizontal", label: "Horizontal", preview: <div className="flex items-center justify-between w-full px-1"><div className="text-[10px] font-bold">Name</div><div className="text-[7px] text-muted-foreground">email</div></div> },
              { value: "stacked", label: "Stacked", preview: <div className="flex flex-col items-center justify-center w-full"><div className="text-[10px] font-bold">Name</div><div className="text-[7px] text-muted-foreground">email</div></div> },
            ]}
          />
        </SettingsSection>
        <SettingsSection title="Appearance">
          <SettingsRow label="Font">
            <FontFamilyPicker value={d.fontFamily} onChange={(v) => onUpdate(block.id, { fontFamily: v })} />
          </SettingsRow>
        </SettingsSection>
      </BlockSettings>
      <div className={cn("space-y-0.5 w-full min-w-0", stacked && "flex flex-col items-center text-center")}>
        <InputBorderless
          value={d.name}
          onChange={(e) => onUpdate(block.id, { name: e.target.value })}
          placeholder="John Doe"
          aria-label="Name"
          className={cn(GHOST_INPUT_CLASS, "w-full text-xl font-semibold tracking-tight md:text-2xl")}
          style={fontStyle(d.fontFamily)}
        />
        <InputBorderless
          value={d.title}
          onChange={(e) => onUpdate(block.id, { title: e.target.value })}
          placeholder="Software Engineer"
          aria-label="Title"
          className={cn(GHOST_INPUT_CLASS, "w-full text-sm text-muted-foreground")}
          style={fontStyle(d.fontFamily)}
        />
        <div className={cn("flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5 w-full min-w-0", stacked && "justify-center")}>
          <InputBorderless
            value={d.email}
            onChange={(e) => onUpdate(block.id, { email: e.target.value })}
            placeholder="john@example.com"
            aria-label="Email"
            className={cn(GHOST_INPUT_CLASS, "min-w-0 text-xs text-muted-foreground")}
            style={fontStyle(d.fontFamily)}
          />
          <span className="text-xs text-muted-foreground" aria-hidden="true">·</span>
          <InputBorderless
            value={d.phone}
            onChange={(e) => onUpdate(block.id, { phone: e.target.value })}
            placeholder="(555) 123-4567"
            aria-label="Phone"
            className={cn(GHOST_INPUT_CLASS, "min-w-0 text-xs text-muted-foreground")}
            style={fontStyle(d.fontFamily)}
          />
          <span className="text-xs text-muted-foreground" aria-hidden="true">·</span>
          <InputBorderless
            value={d.location}
            onChange={(e) => onUpdate(block.id, { location: e.target.value })}
            placeholder="San Francisco, CA"
            aria-label="Location"
            className={cn(GHOST_INPUT_CLASS, "min-w-0 text-xs text-muted-foreground")}
            style={fontStyle(d.fontFamily)}
          />
        </div>
      </div>
      <div className={cn("flex flex-col gap-0.5 w-full min-w-0", stacked && "items-center")}>
        {links.map((l, i) => (
          <LinkInput key={i} value={l} onChange={(v) => updateLink(i, v)} onRemove={() => removeLink(i)} style={fontStyle(d.fontFamily)} />
        ))}
        <QuietAddButton label="Add link" onClick={addLink}>
          <PlusIcon weight="regular" className="size-3" /> Link
        </QuietAddButton>
      </div>
    </div>
  )
}

function ExperienceEditor({ block, onUpdate }: BlockEditorProps) {
  const activeActions = useActiveBlockActions()
  const d = block.data as ExperienceBlockData
  return (
    <div
      tabIndex={0}
      onKeyDown={(e) => {
        if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
          e.preventDefault()
          activeActions?.createNextBlock("paragraph")
        }
      }}
      className="space-y-1 w-full min-w-0 outline-none"
    >
      <BlockSettings>
        <SettingsSection title="Appearance">
          <SettingsRow label="Font">
            <FontFamilyPicker value={d.fontFamily} onChange={(v) => onUpdate(block.id, { fontFamily: v })} />
          </SettingsRow>
        </SettingsSection>
      </BlockSettings>
      <BlockAiRegister
        targets={[
          {
            id: "description",
            label: "Description",
            kind: "text",
            props: {
              text: d.description,
              onResult: (v) => onUpdate(block.id, { description: v }),
            },
          },
          {
            id: "bullets",
            label: "Bullets",
            kind: "text",
            props: {
              text: bulletsToText(d.bullets),
              onResult: (v) => onUpdate(block.id, { bullets: textToBullets(v) }),
            },
          },
        ]}
      />
      <div className="space-y-0.5 w-full min-w-0">
        <div className="flex items-start justify-between gap-3 w-full">
          <InputBorderless
            value={d.role}
            onChange={(e) => onUpdate(block.id, { role: e.target.value })}
            placeholder="Software Engineer"
            aria-label="Role"
            className={cn(GHOST_INPUT_CLASS, "min-w-0 flex-1 font-semibold")}
            style={fontStyle(d.fontFamily)}
          />
          <div className="flex shrink-0 items-center gap-1.5">
            <InputBorderless
              value={d.startDate}
              onChange={(e) => onUpdate(block.id, { startDate: e.target.value })}
              placeholder="Jan 2020"
              aria-label="Start date"
              className={cn(GHOST_INPUT_CLASS, "w-28 text-xs text-muted-foreground")}
              style={fontStyle(d.fontFamily)}
            />
            <span className="text-xs text-muted-foreground" aria-hidden="true">–</span>
            {d.isCurrent ? (
              <span className="w-28 text-xs text-muted-foreground">Present</span>
            ) : (
              <InputBorderless
                value={d.endDate}
                onChange={(e) => onUpdate(block.id, { endDate: e.target.value })}
                placeholder="Dec 2022"
                aria-label="End date"
                className={cn(GHOST_INPUT_CLASS, "w-28 text-xs text-muted-foreground")}
                style={fontStyle(d.fontFamily)}
              />
            )}
            <label className="ml-0.5 flex shrink-0 cursor-pointer items-center gap-1 text-xs text-muted-foreground">
              <Checkbox checked={d.isCurrent} onCheckedChange={(checked) => onUpdate(block.id, { isCurrent: checked })} aria-label="Currently in this role" />
            </label>
          </div>
        </div>
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 w-full">
          <InputBorderless
            value={d.company}
            onChange={(e) => onUpdate(block.id, { company: e.target.value })}
            placeholder="Company name"
            aria-label="Company"
            className={cn(GHOST_INPUT_CLASS, "min-w-0 flex-1 text-sm text-muted-foreground")}
            style={fontStyle(d.fontFamily)}
          />
          <InputBorderless
            value={d.location}
            onChange={(e) => onUpdate(block.id, { location: e.target.value })}
            placeholder="City, State"
            aria-label="Location"
            className={cn(GHOST_INPUT_CLASS, "shrink-0 text-sm text-muted-foreground")}
            style={fontStyle(d.fontFamily)}
          />
        </div>
      </div>
      <MarkdownEditor value={d.description} onChange={(v) => onUpdate(block.id, { description: v })} placeholder="Describe your role..." style={fontStyle(d.fontFamily)} variant="inline" minHeight="48px" />
      <BulletListEditor bullets={d.bullets} onChange={(v) => onUpdate(block.id, { bullets: v })} style={fontStyle(d.fontFamily)} />
      <TagsEditor tags={d.technologies} onChange={(v) => onUpdate(block.id, { technologies: v })} placeholder="React, TypeScript..." style={fontStyle(d.fontFamily)} />
    </div>
  )
}

function EducationEditor({ block, onUpdate }: BlockEditorProps) {
  const activeActions = useActiveBlockActions()
  const d = block.data as EducationBlockData
  return (
    <div
      tabIndex={0}
      onKeyDown={(e) => {
        if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
          e.preventDefault()
          activeActions?.createNextBlock("paragraph")
        }
      }}
      className="space-y-1 w-full min-w-0 outline-none"
    >
      <BlockSettings>
        <SettingsSection title="Appearance">
          <SettingsRow label="Font">
            <FontFamilyPicker value={d.fontFamily} onChange={(v) => onUpdate(block.id, { fontFamily: v })} />
          </SettingsRow>
        </SettingsSection>
      </BlockSettings>
      <div className="space-y-0.5 w-full min-w-0">
        <div className="flex items-start justify-between gap-3 w-full">
          <InputBorderless
            value={d.school}
            onChange={(e) => onUpdate(block.id, { school: e.target.value })}
            placeholder="University name"
            aria-label="School"
            className={cn(GHOST_INPUT_CLASS, "min-w-0 flex-1 font-semibold")}
            style={fontStyle(d.fontFamily)}
          />
          <div className="flex shrink-0 items-center gap-1.5">
            <InputBorderless
              value={d.startDate}
              onChange={(e) => onUpdate(block.id, { startDate: e.target.value })}
              placeholder="Sep 2016"
              aria-label="Start date"
              className={cn(GHOST_INPUT_CLASS, "w-28 text-xs text-muted-foreground")}
              style={fontStyle(d.fontFamily)}
            />
            <span className="text-xs text-muted-foreground" aria-hidden="true">–</span>
            <InputBorderless
              value={d.endDate}
              onChange={(e) => onUpdate(block.id, { endDate: e.target.value })}
              placeholder="Jun 2020"
              aria-label="End date"
              className={cn(GHOST_INPUT_CLASS, "w-28 text-xs text-muted-foreground")}
              style={fontStyle(d.fontFamily)}
            />
          </div>
        </div>
        <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5 w-full min-w-0">
          <InputBorderless
            value={d.degree}
            onChange={(e) => onUpdate(block.id, { degree: e.target.value })}
            placeholder="B.S."
            aria-label="Degree"
            className={cn(GHOST_INPUT_CLASS, "min-w-0 flex-1 text-sm text-muted-foreground")}
            style={fontStyle(d.fontFamily)}
          />
          <span className="text-sm text-muted-foreground" aria-hidden="true">·</span>
          <InputBorderless
            value={d.field}
            onChange={(e) => onUpdate(block.id, { field: e.target.value })}
            placeholder="Computer Science"
            aria-label="Field of study"
            className={cn(GHOST_INPUT_CLASS, "min-w-0 flex-1 text-sm text-muted-foreground")}
            style={fontStyle(d.fontFamily)}
          />
        </div>
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 w-full min-w-0">
          <InputBorderless
            value={d.gpa}
            onChange={(e) => onUpdate(block.id, { gpa: e.target.value })}
            placeholder="3.8 / 4.0"
            aria-label="GPA"
            className={cn(GHOST_INPUT_CLASS, "w-32 shrink-0 text-xs text-muted-foreground")}
            style={fontStyle(d.fontFamily)}
          />
          <InputBorderless
            value={d.honors}
            onChange={(e) => onUpdate(block.id, { honors: e.target.value })}
            placeholder="Cum Laude, Dean's List"
            aria-label="Honors"
            className={cn(GHOST_INPUT_CLASS, "min-w-0 flex-1 text-xs text-muted-foreground")}
            style={fontStyle(d.fontFamily)}
          />
        </div>
        <TextareaBorderless
          value={d.relevantCoursework}
          onChange={(e) => onUpdate(block.id, { relevantCoursework: e.target.value })}
          placeholder="Algorithms, Data Structures, OS..."
          aria-label="Relevant coursework"
          className={cn(GHOST_INPUT_CLASS, "min-h-[60px] py-1 text-xs text-muted-foreground w-full")}
          style={fontStyle(d.fontFamily)}
          onKeyDown={handleTabKey}
        />
      </div>
    </div>
  )
}

function ProjectEditor({ block, onUpdate }: BlockEditorProps) {
  const activeActions = useActiveBlockActions()
  const d = block.data as ProjectBlockData
  return (
    <div
      tabIndex={0}
      onKeyDown={(e) => {
        if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
          e.preventDefault()
          activeActions?.createNextBlock("paragraph")
        }
      }}
      className="space-y-1 w-full min-w-0 outline-none"
    >
      <BlockSettings>
        <SettingsSection title="Appearance">
          <SettingsRow label="Font">
            <FontFamilyPicker value={d.fontFamily} onChange={(v) => onUpdate(block.id, { fontFamily: v })} />
          </SettingsRow>
        </SettingsSection>
      </BlockSettings>
      <BlockAiRegister
        targets={[
          {
            id: "description",
            label: "Description",
            kind: "text",
            props: {
              text: d.description,
              onResult: (v) => onUpdate(block.id, { description: v }),
            },
          },
          {
            id: "bullets",
            label: "Bullets",
            kind: "text",
            props: {
              text: bulletsToText(d.bullets),
              onResult: (v) => onUpdate(block.id, { bullets: textToBullets(v) }),
            },
          },
        ]}
      />
      <div className="space-y-0.5 w-full min-w-0">
        <div className="flex items-start justify-between gap-3 w-full">
          <InputBorderless
            value={d.name}
            onChange={(e) => onUpdate(block.id, { name: e.target.value })}
            placeholder="Project name"
            aria-label="Project name"
            className={cn(GHOST_INPUT_CLASS, "min-w-0 flex-1 font-semibold")}
            style={fontStyle(d.fontFamily)}
          />
          <div className="flex shrink-0 items-center gap-1.5">
            <InputBorderless
              value={d.startDate}
              onChange={(e) => onUpdate(block.id, { startDate: e.target.value })}
              placeholder="Jan 2021"
              aria-label="Start date"
              className={cn(GHOST_INPUT_CLASS, "w-28 text-xs text-muted-foreground")}
              style={fontStyle(d.fontFamily)}
            />
            <span className="text-xs text-muted-foreground" aria-hidden="true">–</span>
            <InputBorderless
              value={d.endDate}
              onChange={(e) => onUpdate(block.id, { endDate: e.target.value })}
              placeholder="Present"
              aria-label="End date"
              className={cn(GHOST_INPUT_CLASS, "w-28 text-xs text-muted-foreground")}
              style={fontStyle(d.fontFamily)}
            />
          </div>
        </div>
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 w-full">
          <InputBorderless
            value={d.role}
            onChange={(e) => onUpdate(block.id, { role: e.target.value })}
            placeholder="Lead Developer"
            aria-label="Role"
            className={cn(GHOST_INPUT_CLASS, "min-w-0 flex-1 text-sm text-muted-foreground")}
            style={fontStyle(d.fontFamily)}
          />
          <InputBorderless
            value={d.url}
            onChange={(e) => onUpdate(block.id, { url: e.target.value })}
            placeholder="https://github.com/user/project"
            aria-label="Project URL"
            className={cn(GHOST_INPUT_CLASS, "shrink-0 text-sm text-primary underline underline-offset-2")}
            style={fontStyle(d.fontFamily)}
          />
        </div>
        <MarkdownEditor value={d.description} onChange={(v) => onUpdate(block.id, { description: v })} placeholder="Describe the project..." style={fontStyle(d.fontFamily)} variant="inline" minHeight="48px" />
        <BulletListEditor bullets={d.bullets} onChange={(v) => onUpdate(block.id, { bullets: v })} style={fontStyle(d.fontFamily)} />
        <TagsEditor tags={d.technologies} onChange={(v) => onUpdate(block.id, { technologies: v })} placeholder="React, Node.js..." style={fontStyle(d.fontFamily)} />
      </div>
    </div>
  )
}

function BarChartEditor({ block, onUpdate }: BlockEditorProps) {
  const activeActions = useActiveBlockActions()
  const d = block.data as BarChartBlockData
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const chartRef = useRef<ChartJS | null>(null)
  const [chartValidationError, setChartValidationError] = useState<string | null>(null)

  const colors = d.colors?.length ? d.colors : defaultChartColors
  const labels = d.labels.map((l) => (typeof l === "string" ? l : String(l ?? "")))
  const datasets = d.datasets.map((ds, i) => ({
    ...ds,
    label: typeof ds.label === "string" ? ds.label : `Series ${i + 1}`,
    data: Array.isArray(ds.data) ? ds.data : [],
  }))
  const hasChartData = labels.some((l) => l.trim()) || datasets.some((ds) => ds.label.trim() || ds.data.some((v) => v !== 0))

  const renderChart = () => {
    const validationError = validateChartData(labels, datasets)
    setChartValidationError(validationError)
    if (validationError) {
      if (chartRef.current) {
        chartRef.current.destroy()
        chartRef.current = null
      }
      return
    }

    const canvas = canvasRef.current
    if (!canvas) return

    try {
      const ns = datasets.length
      const chartDatasets = datasets.map((ds, i) => ({
        label: ds.label,
        data: ds.data,
        backgroundColor: (colors[i] || defaultChartColors[i]) + "80",
        borderColor: (colors[i] || defaultChartColors[i]) + "FF",
        borderWidth: 1,
        borderRadius: d.barBorderRadius ?? 1,
        borderSkipped: false,
      }))

      if (chartRef.current) {
        const c = chartRef.current
        c.data.labels = labels
        c.data.datasets = chartDatasets
        c.options.plugins = {
          legend: ns > 1 ? { position: "bottom" as const, labels: { boxWidth: 10, padding: 8, font: { size: 9 } } } : { display: false },
          title: d.title ? { display: true, text: d.title, font: { size: 11 }, padding: { bottom: 8 } } : undefined,
          tooltip: { enabled: false },
        }
        c.update()
      } else {
        const ctx = canvas.getContext("2d")
        if (!ctx) return
        chartRef.current = new ChartJS(ctx, {
          type: "bar",
          data: { labels, datasets: chartDatasets },
          options: {
            responsive: true,
            maintainAspectRatio: true,
            animation: false,
            scales: {
              x: {
                grid: { display: false },
                ticks: { font: { size: 9 }, color: "#6b7280" },
              },
              y: {
                beginAtZero: true,
                border: { display: true, color: "#374151" },
                grid: { color: "#e5e7eb", drawTicks: false },
                ticks: { font: { size: 8 }, color: "#9ca3af", padding: 4 },
              },
            },
            plugins: {
              legend: ns > 1 ? { position: "bottom" as const, labels: { boxWidth: 10, padding: 8, font: { size: 9 } } } : { display: false },
              title: d.title ? { display: true, text: d.title, font: { size: 11 }, padding: { bottom: 8 } } : undefined,
              tooltip: { enabled: false },
            },
          },
        })
      }
    } catch (e: any) {
      logger.error("Chart render error", { error: e?.message || String(e) })
      setChartValidationError(e?.message || "Failed to render preview")
    }
  }

  useEffect(() => {
    renderChart()
    return () => {
      if (chartRef.current) {
        chartRef.current.destroy()
        chartRef.current = null
      }
    }
  }, [renderChart])

  const updateLabel = (i: number, val: string) => {
    const next = labels.map((l, j) => j === i ? val : l)
    onUpdate(block.id, { labels: next })
  }

  const addLabel = () => {
    const next = [...labels, `Item ${labels.length + 1}`]
    const updatedSeries = datasets.map((ds) => ({ ...ds, data: [...ds.data, 0] }))
    onUpdate(block.id, { labels: next, datasets: updatedSeries })
  }

  const removeLabel = (i: number) => {
    if (labels.length <= 1) return
    const next = labels.filter((_, j) => j !== i)
    const updatedSeries = datasets.map((ds) => ({ ...ds, data: ds.data.filter((_, j) => j !== i) }))
    onUpdate(block.id, { labels: next, datasets: updatedSeries })
  }

  const updateDatasetLabel = (i: number, val: string) => {
    const next = datasets.map((ds, j) => j === i ? { ...ds, label: val } : ds)
    onUpdate(block.id, { datasets: next })
  }

  const updateDataValue = (seriesIdx: number, labelIdx: number, val: string) => {
    const num = parseFloat(val)
    if (isNaN(num)) return
    const next = datasets.map((ds, j) => {
      if (j !== seriesIdx) return ds
      const newData = [...ds.data]
      newData[labelIdx] = num
      return { ...ds, data: newData }
    })
    onUpdate(block.id, { datasets: next })
  }

  const addDataset = () => {
    const newColors = [...colors, defaultChartColors[datasets.length % defaultChartColors.length]]
    const next = [...datasets, { label: `Series ${datasets.length + 1}`, data: labels.map(() => 0) }]
    onUpdate(block.id, { datasets: next, colors: newColors.slice(0, next.length) })
  }

  const removeDataset = (i: number) => {
    const newColors = colors.filter((_, j) => j !== i)
    onUpdate(block.id, { datasets: datasets.filter((_, j) => j !== i), colors: newColors })
  }

  const updateColor = (i: number, color: string) => {
    const newColors = colors.map((c, j) => j === i ? color : c)
    onUpdate(block.id, { colors: newColors })
  }

  return (
    <div
      tabIndex={0}
      onKeyDown={(e) => {
        if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
          e.preventDefault()
          activeActions?.createNextBlock("paragraph")
        }
      }}
      className="space-y-2 w-full min-w-0 outline-none"
    >
      <BlockSettings>
        <SettingsSection title="Appearance">
          <SettingsRow label="Corner radius">
            <InputBorderless
              type="number"
              min={0}
              max={10}
              value={d.barBorderRadius ?? 1}
              onChange={(e) => onUpdate(block.id, { barBorderRadius: parseFloat(e.target.value) || 0 })}
              aria-label="Corner radius"
              className="w-16 h-7 text-xs font-mono text-center"
            />
          </SettingsRow>
          <SettingsRow label="Values on bars">
            <Checkbox
              checked={d.showValues ?? false}
              onCheckedChange={(checked) => onUpdate(block.id, { showValues: checked })}
              aria-label="Show values on bars"
            />
          </SettingsRow>
          <SettingsRow label="Caption">
            <InputBorderless value={d.caption} onChange={(e) => onUpdate(block.id, { caption: e.target.value })} placeholder="Figure caption (optional)" className="w-40 text-xs" />
          </SettingsRow>
        </SettingsSection>
      </BlockSettings>
      <BlockAiRegister
        targets={[{
          id: "chart",
          label: "Chart",
          kind: "structured",
          props: {
            context: "chart",
            text: serializeChartForAi({ title: d.title, labels, datasets }),
            display: displayChart({ title: d.title, labels, datasets }),
            hasData: hasChartData,
            current: { title: d.title, labels, datasets },
            displayProposed: (data) => displayChart({
              title: (data.title ?? "") as string,
              labels: (data.labels ?? []) as string[],
              datasets: (data.datasets ?? []) as { label: string; data: number[] }[],
            }),
            onApply: (data) => onUpdate(block.id, {
              title: (data.title ?? "") as string,
              labels: (data.labels ?? []) as string[],
              datasets: (data.datasets ?? []) as { label: string; data: number[] }[],
            }),
          },
        }]}
      />
      <div className="flex items-center justify-between gap-2 w-full">
        <span className="text-xs font-medium text-muted-foreground">Data table</span>
        <div className="flex items-center gap-1">
          <Button variant="outline" size="xs" onClick={addLabel}>
            <PlusIcon weight="regular" className="size-3" /> Label
          </Button>
          <Button variant="outline" size="xs" onClick={addDataset}>
            <PlusIcon weight="regular" className="size-3" /> Series
          </Button>
        </div>
      </div>
      <div className="overflow-x-auto w-full min-w-0">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr>
                  <th className="p-1 text-left font-medium text-muted-foreground w-[140px]">Series</th>
                  {labels.map((label, i) => (
                    <th key={i} className="p-1 align-top">
                      <div className="relative">
                        <InputBorderless
                          value={label}
                          onChange={(e) => updateLabel(i, e.target.value)}
                          className="h-7 text-xs font-mono pr-6"
                          placeholder="Label"
                        />
                        {labels.length > 1 && (
                          <button
                            type="button"
                            onClick={() => removeLabel(i)}
                            className="absolute right-1 top-1/2 -translate-y-1/2 size-4 flex items-center justify-center rounded hover:bg-muted text-muted-foreground hover:text-foreground transition-colors"
                          >
                            <XIcon weight="regular" className="size-3" />
                          </button>
                        )}
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {datasets.map((ds, i) => (
                  <tr key={i}>
                    <td className="p-1">
                      <div className="flex items-center gap-1.5">
                        <ColorPicker
                          value={colors[i] || defaultChartColors[i]}
                          onChange={(color) => updateColor(i, color)}
                        />
                        <div className="relative flex-1 min-w-0">
                          <InputBorderless
                            value={ds.label}
                            onChange={(e) => updateDatasetLabel(i, e.target.value)}
                            placeholder="Series name"
                            className="h-7 text-xs pr-6"
                          />
                          {datasets.length > 1 && (
                            <button
                              type="button"
                              onClick={() => removeDataset(i)}
                              className="absolute right-1 top-1/2 -translate-y-1/2 size-4 flex items-center justify-center rounded hover:bg-muted text-muted-foreground hover:text-foreground transition-colors"
                            >
                              <XIcon weight="regular" className="size-3" />
                            </button>
                          )}
                        </div>
                      </div>
                    </td>
                    {labels.map((_, j) => (
                      <td key={j} className="p-1">
                        <InputBorderless
                          type="number"
                          value={ds.data[j] ?? 0}
                          onChange={(e) => updateDataValue(i, j, e.target.value)}
                          className="h-7 text-xs font-mono text-center"
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
      </div>
      <div className="flex items-center gap-2 w-full">
        <InputBorderless
          value={d.title}
          onChange={(e) => onUpdate(block.id, { title: e.target.value })}
          placeholder="Chart title"
          aria-label="Chart title"
          className={cn(GHOST_INPUT_CLASS, "flex-1 min-w-0")}
        />
        <Button variant="outline" size="xs" onClick={() => {
          onUpdate(block.id, {
            labels: ["Jan", "Feb", "Mar", "Apr"],
            datasets: [{ label: "Sales", data: [30, 45, 25, 60] }],
            colors: defaultChartColors.slice(0, 1),
            title: "",
            caption: "",
            barBorderRadius: 1,
            showValues: false,
          })
        }}><PlusIcon weight="regular" className="size-3" /> Sample</Button>
      </div>
      {chartValidationError ? (
        <p className="flex items-center gap-1 text-xs text-destructive p-3 border rounded-lg bg-muted/20 w-full">
<WarningCircleIcon className="size-3 shrink-0" />
          {chartValidationError}
        </p>
      ) : (
        <canvas ref={canvasRef} className="w-full max-h-48 border rounded-lg bg-white dark:bg-neutral-900" />
      )}
    </div>
  )
}

function ShapeEditor({ block, onUpdate }: BlockEditorProps) {
  const activeActions = useActiveBlockActions()
  const d = block.data as ShapeBlockData
  const SHAPE_OPTIONS = [
    { value: "rect", label: "Rectangle", preview: <div className="w-full h-full flex items-center justify-center"><div className="w-6 h-4 border-2 border-foreground/60 rounded-sm" /></div> },
    { value: "circle", label: "Circle", preview: <div className="w-full h-full flex items-center justify-center"><div className="size-5 border-2 border-foreground/60 rounded-full" /></div> },
    { value: "line", label: "Line", preview: <div className="w-full h-full flex items-center justify-center"><div className="w-6 h-0 border-t-2 border-foreground/60" /></div> },
  ]
  return (
    <div
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault()
          activeActions?.createNextBlock("paragraph")
        } else if (e.key === "Backspace" || e.key === "Delete") {
          e.preventDefault()
          activeActions?.removeCurrentBlock()
        }
      }}
      className="w-full min-w-0 outline-none"
    >
      <BlockSettings>
        <SettingsSection title="Style">
          <VariantPicker
            value={d.shapeType}
            onChange={(v) => onUpdate(block.id, { shapeType: v })}
            options={SHAPE_OPTIONS}
          />
        </SettingsSection>
        <SettingsSection title="Appearance">
          <SettingsRow label="Width">
            <Slider value={parseInt(d.width || "100")} onValueChange={(v) => onUpdate(block.id, { width: `${v}%` })} aria-label="Shape width" />
          </SettingsRow>
          <SettingsRow label="Height">
            <InputBorderless value={d.height} onChange={(e) => onUpdate(block.id, { height: e.target.value })} placeholder="50pt" />
          </SettingsRow>
          <SettingsRow label="Fill">
            <ColorPicker
              value={d.fill || ""}
              onChange={(v) => onUpdate(block.id, { fill: v })}
            />
          </SettingsRow>
          <SettingsRow label="Stroke">
            <div className="flex items-center gap-2">
              <ColorPicker
                value={d.stroke || ""}
                onChange={(v) => onUpdate(block.id, { stroke: v })}
              />
              <InputBorderless
                type="number"
                min={0.5}
                max={10}
                step={0.5}
                value={d.strokeWidth}
                onChange={(e) => onUpdate(block.id, { strokeWidth: parseFloat(e.target.value) || 1 })}
                className="w-14 h-7 text-xs"
              />
            </div>
          </SettingsRow>
        </SettingsSection>
      </BlockSettings>
      <div className="flex justify-center py-2 w-full">
        <svg width={`${parseInt(d.width || "100")}%`} viewBox="0 0 100 60" preserveAspectRatio="xMidYMid meet" style={{ maxHeight: 80 }} role="img" aria-label="Shape preview">
          {d.shapeType === "rect" && <rect x="10" y="10" width="80" height="40" rx="4" fill={d.fill || "none"} stroke={d.stroke || "#94a3b8"} strokeWidth={Number(d.strokeWidth) || 1} />}
          {d.shapeType === "circle" && <circle cx="50" cy="30" r="24" fill={d.fill || "none"} stroke={d.stroke || "#94a3b8"} strokeWidth={Number(d.strokeWidth) || 1} />}
          {d.shapeType === "line" && <line x1="10" y1="30" x2="90" y2="30" stroke={d.stroke || "#94a3b8"} strokeWidth={Number(d.strokeWidth) || 1} />}
        </svg>
      </div>
    </div>
  )
}

interface ListItemNode {
  id: string
  text: string
  children: ListItemNode[]
}

interface ListEditorRow {
  node: ListItemNode
  path: number[]
  depth: number
  number: number
}

const LIST_ITEM_MARKER_RE = /^([-+*])\s+/

function parseListItemNode(markdown: string): ListItemNode {
  const root: ListItemNode = { id: crypto.randomUUID(), text: "", children: [] }
  const lines = markdown.split("\n")
  let i = 0
  while (i < lines.length && !lines[i].trim()) i++
  if (i === lines.length) return root
  root.text = lines[i].trim().replace(LIST_ITEM_MARKER_RE, "")
  i++
  const stack: Array<{ node: ListItemNode; indent: number }> = [{ node: root, indent: -1 }]
  for (; i < lines.length; i++) {
    const raw = lines[i]
    const trimmed = raw.trim()
    if (!trimmed) continue
    const indent = raw.length - raw.trimStart().length
    const marker = LIST_ITEM_MARKER_RE.exec(trimmed)
    if (!marker) {
      stack[stack.length - 1].node.text += ` ${trimmed}`
      continue
    }
    const node: ListItemNode = { id: crypto.randomUUID(), text: trimmed.slice(marker[0].length), children: [] }
    while (stack.length > 1 && stack[stack.length - 1].indent >= indent) stack.pop()
    stack[stack.length - 1].node.children.push(node)
    stack.push({ node, indent })
  }
  return root
}

function parseListItems(items?: string[]): ListItemNode[] {
  return (items && items.length > 0 ? items : [""]).map(parseListItemNode)
}

function serializeListItemNode(node: ListItemNode, depth: number, ordered: boolean): string[] {
  const marker = ordered ? "+ " : "- "
  const indent = "  ".repeat(depth)
  const text = node.text.trim()
  if (depth === 0 && node.children.length === 0) {
    return text ? [text] : []
  }
  if (depth === 0 && !text) {
    return node.children.flatMap((child) => serializeListItemNode(child, 0, ordered))
  }
  const lines: string[] = []
  if (text) lines.push(`${indent}${marker}${text}`)
  lines.push(...node.children.flatMap((child) => serializeListItemNode(child, depth + 1, ordered)))
  return lines
}

function serializeListItems(tree: ListItemNode[], ordered: boolean): string[] {
  return tree.map((node) => serializeListItemNode(node, 0, ordered).join("\n"))
}

function flattenTree(tree: ListItemNode[], depth = 0, prefix: number[] = []): ListEditorRow[] {
  const rows: ListEditorRow[] = []
  tree.forEach((node, i) => {
    const path = [...prefix, i]
    rows.push({ node, path, depth, number: i + 1 })
    rows.push(...flattenTree(node.children, depth + 1, path))
  })
  return rows
}

function setItemTextAt(tree: ListItemNode[], path: number[], text: string): ListItemNode[] {
  return tree.map((node, i) => {
    if (i !== path[0]) return node
    if (path.length === 1) return { ...node, text }
    return { ...node, children: setItemTextAt(node.children, path.slice(1), text) }
  })
}

function removeItemAt(tree: ListItemNode[], path: number[]): ListItemNode[] {
  return tree.flatMap((node, i) => {
    if (i !== path[0]) return [node]
    if (path.length === 1) return node.children
    return [{ ...node, children: removeItemAt(node.children, path.slice(1)) }]
  })
}

function indentItemAt(tree: ListItemNode[], path: number[]): ListItemNode[] {
  if (path.length === 0 || path[path.length - 1] === 0) return tree
  const move = (nodes: ListItemNode[], p: number[]): ListItemNode[] => {
    const i = p[0]
    if (p.length > 1) {
      return nodes.map((n, idx) => (idx === i ? { ...n, children: move(n.children, p.slice(1)) } : n))
    }
    const target = nodes[i]
    return nodes.flatMap((n, idx) => {
      if (idx === i - 1) return [{ ...n, children: [...n.children, target] }]
      if (idx === i) return []
      return [n]
    })
  }
  return move(tree, path)
}

function outdentItemAt(tree: ListItemNode[], path: number[]): ListItemNode[] {
  if (path.length < 2) return tree
  const moveUp = (nodes: ListItemNode[], p: number[]): ListItemNode[] => {
    const i = p[0]
    if (p.length > 2) {
      return nodes.map((n, idx) => (idx === i ? { ...n, children: moveUp(n.children, p.slice(1)) } : n))
    }
    const parent = nodes[i]
    if (!parent) return nodes
    const target = parent.children[p[1]]
    if (!target) return nodes
    return nodes.flatMap((n, idx) => {
      if (idx === i) return [{ ...parent, children: parent.children.filter((_, cIdx) => cIdx !== p[1]) }, target]
      return [n]
    })
  }
  return moveUp(tree, path)
}

function insertItemAt(tree: ListItemNode[], path: number[], node: ListItemNode): ListItemNode[] {
  const insert = (nodes: ListItemNode[], p: number[]): ListItemNode[] => {
    const i = p[0]
    if (p.length > 1) {
      return nodes.map((n, idx) => (idx === i ? { ...n, children: insert(n.children, p.slice(1)) } : n))
    }
    return [...nodes.slice(0, i + 1), node, ...nodes.slice(i + 1)]
  }
  return insert(tree, path)
}

function ListEditor({ block, onUpdate }: BlockEditorProps) {
  const d = block.data as ListBlockData
  const activeActions = useActiveBlockActions()
  const [tree, setTree] = useState<ListItemNode[]>(() => parseListItems(d.items))
  const [pendingFocusId, setPendingFocusId] = useState<string | null>(null)
  const lastEmitted = useRef<string[] | null>(null)
  const itemRefs = useRef(new Map<string, HTMLInputElement>())

  useEffect(() => {
    const items = d.items || [""]
    const prev = lastEmitted.current
    if (prev && prev.length === items.length && prev.every((v, i) => v === items[i])) return
    setTree(parseListItems(items))
  }, [d.items])

  useEffect(() => {
    if (!pendingFocusId) return
    itemRefs.current.get(pendingFocusId)?.focus()
    setPendingFocusId(null)
  }, [pendingFocusId, tree])

  const commit = (next: ListItemNode[]) => {
    const items = serializeListItems(next, d.ordered)
    lastEmitted.current = items
    setTree(next)
    onUpdate(block.id, { items })
  }

  const updateItemText = (path: number[], text: string) => commit(setItemTextAt(tree, path, text))

  const addItemAfter = (path?: number[]) => {
    const node: ListItemNode = { id: crypto.randomUUID(), text: "", children: [] }
    commit(path ? insertItemAt(tree, path, node) : [...tree, node])
    setPendingFocusId(node.id)
  }

  const removeItem = (path: number[]) => commit(removeItemAt(tree, path))

  const indentItem = (path: number[]) => {
    const next = indentItemAt(tree, path)
    if (next !== tree) commit(next)
  }

  const outdentItem = (path: number[]) => {
    const next = outdentItemAt(tree, path)
    if (next !== tree) commit(next)
  }

  const toggleOrdered = (ordered: boolean) => {
    if (ordered === d.ordered) return
    const items = serializeListItems(tree, ordered)
    lastEmitted.current = items
    onUpdate(block.id, { ordered, items })
  }

  const rows = flattenTree(tree)

  const transformItem = (row: (typeof rows)[number], targetType: BlockType, initialData?: Record<string, unknown>) => {
    if (rows.length <= 1) {
      if (activeActions?.transformCurrentBlock) {
        activeActions.transformCurrentBlock(targetType, initialData)
      }
      return
    }

    const rowIndex = rows.findIndex((r) => r.node.id === row.node.id)
    const rowsBefore = rows.slice(0, rowIndex)
    const rowsAfter = rows.slice(rowIndex + 1)

    const currentBlocks = useDraftStore.getState().blocks
    const blockIndex = currentBlocks.findIndex((b) => b.id === block.id)
    if (blockIndex === -1) return

    const itemText = (initialData?.text as string) || (initialData?.content as string) || row.node.text
    const newBlock = createBlockWithText(targetType, itemText, initialData)

    const replacementBlocks: Block[] = []
    if (rowsBefore.length > 0) {
      const beforeItems = serializeListItems(rowsBefore.map((r) => r.node), d.ordered)
      replacementBlocks.push({
        ...block,
        id: crypto.randomUUID(),
        data: { ...d, items: beforeItems },
      })
    }

    replacementBlocks.push(newBlock)

    if (rowsAfter.length > 0) {
      const afterItems = serializeListItems(rowsAfter.map((r) => r.node), d.ordered)
      replacementBlocks.push({
        ...block,
        id: crypto.randomUUID(),
        data: { ...d, items: afterItems },
      })
    }

    useDraftStore.getState().setBlocks([
      ...currentBlocks.slice(0, blockIndex),
      ...replacementBlocks,
      ...currentBlocks.slice(blockIndex + 1),
    ])
    useDraftStore.getState().setSelectedId(newBlock.id)
    focusEditorBlock(newBlock.id, "end", "nearest")
  }

  return (
    <div className="space-y-0.5 py-0.5 w-full min-w-0">
      <BlockSettings>
        <SettingsSection title="Style">
          <SettingsRow label="Type">
            <div className="flex gap-1">
              <button
                type="button"
                onClick={() => toggleOrdered(false)}
                aria-label="Bullet list"
                aria-pressed={!d.ordered}
                className={cn(
                  "flex h-7 items-center justify-center rounded-md px-3 text-xs font-semibold transition-colors cursor-pointer",
                  !d.ordered ? "bg-primary text-primary-foreground" : "bg-secondary text-secondary-foreground hover:bg-secondary/80"
                )}
              >
                <ListBulletsIcon className="size-3.5 mr-1" /> Bullet
              </button>
              <button
                type="button"
                onClick={() => toggleOrdered(true)}
                aria-label="Numbered list"
                aria-pressed={d.ordered}
                className={cn(
                  "flex h-7 items-center justify-center rounded-md px-3 text-xs font-semibold transition-colors cursor-pointer",
                  d.ordered ? "bg-primary text-primary-foreground" : "bg-secondary text-secondary-foreground hover:bg-secondary/80"
                )}
              >
                <ListNumbersIcon className="size-3.5 mr-1" /> Numbered
              </button>
            </div>
          </SettingsRow>
          {d.ordered && (
            <SettingsRow label="Start at">
              <InputBorderless
                type="number"
                min={1}
                value={d.start || 1}
                onChange={(e) => onUpdate(block.id, { start: parseInt(e.target.value) || 1 })}
                className="h-8 w-20"
              />
            </SettingsRow>
          )}
          <SettingsRow label="Font">
            <FontFamilyPicker value={d.fontFamily} onChange={(v) => onUpdate(block.id, { fontFamily: v })} />
          </SettingsRow>
        </SettingsSection>
      </BlockSettings>
      {rows.map((row) => {
        const isFirstInLevel = row.path[row.path.length - 1] === 0
        return (
          <div key={row.node.id} className="group/list-row relative flex items-start gap-2 w-full min-w-0" style={{ paddingLeft: row.depth * 20 }}>
            <span className="w-4 shrink-0 select-none pt-0.5 text-center text-sm leading-6 text-muted-foreground/80 font-medium">{d.ordered ? `${row.number}.` : "•"}</span>
            <div className="flex-1 min-w-0">
              <ActiveBlockActionsProvider
                actions={{
                  createNextBlock: () => {
                    addItemAfter(row.path)
                  },
                  removeCurrentBlock: () => {
                    if (rows.length <= 1) {
                      if (activeActions?.transformCurrentBlock) {
                        activeActions.transformCurrentBlock("paragraph", { content: "" })
                      } else {
                        activeActions?.removeCurrentBlock()
                      }
                    } else {
                      removeItem(row.path)
                    }
                  },
                  transformCurrentBlock: (targetType: BlockType, initialData?: Record<string, unknown>) => {
                    transformItem(row, targetType, initialData)
                  },
                  splitCurrentBlock: () => {
                    addItemAfter(row.path)
                  },
                  mergeWithPreviousBlock: () => {
                    if (row.depth > 0) {
                      outdentItem(row.path)
                    } else if (rows.length <= 1) {
                      if (activeActions?.transformCurrentBlock) {
                        activeActions.transformCurrentBlock("paragraph", { content: "" })
                      } else {
                        activeActions?.removeCurrentBlock()
                      }
                    } else {
                      removeItem(row.path)
                    }
                  },
                }}
              >
                <RichTextEditor
                  value={row.node.text}
                  onChange={(text) => updateItemText(row.path, text)}
                  placeholder={`Item ${row.number}`}
                  ariaLabel={`List item ${row.number}`}
                  singleLine={true}
                  hideMenuBar={true}
                  minHeight="24px"
                  style={fontStyle(d.fontFamily)}
                  editorClass="h-auto flex-1 min-w-0 border-none bg-transparent px-0 shadow-none focus-visible:ring-0 dark:bg-transparent placeholder:text-muted-foreground/30 leading-relaxed text-sm"
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      if (row.node.text.trim() === "") {
                        if (row.depth > 0) {
                          outdentItem(row.path)
                        } else if (rows.length <= 1) {
                          if (activeActions?.transformCurrentBlock) {
                            activeActions.transformCurrentBlock("paragraph", { content: "" })
                          } else {
                            activeActions?.removeCurrentBlock()
                          }
                        } else {
                          removeItem(row.path)
                          activeActions?.createNextBlock("paragraph")
                        }
                      } else {
                        addItemAfter(row.path)
                      }
                      return true
                    }
                    if (e.key === "Backspace") {
                      if (row.node.text === "") {
                        if (row.depth > 0) {
                          outdentItem(row.path)
                        } else if (rows.length <= 1) {
                          if (activeActions?.transformCurrentBlock) {
                            activeActions.transformCurrentBlock("paragraph", { content: "" })
                          } else {
                            activeActions?.removeCurrentBlock()
                          }
                        } else {
                          removeItem(row.path)
                        }
                        return true
                      }
                    }
                    if (e.key === "Tab") {
                      if (e.shiftKey) outdentItem(row.path)
                      else indentItem(row.path)
                      return true
                    }
                  }}
                />
              </ActiveBlockActionsProvider>
            </div>
            <div className="absolute -right-1 top-0 hidden items-center gap-0.5 opacity-0 transition-opacity group-focus-within/list-row:opacity-100 group-hover/list-row:opacity-100 md:flex">
              <Button variant="ghost" size="icon-xs" title="Indent" onClick={() => indentItem(row.path)} disabled={isFirstInLevel}><TextIndentIcon weight="regular" /></Button>
              <Button variant="ghost" size="icon-xs" title="Outdent" onClick={() => outdentItem(row.path)} disabled={row.path.length < 2}><TextOutdentIcon weight="regular" /></Button>
              <Button variant="ghost" size="icon-xs" title="Remove item" onClick={() => removeItem(row.path)} disabled={rows.length <= 1}><XIcon weight="regular" /></Button>
            </div>
          </div>
        )
      })}
      <button
        type="button"
        onClick={() => addItemAfter()}
        aria-label="Add item"
        className="mt-0.5 flex items-center gap-1 rounded-md px-1 py-0.5 text-xs text-muted-foreground/70 opacity-0 transition-opacity hover:text-foreground focus-visible:opacity-100 md:opacity-0 group-hover/canvas-block:opacity-100"
      >
        <PlusIcon weight="regular" className="size-3" /> Item
      </button>
    </div>
  )
}

function FootnoteEditor({ block, onUpdate }: BlockEditorProps) {
  const d = block.data as FootnoteBlockData
  return (
    <div className="space-y-1 w-full min-w-0">
      <BlockSettings>
        <SettingsSection title="Appearance">
          <SettingsRow label="Font">
            <FontFamilyPicker value={d.fontFamily} onChange={(v) => onUpdate(block.id, { fontFamily: v })} />
          </SettingsRow>
        </SettingsSection>
      </BlockSettings>
      <div className="text-xs text-muted-foreground w-full min-w-0">
        <MarkdownEditor
          value={d.content}
          onChange={(v) => onUpdate(block.id, { content: v })}
          placeholder="Footnote text…"
          style={fontStyle(d.fontFamily)}
          variant="inline"
          minHeight="48px"
        />
      </div>
    </div>
  )
}

// Base UI's Select cannot represent "no selection" — an empty string value
// is indistinguishable from an unset one. The sentinel is a private value
// that can never collide with a real label: sanitizeLabel strips non-ASCII,
// so no user label can ever produce "\uE000no-target".
const NO_TARGET_VALUE = "\uE000no-target"

function RefEditor({ block, onUpdate, availableLabels = [] }: BlockEditorProps) {
  const d = block.data as RefBlockData
  const labels = availableLabels
  const rawTarget = (d.target || "").trim()
  const normTarget = sanitizeLabel(rawTarget)
  const listed = labels.find((l) => l.label === normTarget)
  const value = !normTarget ? NO_TARGET_VALUE : (listed ? listed.label : normTarget)

  if (labels.length === 0 && !rawTarget) {
    return (
      <p className="text-xs text-muted-foreground w-full">No labeled blocks in this document yet — add a label to a section or figure to make it referenceable.</p>
    )
  }

  return (
    <div className="space-y-1.5 w-full min-w-0">
      <Select value={value} onValueChange={(v) => onUpdate(block.id, { target: v === NO_TARGET_VALUE ? "" : v })}>
        <SelectTrigger className="w-full h-8 rounded-full bg-muted/50 border-none shadow-none px-3 text-xs" aria-label="Select target label">
          <SelectValue placeholder="Select a target label">
            {(v: unknown) => {
              if (!v || v === NO_TARGET_VALUE) return "No target"
              const match = labels.find((l) => l.label === v)
              if (match?.description) return `${match.label} — ${match.description}`
              return String(v)
            }}
          </SelectValue>
        </SelectTrigger>
        <SelectContent alignItemWithTrigger={false} align="start" className="min-w-0 w-max max-w-80">
          <SelectGroup>
            <SelectItem value={NO_TARGET_VALUE}>No target</SelectItem>
            {labels.map((l) => (
              <SelectItem key={l.label} value={l.label}>
                <span className="font-mono min-w-0 truncate">{l.label}</span>
                {l.description ? <span className="min-w-0 truncate text-muted-foreground">— {l.description}</span> : null}
              </SelectItem>
            ))}
            {rawTarget && !listed ? (
              <SelectItem value={normTarget}>
                <span className="font-mono line-through min-w-0 truncate decoration-muted-foreground/60">{rawTarget}</span>
                <span className="text-destructive">— label not found</span>
              </SelectItem>
            ) : null}
          </SelectGroup>
        </SelectContent>
      </Select>
      {rawTarget && !listed ? (
        <p className="text-xs text-destructive mt-1.5 w-full" data-testid="dangling-target-warning">
          Label &ldquo;{rawTarget}&rdquo; does not exist in this document — the PDF will fail to compile. Pick a label below or choose &ldquo;No target&rdquo;.
        </p>
      ) : null}
    </div>
  )
}

function BibliographyEditor({ block, onUpdate }: BlockEditorProps) {
  const activeActions = useActiveBlockActions()
  const d = block.data as BibliographyBlockData
  const [entries, setEntries] = useState(d.entries || [])
  useEffect(() => { setEntries(d.entries || []) }, [d.entries])

  const updateEntry = (i: number, field: string, val: string) => {
    const next = entries.map((e, j) => j === i ? { ...e, [field]: val } : e)
    setEntries(next)
    onUpdate(block.id, { entries: next })
  }

  const addEntry = () => {
    const used = new Set(entries.map((e) => e.key).filter(Boolean))
    let n = entries.length + 1
    while (used.has(`ref${n}`)) n++
    const next = [...entries, { key: `ref${n}`, title: "", author: "", year: "", publisher: "", journal: "", volume: "", issue: "", pages: "", url: "", doi: "" }]
    setEntries(next)
    onUpdate(block.id, { entries: next })
  }

  const removeEntry = (i: number) => {
    const next = entries.filter((_, j) => j !== i)
    setEntries(next)
    onUpdate(block.id, { entries: next })
  }

  const duplicateKeys = useMemo(() => {
    const counts = new Map<string, number>()
    for (const e of entries) {
      const k = String(e.key || "").trim()
      if (!k) continue
      counts.set(k, (counts.get(k) || 0) + 1)
    }
    return new Set([...counts].filter(([, n]) => n > 1).map(([k]) => k))
  }, [entries])

  return (
    <div className="space-y-2 w-full min-w-0">
      <InputBorderless
        value={d.title}
        onChange={(e) => onUpdate(block.id, { title: e.target.value })}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault()
            activeActions?.createNextBlock("paragraph")
          }
        }}
        placeholder="References"
        aria-label="Bibliography title"
        className={cn(GHOST_INPUT_CLASS, "text-lg font-semibold w-full")}
      />
      <div className="space-y-2 w-full min-w-0">
        {entries.map((e, i) => (
          <div key={i} className="group/bib-entry relative border rounded-lg p-3 space-y-2 w-full">
            <div className="flex items-center justify-between w-full">
              <span className="text-xs font-medium">Entry {i + 1}</span>
              <Button
                variant="ghost"
                size="icon-xs"
                onClick={() => removeEntry(i)}
                aria-label={`Remove entry ${i + 1}`}
                className="opacity-0 transition-opacity group-focus-within/bib-entry:opacity-100 group-hover/bib-entry:opacity-100"
              >
                <TrashIcon className="size-3" />
              </Button>
            </div>
            <div className="grid grid-cols-2 gap-2 w-full">
              <InputBorderless value={e.key} onChange={(v) => updateEntry(i, "key", v.target.value)} placeholder="Key" className="text-xs font-mono" />
              <InputBorderless value={e.author} onChange={(v) => updateEntry(i, "author", v.target.value)} placeholder="Author" className="text-xs" />
              {String(e.key || "").trim() && duplicateKeys.has(String(e.key).trim()) ? (
                <p className="text-xs text-amber-600 dark:text-amber-500 col-span-2 -mt-1" data-testid="duplicate-key-hint">
                  Duplicate key — the PDF auto-renames repeats (e.g. <span className="font-mono">{String(e.key).trim()}-2</span>) so every entry still renders.
                </p>
              ) : null}
              <InputBorderless value={e.title} onChange={(v) => updateEntry(i, "title", v.target.value)} placeholder="Title" className="text-xs col-span-2" />
              <InputBorderless value={e.year} onChange={(v) => updateEntry(i, "year", v.target.value)} placeholder="Year" className="text-xs" />
              <InputBorderless value={e.journal || e.publisher || ""} onChange={(v) => updateEntry(i, e.journal !== undefined ? "journal" : "publisher", v.target.value)} placeholder="Journal/Publisher" className="text-xs" />
              {e.journal !== undefined && <InputBorderless value={e.volume || ""} onChange={(v) => updateEntry(i, "volume", v.target.value)} placeholder="Volume" className="text-xs" />}
              <InputBorderless value={e.url || ""} onChange={(v) => updateEntry(i, "url", v.target.value)} placeholder="URL" className="text-xs col-span-2" />
            </div>
          </div>
        ))}
        <QuietAddButton label="Add entry" onClick={addEntry}>
          <PlusIcon weight="regular" className="size-3" /> Entry
        </QuietAddButton>
      </div>
    </div>
  )
}
