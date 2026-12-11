import { BRACED_KEY, PLAIN_KEY, SENTINEL_PATTERN, isRecord, type Json } from "./underleaf-md-shared"

/**
 * Inline half of the Underleaf Markdown serializer. Every function returns
 * null when the content has no faithful Markdown spelling, and the caller then
 * keeps the whole block as an `underleaf` JSON fence.
 */

const SUPPORTED_MARKS = ["bold", "italic", "strikethrough"] as const
const MARK_DELIMITER: Record<(typeof SUPPORTED_MARKS)[number], string> = { bold: "**", italic: "*", strikethrough: "~~" }
const WORD = /[\p{L}\p{N}]/u
/** A following character that would extend a bare `@key`: a word character, or `:.-` before one. */
const KEY_CONTINUES = /^(?:[\p{L}\p{N}_]|[:.-][\p{L}\p{N}_])/u
const ENTITY = /&(?:#\d+|#x[0-9a-f]+|[a-z][a-z0-9]*);/iy

function hasOnly(node: Json, allowed: readonly string[]): boolean {
  return Object.keys(node).every((key) => allowed.includes(key))
}

function isVoidChildren(node: Json): boolean {
  const children = node.children
  return Array.isArray(children) && children.length === 1 && isRecord(children[0]) && children[0].text === "" && hasOnly(children[0], ["text"])
}

/** Backslash-escape text so Markdown reads it back as the same characters. */
export function escapeText(text: string, previous = ""): string {
  let result = ""
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]!
    const before = index === 0 ? previous : text[index - 1]!
    const after = text[index + 1] ?? ""
    // `]` needs no escape once `[` has one (nothing can open a link), and an
    // escaped `\[ … \]` pair would read back as LaTeX display math.
    if ("\\`*[<{}$~".includes(char)) result += `\\${char}`
    else if (char === "_") result += WORD.test(before) && WORD.test(after) ? "_" : "\\_"
    else if (char === "@") result += before && WORD.test(before) ? "@" : "\\@"
    else if (char === "&") {
      ENTITY.lastIndex = index
      result += ENTITY.test(text) ? "\\&" : "&"
    }
    else if (char === "\n") result += "\\\n"
    else result += char
  }
  return result
}

/** Escape the characters that would turn the start of a line into block syntax. */
export function escapeLineStart(line: string): string {
  if (/^(?:Table:)/.test(line)) return `Table\\:${line.slice(6)}`
  // A leading ":" after a table reads as its pandoc caption.
  if (/^[#>+=:-]/.test(line)) return `\\${line}`
  const ordered = /^(\d+)([.)])/.exec(line)
  return ordered ? `${ordered[1]}\\${line.slice(ordered[1]!.length)}` : line
}

export function linkDestination(url: string): string | null {
  if (!url || /[\n\r\uE000-\uE00F]/.test(url)) return null
  if (/[\s()<>]/.test(url)) return /[<>\\]/.test(url) ? null : `<${url}>`
  return url
}

export function citationItem(key: string, braced: boolean): string {
  return braced || !PLAIN_KEY.test(key) ? `@{${key}}` : `@${key}`
}

function safeLocator(locator: string): boolean {
  return !/[\];\n\r{}\\\uE000-\uE00F]/.test(locator) && locator === locator.trim()
}

interface Neighbors { previous: string; next: string }

function inlineElement(node: Json, neighbors: Neighbors): string | null {
  switch (node.type) {
    case "a": {
      if (!hasOnly(node, ["id", "type", "url", "title", "children"]) || typeof node.url !== "string") return null
      const destination = linkDestination(node.url)
      const text = serializeInline(node.children as unknown[])
      if (!destination || !text) return null
      const title = node.title === undefined ? "" : typeof node.title === "string" && !/[\n"\\]/.test(node.title) ? ` "${node.title}"` : null
      return title === null ? null : `[${text}](${destination}${title})`
    }
    case "inline_equation": {
      const tex = node.texExpression
      if (!hasOnly(node, ["id", "type", "texExpression", "children"]) || !isVoidChildren(node) || typeof tex !== "string") return null
      if (!tex || tex !== tex.trim() || /[$\n\r\uE000-\uE00F]/.test(tex) || tex.endsWith("\\")) return null
      return `$${tex}$`
    }
    case "footnoteReference": {
      const identifier = node.identifier
      if (!hasOnly(node, ["id", "type", "identifier", "children"]) || !isVoidChildren(node)) return null
      return typeof identifier === "string" && /^[^\s[\]\\^\uE000-\uE00F][^\s[\]\\\uE000-\uE00F]*$/.test(identifier) ? `[^${identifier}]` : null
    }
    case "ref": {
      const target = node.target
      if (!hasOnly(node, ["id", "type", "target", "form", "children"]) || !isVoidChildren(node)) return null
      if (typeof target !== "string" || !BRACED_KEY.test(target) || (node.form !== undefined && node.form !== "full" && node.form !== "number" && node.form !== "page")) return null
      if (/[\p{L}\p{N}_.\/:@+%#&=?\\-]$/u.test(neighbors.previous)) return null
      if (node.form === "page") return `${citationItem(target, false)}{.page}`
      const braced = KEY_CONTINUES.test(neighbors.next)
      return `${node.form === "number" ? "-" : ""}${citationItem(target, braced)}`
    }
    case "cite": {
      if (!hasOnly(node, ["id", "type", "keys", "locator", "form", "children"]) || !isVoidChildren(node)) return null
      const keys = node.keys
      if (!Array.isArray(keys) || !keys.length || !keys.every((key) => typeof key === "string" && BRACED_KEY.test(key))) return null
      if (node.form !== undefined && node.form !== "normal" && node.form !== "prose") return null
      const locator = node.locator
      if (locator !== undefined && (typeof locator !== "string" || !safeLocator(locator))) return null
      const prose = node.form === "prose"
      if (prose && keys.length === 1 && locator === undefined) {
        if (/[\p{L}\p{N}_.\/:@+%#&=?\\-]$/u.test(neighbors.previous)) return null
        return citationItem(keys[0] as string, KEY_CONTINUES.test(neighbors.next))
      }
      if (/[!\\\]]$/.test(neighbors.previous)) return null
      const items = (keys as string[]).map((key) => citationItem(key, false))
      return `[${items.join("; ")}${locator === undefined ? "" : `, ${locator}`}]${prose ? "{.prose}" : ""}`
    }
    default:
      return null
  }
}

interface Run { marks: string[]; code: boolean; text: string }

function textRun(leaf: Json): Run | null {
  if (typeof leaf.text !== "string") return null
  const marks: string[] = []
  let code = false
  for (const [key, value] of Object.entries(leaf)) {
    if (key === "text") continue
    if (value !== true) return null
    if (key === "code") code = true
    else if ((SUPPORTED_MARKS as readonly string[]).includes(key)) marks.push(key)
    else return null
  }
  marks.sort((a, b) => SUPPORTED_MARKS.indexOf(a as never) - SUPPORTED_MARKS.indexOf(b as never))
  return { marks, code, text: leaf.text }
}

function codeSpan(text: string): string | null {
  if (!text.trim() || /[\n\r\uE000-\uE00F]/.test(text)) return null
  const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length))
  const fence = "`".repeat(longest + 1)
  const pad = text.startsWith("`") || text.endsWith("`") || text.startsWith(" ") || text.endsWith(" ")
  return pad ? `${fence} ${text} ${fence}` : `${fence}${text}${fence}`
}

type Item = { run: Run } | { node: Json }

/** Serialize one block's inline children, or null when a child has no Markdown spelling. */
export function serializeInline(children: readonly unknown[]): string | null {
  const items: Item[] = []
  for (const child of children) {
    if (!isRecord(child)) return null
    if (typeof child.text === "string") {
      const run = textRun(child)
      if (!run) return null
      const last = items[items.length - 1]
      if (last && "run" in last && last.run.code === run.code && last.run.marks.join() === run.marks.join()) last.run.text += run.text
      else items.push({ run })
    } else items.push({ node: child })
  }
  let result = ""
  let active: string[] = []
  const close = (to: number) => {
    const delimiters = active.slice(to).reverse().map((mark) => MARK_DELIMITER[mark as keyof typeof MARK_DELIMITER]).join("")
    if (!delimiters) return
    const trailing = /\s+$/.exec(result)?.[0] ?? ""
    result = result.slice(0, result.length - trailing.length) + delimiters + trailing
    active = active.slice(0, to)
  }
  for (let index = 0; index < items.length; index += 1) {
    const item = items[index]!
    if ("node" in item) {
      close(0)
      const next = items[index + 1]
      const rendered = inlineElement(item.node, { previous: result.slice(-1), next: next && "run" in next ? next.run.text.slice(0, 2) : "" })
      if (rendered === null) return null
      result += rendered
      continue
    }
    const { marks, code, text } = item.run
    if (text === "") continue
    let shared = 0
    while (shared < active.length && shared < marks.length && active[shared] === marks[shared]) shared += 1
    close(shared)
    if (code) {
      const span = codeSpan(text)
      if (span === null) return null
      for (const mark of marks.slice(shared)) result += MARK_DELIMITER[mark as keyof typeof MARK_DELIMITER]
      active = [...marks]
      result += span
      continue
    }
    const leading = /^\s*/.exec(text)![0]
    const body = text.slice(leading.length)
    if (!body.trim() && marks.length) return null
    result += escapeText(leading, result.slice(-1))
    for (const mark of marks.slice(shared)) result += MARK_DELIMITER[mark as keyof typeof MARK_DELIMITER]
    active = [...marks]
    result += escapeText(body, leading ? leading.slice(-1) : result.slice(-1))
  }
  close(0)
  return result.replace(SENTINEL_PATTERN, "")
}
