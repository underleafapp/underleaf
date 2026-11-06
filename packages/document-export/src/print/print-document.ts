import type { AnyPluginConfig, Value } from "platejs"
import { PlateStatic } from "platejs/static"
import { createElement } from "react"
import { ensureContentIds } from "@underleaf/document-core/identity"
import { parseFrontMatter, type FrontMatter } from "@underleaf/document-core/front-matter"
import type { PublishingSettings, VariableDefinition } from "@underleaf/document-core/schema"
import { canonicalizeForCodec } from "../document-ir"
import { createEditorCodecContext } from "../editor-codec-context"
import { resolveFontFamily } from "../fonts"
import { isNodeRecord } from "../node-utils"
import { buildVariableContext, resolveBlockData, resolveVariables } from "../variables"
import { buildPrintCss } from "./print-css"
import { attachPrintContext, createPrintContext } from "./print-context"
import { escapeHtml, normalizeCoverPageConfig, renderCoverHtml, renderFrontMatterHtml, type CoverPageConfig } from "./print-front"
import { HEADLESS_PRINT_EDITOR_KIT } from "./print-kit"
import { PAGE_FEATURES_CSS, preparePrintValue } from "./page-features"

export interface PrintableDocument {
  title: string
  content: readonly unknown[]
  publishing?: PublishingSettings
  variables?: readonly VariableDefinition[]
}

export interface RenderPrintHtmlOptions {
  /** `@font-face` rules for the document's fonts (data URLs or reachable URLs). */
  fontCss?: string
  /** Extra CSS appended after the design system, e.g. editor screen chrome. */
  extraCss?: string
  plugins?: readonly AnyPluginConfig[]
}

export interface PrintHtml {
  html: string
  /** The body fragment alone, for hosts that bring their own <head>. */
  body: string
  css: string
  title: string
  hasCover: boolean
}

function frontMatterAuthorNames(frontMatter: FrontMatter): string {
  const names = (frontMatter.authors ?? []).map((author) => author.name)
  if (names.length <= 1) return names.join("")
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`
}

/** An empty cover field falls back to the front matter's value, as in the Typst renderer. */
function coverWithFrontMatter(cover: CoverPageConfig | undefined, frontMatter: FrontMatter | undefined): CoverPageConfig | undefined {
  if (!cover || !frontMatter) return cover
  const merged: CoverPageConfig = { ...cover }
  const fill = (key: "title" | "author" | "subject" | "date", value: string | undefined) => {
    if (!merged[key]?.trim() && value?.trim()) merged[key] = value.trim()
  }
  fill("title", frontMatter.title)
  fill("author", frontMatterAuthorNames(frontMatter))
  fill("subject", frontMatter.subtitle)
  fill("date", frontMatter.date)
  return merged
}

function resolveFonts(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(resolveFonts)
  if (!isNodeRecord(node)) return node
  // Digits in family names (for example Source Serif 4) require CSS quotes.
  const family = typeof node.fontFamily === "string" ? resolveFontFamily(node.fontFamily) : undefined
  return {
    ...node,
    ...(family ? { fontFamily: `"${family}"` } : {}),
    ...(Array.isArray(node.children) ? { children: node.children.map(resolveFonts) } : {}),
  }
}

/** Header rows (every cell a th) become a <thead>, which repeats on each page a table spans. */
function liftTableHeaders(html: string): string {
  return html.replace(/<tbody([^>]*)>((?:<tr\b[^>]*>(?:(?!<\/tr>)[\s\S])*<\/tr>))/g, (match, attrs: string, row: string) => {
    if (/<td\b/.test(row) || !/<th\b/.test(row)) return match
    return `<thead>${row}</thead><tbody${attrs}>`
  })
}

/** Classes stay (KaTeX's markup needs them; editor utility classes have no rules here). */
function cleanStaticMarkup(html: string): string {
  return html
    .replace(/<([a-z][\w-]*)([^>]*\sdata-block-id="([^"]*)"[^>]*)>/gi, (tag, name: string, attrs: string, id: string) => (/\sid=/.test(attrs) ? tag : `<${name} id="block-${id}"${attrs}>`))
    .replace(/ data-(?:slate-[a-z-]+|testid)="[^"]*"/g, "")
    .replace(/ contenteditable="false"/g, "")
}

/**
 * A document → one self-contained print HTML page: the design-system
 * stylesheet, the cover page, the front matter and the body rendered by the
 * same static block components as the HTML export. Chromium (natively or
 * through Paged.js) turns it into pages.
 */
export async function renderPrintHtml(document: PrintableDocument, options: RenderPrintHtmlOptions = {}): Promise<PrintHtml> {
  const publishing: PublishingSettings = document.publishing ?? {}
  const frontMatter = parseFrontMatter(publishing.frontMatter)
  const cover = coverWithFrontMatter(normalizeCoverPageConfig(publishing.coverPage), frontMatter)
  const variables = [...(document.variables ?? [])]
  const variableContext = buildVariableContext(cover ?? null, variables)
  const title = resolveVariables(document.title || "Untitled document", variableContext)

  const resolved = resolveBlockData({ content: document.content }, variableContext).content as Value
  const value = ensureContentIds(canonicalizeForCodec(resolved)) as Value
  const printContext = createPrintContext(value, publishing, title)
  const prepared = preparePrintValue(resolveFonts(value) as Value, printContext.numbering)
  const editor = createEditorCodecContext(prepared, options.plugins ?? HEADLESS_PRINT_EDITOR_KIT).editor
  attachPrintContext(editor, printContext)
  const { renderStaticHtml } = await import("../react-server")
  const blocks = liftTableHeaders(cleanStaticMarkup(renderStaticHtml(createElement(PlateStatic, { editor }))))

  const hasCover = cover?.enabled === true
  const coverHtml = hasCover ? renderCoverHtml(resolveBlockData(cover as Record<string, unknown>, variableContext) as CoverPageConfig, resolveFontFamily(cover.fontFamily)) : ""
  const frontHtml = renderFrontMatterHtml(frontMatter ? resolveBlockData(frontMatter as Record<string, unknown>, variableContext) as FrontMatter : undefined)
  const css = `${buildPrintCss(publishing, { title, hasCover })}\n${PAGE_FEATURES_CSS}`
  const body = `${coverHtml}<main class="ul-body">${frontHtml}${blocks}</main>`
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${escapeHtml(title)}</title>
<style>${options.fontCss ?? ""}</style>
<style>${css}${options.extraCss ?? ""}</style>
</head>
<body>
${body}
</body>
</html>`
  return { html, body, css, title, hasCover }
}
