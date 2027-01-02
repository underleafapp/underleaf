/**
 * What a copy from the editor gives other apps: plain text with math as TeX, code, diagrams and tables kept, and
 * clean semantic HTML (headings, lists, tables, links, marks, footnotes) instead of the editor's own DOM. Copy and
 * paste inside Underleaf still uses the editor's own fragment.
 */

type Node = Record<string, unknown> & { type?: string; text?: string; children?: Node[] }

const BLOCK_HEADINGS = /^h([1-6])$/

function kids(node: Node): Node[] {
  return Array.isArray(node.children) ? node.children : []
}

function captionString(node: Node): string {
  const caption = node.caption
  if (typeof caption === "string") return caption
  return Array.isArray(caption) ? caption.map((part) => inlineText(part as Node)).join("") : ""
}

/** A block's inline content as text: inline math as `$…$`, footnote marks as `[^label]`. */
function inlineText(node: Node): string {
  if (typeof node.text === "string") return node.text
  if (node.type === "inline_equation") return `$${String(node.texExpression ?? "")}$`
  if (node.type === "footnoteReference") return `[^${String(node.identifier ?? "")}]`
  return kids(node).map(inlineText).join("")
}

function hasText(node: Node): boolean {
  return kids(node).some((child) => typeof child.text === "string")
}

const ORDERED = new Set(["decimal", "lower-alpha", "upper-alpha", "lower-roman", "upper-roman"])

function orderedStart(node: Node): number {
  const raw = listNumberOf(node)
  const n = Number(raw)
  return Number.isInteger(n) && n > 0 ? n : 1
}

function listNumberOf(node: Node): unknown {
  return node.listRestart ?? node.listStart ?? node.listRestartPolite
}

function listPrefix(node: Node, number?: number): string {
  const style = node.listStyleType
  if (typeof style !== "string") return ""
  const indent = "  ".repeat(Math.max(0, Number(node.indent ?? 1) - 1))
  if (style === "todo") return `${indent}- [${node.checked ? "x" : " "}] `
  return `${indent}${ORDERED.has(style) ? `${number ?? orderedStart(node)}.` : "-"} `
}

/** Keys of a record block (`entry`) that are settings or pictures, not printed text. */
const ENTRY_NON_TEXT = new Set(["type", "id", "kind", "variant", "children", "logo", "image", "url", "dateLine"])

/** A record block keeps its text in named fields: one line per field, a row's parts side by side. */
function entryLines(value: unknown): string[] {
  if (typeof value === "string") return value.trim() ? [value.trim()] : []
  if (Array.isArray(value)) return value.flatMap(entryLines)
  if (!value || typeof value !== "object") return []
  const fields = Object.entries(value as Record<string, unknown>).filter(([key]) => !ENTRY_NON_TEXT.has(key))
  const row = fields.flatMap(([, field]) => (typeof field === "string" && field.trim() ? [field.trim()] : [])).join(" — ")
  return [...(row ? [row] : []), ...fields.flatMap(([, field]) => (typeof field === "string" ? [] : entryLines(field)))]
}

function blockText(node: Node, listNumber?: number): string {
  const type = node.type ?? ""
  if (type === "entry") {
    const fields = Object.entries(node).filter(([key]) => !ENTRY_NON_TEXT.has(key))
    return fields.flatMap(([, field]) => (typeof field === "string" ? entryLines(field) : [entryLines(field).join("\n")].filter(Boolean))).join("\n\n")
  }
  if (type === "equation") return `$$\n${String(node.texExpression ?? "")}\n$$`
  if (type === "code_block") return `\`\`\`${typeof node.lang === "string" ? node.lang : ""}\n${kids(node).map(inlineText).join("\n")}\n\`\`\``
  if (type === "mermaid" || type === "terminal") return `\`\`\`${type}\n${String(node.source ?? "")}\n\`\`\`${captionString(node) ? `\n${captionString(node)}` : ""}`
  if (type === "table") return kids(node).map((row) => kids(row).map((cell) => kids(cell).map((child) => blockText(child)).join(" ").replace(/\s*\n\s*/g, " ")).join("\t")).join("\n")
  if (type === "img") return captionString(node) || String(node.alt ?? "")
  if (type === "footnoteDefinition") return `[^${String(node.identifier ?? "")}]: ${kids(node).map((child) => (hasText(child) || typeof child.text === "string" ? inlineText(child) : blockText(child))).join(" ")}`
  if (type === "hr") return "---"
  if (type === "pagebreak" || type === "toc") return ""
  if (hasText(node)) {
    const heading = BLOCK_HEADINGS.exec(type)
    return `${heading ? `${"#".repeat(Number(heading[1]))} ` : type === "blockquote" ? "> " : listPrefix(node, listNumber)}${inlineText(node)}`
  }
  const inner = kids(node).map((child) => blockText(child)).filter((text) => text !== "")
  return type === "blockquote" ? inner.map((text) => text.replace(/^/gm, "> ")).join("\n>\n") : inner.join("\n\n")
}

export function fragmentToText(fragment: readonly unknown[]): string {
  const nodes = fragment as Node[]
  const counters = new Map<number, number>()
  const blocks = nodes.map((node) => {
    if (typeof node.text === "string") return node.text
    const style = node.listStyleType
    if (typeof style !== "string" || !hasText(node)) {
      counters.clear()
      return blockText(node)
    }
    const indent = Math.max(1, Number(node.indent ?? 1))
    for (const level of [...counters.keys()]) if (level > indent) counters.delete(level)
    if (!ORDERED.has(style)) {
      counters.delete(indent)
      return blockText(node)
    }
    const explicit = listNumberOf(node)
    const next = explicit !== undefined ? orderedStart(node) : (counters.get(indent) ?? 0) + 1
    counters.set(indent, next)
    return blockText(node, next)
  })
  // Lines of one list stay together; other blocks are separated by a blank line.
  let out = ""
  blocks.forEach((text, index) => {
    if (index > 0) out += listPrefix(nodes[index]) && listPrefix(nodes[index - 1]) ? "\n" : "\n\n"
    out += text
  })
  return out.replace(/\n{3,}/g, "\n\n")
}

const escape = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")

function safeHref(value: unknown): string | null {
  if (typeof value !== "string") return null
  return /^(?:https?:|mailto:|#)/i.test(value.trim()) ? value.trim() : null
}

function safeImageSrc(value: unknown): string | null {
  if (typeof value !== "string") return null
  const trimmed = value.trim()
  if (/^(?:https?:|data:image\/(?:png|jpeg|jpg|gif|webp|avif);)/i.test(trimmed)) return trimmed
  if (!/^[a-z][a-z0-9+.-]*:/i.test(trimmed) && !trimmed.startsWith("//")) return trimmed
  return null
}

function inlineHtml(node: Node): string {
  if (typeof node.text === "string") {
    let html = escape(node.text)
    if (node.code) html = `<code>${html}</code>`
    if (node.kbd) html = `<kbd>${html}</kbd>`
    if (node.bold) html = `<strong>${html}</strong>`
    if (node.italic) html = `<em>${html}</em>`
    if (node.underline) html = `<u>${html}</u>`
    if (node.strikethrough) html = `<s>${html}</s>`
    if (node.subscript) html = `<sub>${html}</sub>`
    if (node.superscript) html = `<sup>${html}</sup>`
    if (node.highlight && !node.backgroundColor) html = `<mark>${html}</mark>`
    const styles: string[] = []
    if (typeof node.color === "string" && node.color.trim()) styles.push(`color:${escape(node.color.trim())}`)
    if (typeof node.backgroundColor === "string" && node.backgroundColor.trim()) styles.push(`background-color:${escape(node.backgroundColor.trim())}`)
    if (styles.length > 0) html = `<span style="${styles.join(";")}">${html}</span>`
    return html
  }
  if (node.type === "inline_equation") return `<span class="math inline">\\(${escape(String(node.texExpression ?? ""))}\\)</span>`
  if (node.type === "footnoteReference") {
    const label = escape(String(node.identifier ?? ""))
    return `<sup class="footnote-ref"><a href="#fn-${label}" id="fnref-${label}">${label}</a></sup>`
  }
  const inner = kids(node).map(inlineHtml).join("")
  if (node.type === "a") {
    const href = safeHref(node.url)
    return href ? `<a href="${escape(href)}">${inner}</a>` : inner
  }
  return inner
}

function blockHtml(node: Node): string {
  const type = node.type ?? ""
  if (type === "entry") {
    const text = blockText(node)
    return text ? text.split(/\n{2,}/).map((part) => `<p>${escape(part)}</p>`).join("") : ""
  }
  if (type === "equation") return `<p class="math display">\\[${escape(String(node.texExpression ?? ""))}\\]</p>`
  if (type === "code_block") return `<pre><code${typeof node.lang === "string" && node.lang ? ` class="language-${escape(node.lang)}"` : ""}>${escape(kids(node).map(inlineText).join("\n"))}</code></pre>`
  if (type === "mermaid" || type === "terminal") return `<pre><code class="language-${type}">${escape(String(node.source ?? ""))}</code></pre>${captionString(node) ? `<p>${escape(captionString(node))}</p>` : ""}`
  if (type === "table") {
    const rows = kids(node).map((row) => `<tr>${kids(row).map((cell) => {
      const tag = cell.type === "th" ? "th" : "td"
      const attrs: string[] = []
      const colSpan = Number(cell.colSpan)
      const rowSpan = Number(cell.rowSpan)
      if (Number.isInteger(colSpan) && colSpan > 1) attrs.push(`colspan="${colSpan}"`)
      if (Number.isInteger(rowSpan) && rowSpan > 1) attrs.push(`rowspan="${rowSpan}"`)
      const styles: string[] = []
      if (typeof cell.background === "string" && cell.background.trim()) styles.push(`background-color:${escape(cell.background.trim())}`)
      if (typeof cell.align === "string" && /^(?:left|center|right|justify)$/.test(cell.align)) styles.push(`text-align:${cell.align}`)
      if (styles.length > 0) attrs.push(`style="${styles.join(";")}"`)
      return `<${tag}${attrs.length ? ` ${attrs.join(" ")}` : ""}>${listsHtml(kids(cell))}</${tag}>`
    }).join("")}</tr>`)
    const caption = captionString(node)
    return `<table>${caption ? `<caption>${escape(caption)}</caption>` : ""}${rows.join("")}</table>`
  }
  if (type === "img") {
    const src = safeImageSrc(node.url ?? node.imageUrl) ?? ""
    const caption = captionString(node)
    const img = src ? `<img src="${escape(src)}" alt="${escape(String(node.alt ?? caption))}">` : ""
    return img || caption ? `<figure>${img}${caption ? `<figcaption>${escape(caption)}</figcaption>` : ""}</figure>` : ""
  }
  if (type === "hr") return "<hr>"
  if (type === "pagebreak" || type === "toc" || type === "footnoteDefinition") return ""
  if (hasText(node)) {
    const heading = BLOCK_HEADINGS.exec(type)
    const tag = heading ? `h${heading[1]}` : type === "blockquote" ? "blockquote" : "p"
    return `<${tag}>${inlineHtml(node)}</${tag}>`
  }
  const inner = type === "blockquote" ? listsHtml(kids(node)) : kids(node).map(blockHtml).join("")
  return type === "blockquote" ? `<blockquote>${inner}</blockquote>` : inner
}

/** Consecutive list paragraphs become nested `<ul>`/`<ol>` by their indent. */
function listsHtml(nodes: Node[]): string {
  let html = ""
  const open: { tag: string; indent: number }[] = []
  const close = (to: number) => {
    while (open.length > to) html += `</li></${open.pop()!.tag}>`
  }
  for (const node of nodes) {
    const style = typeof node.listStyleType === "string" ? node.listStyleType : null
    if (!style || !hasText(node)) {
      close(0)
      html += blockHtml(node)
      continue
    }
    const tag = style === "disc" || style === "circle" || style === "square" || style === "todo" ? "ul" : "ol"
    const indent = Math.max(1, Number(node.indent ?? 1))
    while (open.length > 0 && open[open.length - 1].indent > indent) html += `</li></${open.pop()!.tag}>`
    const top = open[open.length - 1]
    if (top && top.indent === indent && top.tag !== tag) html += `</li></${open.pop()!.tag}>`
    const current = open[open.length - 1]
    const newList = !current || current.indent < indent
    if (newList) {
      const start = tag === "ol" ? orderedStart(node) : 1
      html += `<${tag}${tag === "ol" && start !== 1 ? ` start="${start}"` : ""}>`
      open.push({ tag, indent })
    } else html += "</li>"
    const box = style === "todo" ? `<input type="checkbox" disabled${node.checked ? " checked" : ""}> ` : ""
    const restart = listNumberOf(node)
    const value = tag === "ol" && !newList && restart !== undefined ? ` value="${orderedStart(node)}"` : ""
    html += `<li${value}>${box}${inlineHtml(node)}`
  }
  close(0)
  return html
}

export function fragmentToHtml(fragment: readonly unknown[]): string {
  const nodes = fragment as Node[]
  const notes: Node[] = []
  const collect = (list: Node[]) => list.forEach((node) => { if (node.type === "footnoteDefinition") notes.push(node); else collect(kids(node)) })
  collect(nodes)
  const body = listsHtml(nodes)
  const footnotes = notes.length === 0 ? "" : `<section class="footnotes"><hr><ol>${notes.map((note) => {
    const label = escape(String(note.identifier ?? ""))
    const text = kids(note).map((child) => (hasText(child) || typeof child.text === "string" ? inlineHtml(child) : kids(child).map(inlineHtml).join(""))).join(" ")
    return `<li id="fn-${label}">${text} <a href="#fnref-${label}">↩</a></li>`
  }).join("")}</ol></section>`
  return `<meta charset="utf-8">${body}${footnotes}`
}
