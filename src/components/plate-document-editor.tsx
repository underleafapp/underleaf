import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react"
import type { TElement, Value } from "platejs"
import {
  Plate,
  PlateContent,
  PlateElement,
  ParagraphPlugin,
  createPlatePlugin,
  useEditorRef,
  usePlateEditor,
  type PlateElementProps,
} from "platejs/react"
import {
  BlockquoteRules,
  HeadingRules,
  HorizontalRuleRules,
} from "@platejs/basic-nodes"
import {
  BlockquotePlugin,
  BoldPlugin,
  CodePlugin,
  H1Plugin,
  H2Plugin,
  H3Plugin,
  H4Plugin,
  H5Plugin,
  H6Plugin,
  HighlightPlugin,
  HorizontalRulePlugin,
  ItalicPlugin,
  StrikethroughPlugin,
  SubscriptPlugin,
  SuperscriptPlugin,
  UnderlinePlugin,
} from "@platejs/basic-nodes/react"
import { MarkdownPlugin } from "@platejs/markdown"
import {
  CodeIcon,
  HighlighterCircleIcon,
  QuotesIcon,
  TextBIcon,
  TextHOneIcon,
  TextHTwoIcon,
  TextHThreeIcon,
  TextItalicIcon,
  TextStrikethroughIcon,
  TextUnderlineIcon,
} from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import {
  SlashCommandMenu,
  type SlashCommandItem,
  type SlashCommandMenuHandle,
} from "@/components/slash-command-menu"
import { cn } from "@/lib/utils"
import { getDefaultBlockName, getDefaultData, type Block, type BlockData, type BlockType } from "@/types/block"

const UNDERLEAF_VOID = "underleaf_void"

type RichElement = TElement & {
  id?: string
  underleafType?: BlockType
  underleafData?: Record<string, unknown>
  underleafName?: string
  underleafDisabled?: boolean
  blockType?: BlockType
  blockData?: Record<string, unknown>
  blockName?: string
  blockDisabled?: boolean
}

interface BridgeContextValue {
  renderLegacyBlock?: (block: Block) => ReactNode
  blocksById?: ReadonlyMap<string, Block>
}

const BridgeContext = createContext<BridgeContextValue>({})

function ParagraphElement(props: PlateElementProps) {
  const element = props.element as RichElement
  const data = element.underleafData ?? {}
  const alignment = typeof data.alignment === "string" ? data.alignment : undefined
  return (
    <PlateElement
      {...props}
      as="p"
      className="my-1 min-h-7 text-[15px] leading-7 text-foreground outline-none"
      style={{ textAlign: alignment as "left" | "center" | "right" | undefined }}
    />
  )
}

function headingClass(level: number): string {
  if (level === 1) return "mt-8 mb-2 text-4xl font-bold tracking-tight leading-tight"
  if (level === 2) return "mt-7 mb-2 text-2xl font-semibold tracking-tight leading-tight"
  if (level === 3) return "mt-6 mb-1.5 text-xl font-semibold tracking-tight leading-snug"
  if (level === 4) return "mt-5 mb-1 text-lg font-semibold leading-snug"
  if (level === 5) return "mt-4 mb-1 text-base font-semibold leading-normal"
  return "mt-3 mb-1 text-sm font-semibold uppercase tracking-wide leading-normal"
}

function createHeadingElement(level: number, tag: "h1" | "h2" | "h3" | "h4" | "h5" | "h6") {
  return function HeadingElement(props: PlateElementProps) {
    const element = props.element as RichElement
    const data = element.underleafData ?? {}
    const decorative = data.variant === "decorative"
    const accentColor = typeof data.accentColor === "string" ? data.accentColor : undefined
    return (
      <PlateElement
        {...props}
        as={tag}
        className={cn(headingClass(level), decorative && "border-l-[3px] pl-3")}
        style={decorative ? { borderColor: accentColor || "#6366f1" } : undefined}
      />
    )
  }
}

const H1Element = createHeadingElement(1, "h1")
const H2Element = createHeadingElement(2, "h2")
const H3Element = createHeadingElement(3, "h3")
const H4Element = createHeadingElement(4, "h4")
const H5Element = createHeadingElement(5, "h5")
const H6Element = createHeadingElement(6, "h6")

function QuoteElement(props: PlateElementProps) {
  const element = props.element as RichElement
  const data = element.underleafData ?? {}
  const minimal = data.variant === "minimal"
  return (
    <PlateElement
      {...props}
      as="blockquote"
      className={cn(
        "my-4 text-[15px] leading-7 text-muted-foreground",
        minimal ? "italic" : "border-l-2 border-border pl-4 italic",
      )}
    />
  )
}

function HrElement(props: PlateElementProps) {
  return (
    <PlateElement {...props} className="my-6 py-2">
      <div contentEditable={false} className="h-px w-full bg-border" />
      {props.children}
    </PlateElement>
  )
}

function LegacyBlockElement(props: PlateElementProps) {
  const element = props.element as RichElement
  const bridge = useContext(BridgeContext)
  const type = element.blockType

  if (!type) {
    return <PlateElement {...props}>{props.children}</PlateElement>
  }

  // Legacy custom editors still write to Block[] during the migration. Read
  // their current domain value by stable id rather than freezing blockData in
  // the Slate void node. This avoids replacing the whole Plate value on every
  // nested field keystroke and keeps those editors focused while they migrate.
  const liveBlock = typeof element.id === "string" ? bridge.blocksById?.get(element.id) : undefined
  const block: Block = liveBlock ?? {
    id: element.id || crypto.randomUUID(),
    type,
    name: element.blockName,
    disabled: element.blockDisabled,
    data: (element.blockData ?? getDefaultData(type)) as BlockData,
  }

  return (
    <PlateElement {...props} className="my-3 rounded-xl border border-transparent px-2 py-1 transition-colors hover:border-border/70 hover:bg-muted/20">
      <div contentEditable={false} className="relative min-w-0">
        {bridge.renderLegacyBlock ? (
          bridge.renderLegacyBlock(block)
        ) : (
          <div className="rounded-lg border bg-card px-4 py-3 text-sm text-muted-foreground">
            {getDefaultBlockName(type)}
          </div>
        )}
      </div>
      {props.children}
    </PlateElement>
  )
}

const UnderleafVoidPlugin = createPlatePlugin({
  key: UNDERLEAF_VOID,
  node: {
    isElement: true,
    isVoid: true,
    type: UNDERLEAF_VOID,
  },
}).withComponent(LegacyBlockElement)

function configuredHeading(plugin: typeof H1Plugin, component: (props: PlateElementProps) => ReactNode) {
  return plugin
    .configure({
      inputRules: [HeadingRules.markdown()],
      rules: {
        break: { empty: "reset" },
        delete: { start: "reset" },
      },
    })
    .withComponent(component as any)
}

const editorPlugins = [
  ParagraphPlugin.withComponent(ParagraphElement),
  configuredHeading(H1Plugin, H1Element),
  configuredHeading(H2Plugin as typeof H1Plugin, H2Element),
  configuredHeading(H3Plugin as typeof H1Plugin, H3Element),
  configuredHeading(H4Plugin as typeof H1Plugin, H4Element),
  configuredHeading(H5Plugin as typeof H1Plugin, H5Element),
  configuredHeading(H6Plugin as typeof H1Plugin, H6Element),
  BlockquotePlugin.configure({
    inputRules: [BlockquoteRules.markdown()],
  }).withComponent(QuoteElement),
  HorizontalRulePlugin.configure({
    inputRules: [
      HorizontalRuleRules.markdown({ variant: "-" }),
      HorizontalRuleRules.markdown({ variant: "_" }),
    ],
  }).withComponent(HrElement),
  BoldPlugin,
  ItalicPlugin,
  UnderlinePlugin,
  StrikethroughPlugin,
  CodePlugin,
  SubscriptPlugin,
  SuperscriptPlugin,
  HighlightPlugin,
  MarkdownPlugin,
  UnderleafVoidPlugin,
]

function markdownApi(editor: any) {
  return editor.getApi(MarkdownPlugin).markdown
}

function inlineChildren(editor: any, markdown: string): any[] {
  if (!markdown) return [{ text: "" }]
  try {
    const children = markdownApi(editor).deserializeInline(markdown)
    return Array.isArray(children) && children.length > 0 ? children : [{ text: "" }]
  } catch {
    return [{ text: markdown }]
  }
}

function inlineMarkdown(editor: any, children: any[]): string {
  try {
    return markdownApi(editor)
      .serialize({ value: [{ type: "p", children }] })
      .replace(/\n+$/g, "")
  } catch {
    return children.map((child) => (typeof child?.text === "string" ? child.text : "")).join("")
  }
}

function textNode(
  editor: any,
  block: Block,
  type: string,
  markdown: string,
  data: Record<string, unknown>,
): RichElement {
  return {
    id: block.id,
    type,
    underleafType: block.type,
    underleafData: data,
    underleafName: block.name,
    underleafDisabled: block.disabled,
    children: inlineChildren(editor, markdown),
  } as RichElement
}

function blockToPlate(editor: any, block: Block): RichElement {
  const data = block.data as Record<string, unknown>

  if (block.type === "paragraph") {
    return textNode(editor, block, "p", String(data.content ?? ""), data)
  }

  if (block.type === "heading") {
    const level = Math.min(6, Math.max(1, Number(data.level) || 1))
    return textNode(editor, block, `h${level}`, String(data.text ?? ""), data)
  }

  if (block.type === "blockquote") {
    return {
      id: block.id,
      type: "blockquote",
      underleafType: block.type,
      underleafData: data,
      underleafName: block.name,
      underleafDisabled: block.disabled,
      children: [
        {
          type: "p",
          children: inlineChildren(editor, String(data.quote ?? "")),
        },
      ],
    } as RichElement
  }

  if (block.type === "hr") {
    return {
      id: block.id,
      type: "hr",
      underleafType: block.type,
      underleafData: data,
      underleafName: block.name,
      underleafDisabled: block.disabled,
      children: [{ text: "" }],
    } as RichElement
  }

  return {
    id: block.id,
    type: UNDERLEAF_VOID,
    blockType: block.type,
    blockData: data,
    blockName: block.name,
    blockDisabled: block.disabled,
    children: [{ text: "" }],
  } as RichElement
}

function blocksToPlate(editor: any, blocks: Block[]): Value {
  if (blocks.length === 0) {
    return [{ id: crypto.randomUUID(), type: "p", children: [{ text: "" }] }] as Value
  }
  return blocks.map((block) => blockToPlate(editor, block)) as Value
}

function topLevelTextChildren(node: RichElement): any[] {
  if (node.type === "blockquote") {
    const first = node.children?.[0] as RichElement | undefined
    return Array.isArray(first?.children) ? (first.children as any[]) : [{ text: "" }]
  }
  return Array.isArray(node.children) ? (node.children as any[]) : [{ text: "" }]
}

function plateToBlocks(editor: any, value: Value, previous: Block[]): Block[] {
  const previousById = new Map(previous.map((block) => [block.id, block]))
  const next: Block[] = []

  for (const rawNode of value as RichElement[]) {
    const node = rawNode as RichElement
    const id = typeof node.id === "string" && node.id ? node.id : crypto.randomUUID()
    const previousBlock = previousById.get(id)

    if (node.type === UNDERLEAF_VOID && node.blockType) {
      const matchingPrevious = previousBlock?.type === node.blockType ? previousBlock : undefined
      next.push({
        id,
        type: node.blockType,
        name: matchingPrevious?.name ?? node.blockName,
        disabled: matchingPrevious?.disabled ?? node.blockDisabled,
        // Slate does not edit the internals of migration void nodes. Prefer
        // the live domain value so an unrelated Plate text edit can never
        // overwrite a custom block update made by its legacy editor or agent.
        data: (matchingPrevious?.data ?? node.blockData ?? getDefaultData(node.blockType)) as BlockData,
      })
      continue
    }

    if (node.type === "hr") {
      const data = {
        ...(previousBlock?.type === "hr" ? previousBlock.data : getDefaultData("hr")),
        ...(node.underleafData ?? {}),
      } as BlockData
      next.push({
        id,
        type: "hr",
        name: node.underleafName ?? previousBlock?.name,
        disabled: node.underleafDisabled ?? previousBlock?.disabled,
        data,
      })
      continue
    }

    if (typeof node.type === "string" && /^h[1-6]$/.test(node.type)) {
      const level = Number(node.type.slice(1)) as 1 | 2 | 3 | 4 | 5 | 6
      const base = previousBlock?.type === "heading"
        ? previousBlock.data as Record<string, unknown>
        : getDefaultData("heading") as Record<string, unknown>
      next.push({
        id,
        type: "heading",
        name: node.underleafName ?? previousBlock?.name,
        disabled: node.underleafDisabled ?? previousBlock?.disabled,
        data: {
          ...base,
          ...(node.underleafData ?? {}),
          level,
          text: inlineMarkdown(editor, topLevelTextChildren(node)),
        } as BlockData,
      })
      continue
    }

    if (node.type === "blockquote") {
      const base = previousBlock?.type === "blockquote"
        ? previousBlock.data as Record<string, unknown>
        : getDefaultData("blockquote") as Record<string, unknown>
      next.push({
        id,
        type: "blockquote",
        name: node.underleafName ?? previousBlock?.name,
        disabled: node.underleafDisabled ?? previousBlock?.disabled,
        data: {
          ...base,
          ...(node.underleafData ?? {}),
          quote: inlineMarkdown(editor, topLevelTextChildren(node)),
        } as BlockData,
      })
      continue
    }

    const base = previousBlock?.type === "paragraph"
      ? previousBlock.data as Record<string, unknown>
      : getDefaultData("paragraph") as Record<string, unknown>
    next.push({
      id,
      type: "paragraph",
      name: node.underleafName ?? previousBlock?.name,
      disabled: node.underleafDisabled ?? previousBlock?.disabled,
      data: {
        ...base,
        ...(node.underleafData ?? {}),
        content: inlineMarkdown(editor, topLevelTextChildren(node)),
      } as BlockData,
    })
  }

  return next
}

function persistentSignature(blocks: Block[]): string {
  return JSON.stringify(blocks, (_key, value) => {
    if (typeof File !== "undefined" && value instanceof File) {
      return { name: value.name, size: value.size, type: value.type, lastModified: value.lastModified }
    }
    if (typeof Blob !== "undefined" && value instanceof Blob) {
      return { size: value.size, type: value.type }
    }
    return value
  })
}

function FormatToolbar() {
  const editor = useEditorRef()
  const toggle = (mark: string) => {
    const markTransform = (editor.tf as any)[mark]
    if (markTransform?.toggle) markTransform.toggle()
    else editor.tf.toggleMark(mark)
  }
  const setBlock = (type: string) => editor.tf.setNodes({ type } as any)
  const toggleQuote = () => {
    const transform = (editor.tf as any).blockquote?.toggle
    if (typeof transform === "function") transform()
    else setBlock("blockquote")
  }

  return (
    <div className="sticky top-0 z-20 mb-5 flex items-center gap-0.5 rounded-xl border bg-background/90 p-1 shadow-sm backdrop-blur supports-[backdrop-filter]:bg-background/75">
      <Button variant="ghost" size="icon-sm" title="Paragraph" onMouseDown={(event) => event.preventDefault()} onClick={() => setBlock("p")}>
        <span className="text-xs font-semibold">P</span>
      </Button>
      <Button variant="ghost" size="icon-sm" title="Heading 1" onMouseDown={(event) => event.preventDefault()} onClick={() => setBlock("h1")}><TextHOneIcon className="size-4" /></Button>
      <Button variant="ghost" size="icon-sm" title="Heading 2" onMouseDown={(event) => event.preventDefault()} onClick={() => setBlock("h2")}><TextHTwoIcon className="size-4" /></Button>
      <Button variant="ghost" size="icon-sm" title="Heading 3" onMouseDown={(event) => event.preventDefault()} onClick={() => setBlock("h3")}><TextHThreeIcon className="size-4" /></Button>
      <Button variant="ghost" size="icon-sm" title="Quote" onMouseDown={(event) => event.preventDefault()} onClick={toggleQuote}><QuotesIcon className="size-4" /></Button>
      <span className="mx-1 h-5 w-px bg-border" />
      <Button variant="ghost" size="icon-sm" title="Bold" onMouseDown={(event) => event.preventDefault()} onClick={() => toggle("bold")}><TextBIcon className="size-4" /></Button>
      <Button variant="ghost" size="icon-sm" title="Italic" onMouseDown={(event) => event.preventDefault()} onClick={() => toggle("italic")}><TextItalicIcon className="size-4" /></Button>
      <Button variant="ghost" size="icon-sm" title="Underline" onMouseDown={(event) => event.preventDefault()} onClick={() => toggle("underline")}><TextUnderlineIcon className="size-4" /></Button>
      <Button variant="ghost" size="icon-sm" title="Strikethrough" onMouseDown={(event) => event.preventDefault()} onClick={() => toggle("strikethrough")}><TextStrikethroughIcon className="size-4" /></Button>
      <Button variant="ghost" size="icon-sm" title="Inline code" onMouseDown={(event) => event.preventDefault()} onClick={() => toggle("code")}><CodeIcon className="size-4" /></Button>
      <Button variant="ghost" size="icon-sm" title="Highlight" onMouseDown={(event) => event.preventDefault()} onClick={() => toggle("highlight")}><HighlighterCircleIcon className="size-4" /></Button>
    </div>
  )
}

interface SlashState {
  query: string
  topIndex: number
  left: number
  top: number
}

function caretPosition(): { left: number; top: number } {
  const selection = window.getSelection()
  if (!selection || selection.rangeCount === 0) return { left: window.innerWidth / 2 - 160, top: 160 }
  const range = selection.getRangeAt(0).cloneRange()
  range.collapse(false)
  const rect = range.getBoundingClientRect()
  return {
    left: Math.max(12, Math.min(window.innerWidth - 320, rect.left)),
    top: Math.max(12, Math.min(window.innerHeight - 360, rect.bottom + 8)),
  }
}

export interface PlateDocumentEditorProps {
  draftId: string
  blocks: Block[]
  title: string
  onTitleChange: (title: string) => void
  onBlocksChange: (blocks: Block[]) => void
  onBeforeChange?: () => void
  onSelectBlock?: (blockId: string) => void
  renderLegacyBlock?: (block: Block) => ReactNode
}

export function PlateDocumentEditor({
  draftId,
  blocks,
  title,
  onTitleChange,
  onBlocksChange,
  onBeforeChange,
  onSelectBlock,
  renderLegacyBlock,
}: PlateDocumentEditorProps) {
  const blocksRef = useRef(blocks)
  blocksRef.current = blocks
  const lastEmittedSignatureRef = useRef<string | null>(null)
  const slashMenuRef = useRef<SlashCommandMenuHandle>(null)
  const [slash, setSlash] = useState<SlashState | null>(null)

  const editor = usePlateEditor({
    id: `underleaf:${draftId}`,
    plugins: editorPlugins,
    nodeId: {
      idCreator: () => crypto.randomUUID(),
      filterInline: true,
      filterText: true,
      initialValueIds: "if-needed",
    },
    value: (plateEditor) => blocksToPlate(plateEditor, blocks),
  })

  const incomingSignature = useMemo(() => persistentSignature(blocks), [blocks])
  const blocksById = useMemo(() => new Map(blocks.map((block) => [block.id, block])), [blocks])

  useEffect(() => {
    if (!editor) return
    if (lastEmittedSignatureRef.current === incomingSignature) {
      lastEmittedSignatureRef.current = null
      return
    }

    const currentBlocks = plateToBlocks(editor, editor.children as Value, blocksRef.current)
    if (persistentSignature(currentBlocks) === incomingSignature) return

    // External native text edits (agent/import/undo) or structural changes are
    // explicit document replacements. Legacy void-only field edits compare
    // equal above because plateToBlocks reads their live Block[] value by id.
    editor.tf.setValue(blocksToPlate(editor, blocks))
  }, [blocks, editor, incomingSignature])

  const handleValueChange = useCallback(({ value }: { value: Value }) => {
    if (!editor) return
    onBeforeChange?.()
    const nextBlocks = plateToBlocks(editor, value, blocksRef.current)
    blocksRef.current = nextBlocks
    lastEmittedSignatureRef.current = persistentSignature(nextBlocks)
    onBlocksChange(nextBlocks)
  }, [editor, onBeforeChange, onBlocksChange])

  const handleSelectionChange = useCallback(({ editor: currentEditor }: { editor: any }) => {
    const path = currentEditor.selection?.anchor?.path
    if (!Array.isArray(path) || path.length === 0) return
    const top = currentEditor.children[path[0]] as RichElement | undefined
    if (typeof top?.id === "string") onSelectBlock?.(top.id)
    if (slash && path[0] !== slash.topIndex) setSlash(null)
  }, [onSelectBlock, slash])

  const selectSlashCommand = useCallback((item: SlashCommandItem) => {
    if (!editor || !slash) return
    const current = editor.children[slash.topIndex] as RichElement | undefined
    if (!current) {
      setSlash(null)
      return
    }

    const baseData = getDefaultData(item.type) as Record<string, unknown>
    const block: Block = {
      id: typeof current.id === "string" && current.id ? current.id : crypto.randomUUID(),
      type: item.type,
      data: { ...baseData, ...(item.initialData ?? {}) } as BlockData,
    }
    const replacement = blockToPlate(editor, block)
    editor.tf.replaceNodes(replacement as any, { at: [slash.topIndex], select: true })
    setSlash(null)
    requestAnimationFrame(() => editor.tf.focus())
  }, [editor, slash])

  const handleEditorKeyDown = useCallback((event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!editor) return

    if (slash) {
      if (slashMenuRef.current?.handleKeyDown(event)) return

      if (event.key === "Backspace") {
        setSlash((current) => {
          if (!current) return null
          if (current.query.length === 0) return null
          return { ...current, query: current.query.slice(0, -1) }
        })
        return
      }

      if (event.key.length === 1 && !event.metaKey && !event.ctrlKey && !event.altKey) {
        setSlash((current) => current ? { ...current, query: current.query + event.key } : current)
      }
      return
    }

    if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey) return
    const path = editor.selection?.anchor?.path
    if (!Array.isArray(path) || path.length === 0) return
    const topIndex = path[0]
    const current = editor.children[topIndex] as RichElement | undefined
    if (!current || current.type !== "p") return
    const currentText = editor.api.string([topIndex])
    if (currentText.trim().length > 0) return

    requestAnimationFrame(() => {
      const position = caretPosition()
      setSlash({ query: "", topIndex, ...position })
    })
  }, [editor, slash])

  if (!editor) return null

  return (
    <BridgeContext.Provider value={{ renderLegacyBlock, blocksById }}>
      <Plate editor={editor} onValueChange={handleValueChange as any} onSelectionChange={handleSelectionChange as any}>
        <div className="h-full overflow-y-auto bg-background">
          <div className="mx-auto min-h-full w-full max-w-[860px] px-5 pb-40 pt-12 sm:px-8 md:px-12 lg:px-16">
            <input
              value={title}
              onChange={(event) => onTitleChange(event.target.value.slice(0, 100))}
              placeholder="Untitled"
              aria-label="Document title"
              className="mb-8 w-full border-0 bg-transparent p-0 text-5xl font-bold tracking-tight text-foreground outline-none placeholder:text-muted-foreground/35"
            />
            <FormatToolbar />
            <PlateContent
              className="min-h-[60vh] w-full outline-none selection:bg-primary/20 [&_[data-slate-placeholder]]:text-muted-foreground/45"
              placeholder="Type '/' for commands or just start writing…"
              spellCheck
              onKeyDown={handleEditorKeyDown}
            />
          </div>
        </div>

        {slash && (
          <div
            className="fixed z-[80]"
            style={{ left: slash.left, top: slash.top }}
            onMouseDown={(event) => event.preventDefault()}
          >
            <SlashCommandMenu
              ref={slashMenuRef}
              query={slash.query}
              onSelect={selectSlashCommand}
              onClose={() => setSlash(null)}
            />
          </div>
        )}
      </Plate>
    </BridgeContext.Provider>
  )
}
