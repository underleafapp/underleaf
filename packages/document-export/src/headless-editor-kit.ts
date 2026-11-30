import {
  BaseBlockquotePlugin,
  BaseBoldPlugin,
  BaseCodePlugin,
  BaseH1Plugin,
  BaseH2Plugin,
  BaseH3Plugin,
  BaseH4Plugin,
  BaseH5Plugin,
  BaseH6Plugin,
  BaseHighlightPlugin,
  BaseHorizontalRulePlugin,
  BaseItalicPlugin,
  BaseKbdPlugin,
  BaseStrikethroughPlugin,
  BaseSubscriptPlugin,
  BaseSuperscriptPlugin,
  BaseUnderlinePlugin,
} from "@platejs/basic-nodes"
import {
  BaseFontBackgroundColorPlugin,
  BaseFontColorPlugin,
  BaseFontFamilyPlugin,
  BaseFontSizePlugin,
  BaseLineHeightPlugin,
  BaseTextAlignPlugin,
} from "@platejs/basic-styles"
import { BaseCaptionPlugin } from "@platejs/caption"
import { BaseCodeBlockPlugin, BaseCodeLinePlugin, BaseCodeSyntaxPlugin } from "@platejs/code-block"
import { BaseDatePlugin } from "@platejs/date"
import { BaseIndentPlugin } from "@platejs/indent"
import { BaseLinkPlugin } from "@platejs/link"
import { BaseColumnItemPlugin, BaseColumnPlugin } from "@platejs/layout"
import {
  BaseAudioPlugin,
  BaseFilePlugin,
  BaseImagePlugin,
  BaseMediaEmbedPlugin,
  BasePlaceholderPlugin,
  BaseVideoPlugin,
} from "@platejs/media"
import { BaseListPlugin } from "@platejs/list"
import { BaseCalloutPlugin } from "@platejs/callout"
import { BaseTableCellHeaderPlugin, BaseTableCellPlugin, BaseTablePlugin, BaseTableRowPlugin } from "@platejs/table"
import { BaseTogglePlugin } from "@platejs/toggle"
import { BaseTocPlugin } from "@platejs/toc"
import { BaseParagraphPlugin, createSlatePlugin, KEYS, type AnyPluginConfig } from "platejs"
import { common, createLowlight } from "lowlight"
import { HEADLESS_MARKDOWN_KIT } from "./markdown-plugin"
import { htmlCellProperties, htmlRowProperties, htmlTableProperties } from "./html-node-properties"
import { TableCellElementStatic, TableCellHeaderElementStatic, TableElementStatic, TableRowElementStatic } from "./table-elements-static"
import { ImageElementStatic } from "./media-element-static"
import { BibliographyElementStatic, CiteElementStatic, RefElementStatic } from "./reference-elements-static"
import { TheoremElementStatic } from "./theorem-element-static"
import { EntryElementStatic } from "./entry-element-static"
import { PlotElementStatic } from "./plot-element-static"
import {
  CalloutElementStatic,
  CalloutElementDocx,
  ChartElementStatic,
  CodeBlockElementStatic,
  CodeLineElementStatic,
  CodeSyntaxLeafStatic,
  CodeSyntaxLeafDocx,
  AudioElementStatic,
  AudioElementDocx,
  ColumnElementStatic,
  ColumnElementDocx,
  ColumnGroupElementStatic,
  ColumnGroupElementDocx,
  DateElementStatic,
  DrawingElementStatic,
  EquationElementDocx,
  FileElementStatic,
  HeadlessCodeBlockPluginDocx,
  HeadlessCodeLinePluginDocx,
  HeadlessEquationPlugin,
  HeadlessInlineEquationPlugin,
  HrElementStatic,
  InlineEquationElementDocx,
  ListBelowNodeStatic,
  MediaEmbedElementStatic,
  MediaEmbedElementDocx,
  MermaidElementStatic,
  PageBreakElementStatic,
  PageBreakElementDocx,
  PlaceholderElementStatic,
  TocElementStatic,
  TocElementDocx,
  ToggleElementStatic,
  ToggleElementDocx,
  VideoElementStatic,
  VideoElementDocx,
  LinkElementStatic,
} from "./headless-static-elements"

const lowlight = createLowlight(common)
const fontTargets = [KEYS.p, ...KEYS.heading, KEYS.blockquote, KEYS.callout, KEYS.td, KEYS.th, KEYS.li]
const indentTargets = [...KEYS.heading, KEYS.p, KEYS.blockquote, KEYS.codeBlock, KEYS.toggle]

const pageBreakPlugin = createSlatePlugin({
  key: "pagebreak",
  node: { isElement: true, isVoid: true },
}).withComponent(PageBreakElementStatic)
const mermaidPlugin = createSlatePlugin({ key: "mermaid", node: { isElement: true, isVoid: true } }).withComponent(MermaidElementStatic)
const drawingPlugin = createSlatePlugin({ key: "drawing", node: { isElement: true, isVoid: true } }).withComponent(DrawingElementStatic)
const chartPlugin = createSlatePlugin({ key: "barchart", node: { isElement: true, isVoid: true } }).withComponent(ChartElementStatic)
const plotPlugin = createSlatePlugin({ key: "plot", node: { isElement: true, isVoid: true } }).withComponent(PlotElementStatic)
const refPlugin = createSlatePlugin({ key: "ref", node: { isElement: true, isInline: true, isVoid: true } }).withComponent(RefElementStatic)
const citePlugin = createSlatePlugin({ key: "cite", node: { isElement: true, isInline: true, isVoid: true } }).withComponent(CiteElementStatic)
const bibliographyPlugin = createSlatePlugin({ key: "bibliography", node: { isElement: true, isVoid: true } }).withComponent(BibliographyElementStatic)
const theoremPlugin = createSlatePlugin({ key: "theorem", node: { isElement: true } }).withComponent(TheoremElementStatic)
const entryPlugin = createSlatePlugin({ key: "entry", node: { isElement: true, isVoid: true } }).withComponent(EntryElementStatic)

export const HEADLESS_STATIC_EDITOR_KIT: readonly AnyPluginConfig[] = [
  BaseParagraphPlugin,
  BaseH1Plugin,
  BaseH2Plugin,
  BaseH3Plugin,
  BaseH4Plugin,
  BaseH5Plugin,
  BaseH6Plugin,
  BaseBlockquotePlugin,
  BaseHorizontalRulePlugin.withComponent(HrElementStatic),
  BaseCodeBlockPlugin.configure({ node: { component: CodeBlockElementStatic }, options: { defaultLanguage: "auto", lowlight } }),
  BaseCodeLinePlugin.withComponent(CodeLineElementStatic),
  BaseCodeSyntaxPlugin.withComponent(CodeSyntaxLeafStatic),
  BaseTablePlugin.configure({ parsers: { html: { deserializer: { parse: ({ element }) => htmlTableProperties(element) } } } }).withComponent(TableElementStatic),
  BaseTableRowPlugin.configure({ parsers: { html: { deserializer: { parse: ({ element }) => htmlRowProperties(element) } } } }).withComponent(TableRowElementStatic),
  BaseTableCellPlugin.configure({ node: { dangerouslyAllowAttributes: [] }, parsers: { html: { deserializer: { parse: ({ element }) => htmlCellProperties(element) } } } }).withComponent(TableCellElementStatic),
  BaseTableCellHeaderPlugin.configure({ node: { dangerouslyAllowAttributes: [] }, parsers: { html: { deserializer: { parse: ({ element }) => htmlCellProperties(element) } } } }).withComponent(TableCellHeaderElementStatic),
  BaseTogglePlugin.withComponent(ToggleElementStatic),
  BaseTocPlugin.withComponent(TocElementStatic),
  BaseImagePlugin.withComponent(ImageElementStatic),
  BaseVideoPlugin.withComponent(VideoElementStatic),
  BaseAudioPlugin.withComponent(AudioElementStatic),
  BaseFilePlugin.withComponent(FileElementStatic),
  BaseCaptionPlugin.configure({ options: { query: { allow: [KEYS.img, KEYS.video, KEYS.audio, KEYS.file, KEYS.mediaEmbed] } } }),
  BaseMediaEmbedPlugin.withComponent(MediaEmbedElementStatic),
  BasePlaceholderPlugin.withComponent(PlaceholderElementStatic),
  BaseColumnPlugin.withComponent(ColumnGroupElementStatic),
  BaseColumnItemPlugin.withComponent(ColumnElementStatic),
  HeadlessInlineEquationPlugin,
  HeadlessEquationPlugin,
  BaseDatePlugin.withComponent(DateElementStatic),
  BaseLinkPlugin.withComponent(LinkElementStatic),
  pageBreakPlugin,
  mermaidPlugin,
  drawingPlugin,
  chartPlugin,
  plotPlugin,
  refPlugin,
  citePlugin,
  bibliographyPlugin,
  theoremPlugin,
  entryPlugin,
  BaseCalloutPlugin.withComponent(CalloutElementStatic),
  BaseBoldPlugin,
  BaseItalicPlugin,
  BaseUnderlinePlugin,
  BaseCodePlugin,
  BaseStrikethroughPlugin,
  BaseSubscriptPlugin,
  BaseSuperscriptPlugin,
  BaseHighlightPlugin,
  BaseKbdPlugin,
  BaseFontColorPlugin.configure({ inject: { targetPlugins: fontTargets } }),
  BaseFontBackgroundColorPlugin.configure({ inject: { targetPlugins: fontTargets } }),
  BaseFontSizePlugin.configure({ inject: { targetPlugins: fontTargets } }),
  BaseFontFamilyPlugin.configure({ inject: { targetPlugins: fontTargets } }),
  BaseIndentPlugin.configure({ inject: { targetPlugins: indentTargets }, options: { offset: 24 } }),
  BaseListPlugin.configure({ inject: { targetPlugins: [...KEYS.heading, KEYS.p, KEYS.blockquote, KEYS.codeBlock, KEYS.toggle] }, render: { belowNodes: ListBelowNodeStatic } }),
  BaseTextAlignPlugin.configure({ inject: { nodeProps: { defaultNodeValue: "start", nodeKey: "align", styleKey: "textAlign", validNodeValues: ["start", "left", "center", "right", "end", "justify"] }, targetPlugins: [...KEYS.heading, KEYS.p, KEYS.img, KEYS.mediaEmbed] } }),
  BaseLineHeightPlugin.configure({ inject: { nodeProps: { defaultNodeValue: 1.5, validNodeValues: [1, 1.2, 1.5, 2, 3] }, targetPlugins: [...KEYS.heading, KEYS.p] } }),
  ...HEADLESS_MARKDOWN_KIT,
]

/** Word output replaces HTML-only MathML and code styling with portable text runs. */
// Kit construction only clones plugin definitions; it registers no global
// handlers. Keep the Word renderer out of bundles that only use HTML/Markdown.
export const HEADLESS_STATIC_DOCX_EDITOR_KIT: readonly AnyPluginConfig[] = /* @__PURE__ */ (() => [
  ...HEADLESS_STATIC_EDITOR_KIT,
  BaseVideoPlugin.withComponent(VideoElementDocx),
  BaseAudioPlugin.withComponent(AudioElementDocx),
  BaseMediaEmbedPlugin.withComponent(MediaEmbedElementDocx),
  BaseTogglePlugin.withComponent(ToggleElementDocx),
  BaseTocPlugin.withComponent(TocElementDocx),
  BaseColumnPlugin.withComponent(ColumnGroupElementDocx),
  BaseColumnItemPlugin.withComponent(ColumnElementDocx),
  pageBreakPlugin.withComponent(PageBreakElementDocx),
  HeadlessCodeBlockPluginDocx,
  HeadlessCodeLinePluginDocx,
  BaseCalloutPlugin.withComponent(CalloutElementDocx),
  BaseCodeSyntaxPlugin.withComponent(CodeSyntaxLeafDocx),
  HeadlessInlineEquationPlugin.withComponent(InlineEquationElementDocx),
  HeadlessEquationPlugin.withComponent(EquationElementDocx),
])()
