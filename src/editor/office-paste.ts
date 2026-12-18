/**
 * Clipboard HTML from Word, Google Docs and LibreOffice, made into plain semantic HTML before it is read:
 * Word's list paragraphs (`mso-list`, with the bullet typed out as "·" in a hidden span) become real lists,
 * Google Docs' whole-document `<b id="docs-internal-guid-…">` wrapper is dropped (it made everything one bold
 * run) and its styled spans become marks, and Office's own tags and conditional comments go.
 */

export function isOfficeHtml(html: string): boolean {
  return /urn:schemas-microsoft-com:office|\bmso-|docs-internal-guid|content="LibreOffice|class="?Mso/i.test(html)
}

const BULLET = /^[·•▪◦o§\-–*]$/

function unwrap(element: Element): void {
  element.replaceWith(...Array.from(element.childNodes))
}

/** Word's list item: its level and whether it is numbered, or null for an ordinary paragraph. */
function wordListItem(paragraph: Element): { level: number; ordered: boolean } | null {
  const style = paragraph.getAttribute("style") ?? ""
  const list = /mso-list:\s*l\d+\s+level(\d+)/i.exec(style)
  if (!list && !/MsoListParagraph/i.test(paragraph.className)) return null
  const marker = paragraph.querySelector('span[style*="mso-list:Ignore" i], span[style*="mso-list: Ignore" i]')
  let label = (marker?.textContent ?? "").replace(/\s+/g, "")
  marker?.remove()
  // Word's `<![if !supportLists]>` form loses the marker's span, leaving "·" and its spaces as the item's first text.
  if (!marker) label = stripTypedMarker(paragraph)
  return { level: Math.max(1, Number(list?.[1] ?? 1)), ordered: label !== "" && !BULLET.test(label) }
}

/** Takes a typed-out bullet or number ("·", "1.", "a)") and the spaces after it off the start of a list paragraph; returns it. */
function stripTypedMarker(paragraph: Element): string {
  const walker = paragraph.ownerDocument.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT)
  let marker = ""
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    if (!marker) {
      if (!node.data.trim()) continue
      // The marker, then spaces in the same text or in the ones after it (Word puts them in a span of their own).
      const found = /^[\s\u00a0]*([·•▪◦o§\-–*]|\d{1,3}[.)]|[a-zA-Z][.)]|[ivxlcdm]{1,6}[.)])(?=[\s\u00a0]|$)/.exec(node.data)
      if (!found) return ""
      marker = found[1]!
      node.data = node.data.slice(found[0].length)
    }
    const rest = node.data.replace(/^[\s\u00a0]+/, "")
    node.data = rest
    if (rest) break
  }
  return marker
}

function groupWordLists(body: HTMLElement): void {
  const paragraphs = Array.from(body.querySelectorAll("p"))
  let stack: { level: number; list: HTMLElement }[] = []
  let previous: Element | null = null
  for (const paragraph of paragraphs) {
    const item = wordListItem(paragraph)
    if (!item) {
      stack = []
      previous = paragraph
      continue
    }
    if (previous?.nextElementSibling !== paragraph && previous !== null && !stack.some((s) => s.list.contains(previous!))) stack = []
    const doc = paragraph.ownerDocument
    while (stack.length > 0 && stack[stack.length - 1].level > item.level) stack.pop()
    let top = stack[stack.length - 1]
    if (!top || top.level < item.level) {
      const list = doc.createElement(item.ordered ? "ol" : "ul")
      if (top) (top.list.lastElementChild ?? top.list).appendChild(list)
      else paragraph.before(list)
      top = { level: item.level, list }
      stack.push(top)
    }
    const li = doc.createElement("li")
    li.append(...Array.from(paragraph.childNodes))
    top.list.appendChild(li)
    paragraph.remove()
    previous = top.list
  }
}

function googleMarks(body: HTMLElement): void {
  for (const span of Array.from(body.querySelectorAll("span[style]"))) {
    const style = span.getAttribute("style") ?? ""
    let wrapped: Element = span
    const wrap = (tag: string) => {
      const mark = span.ownerDocument.createElement(tag)
      wrapped.replaceWith(mark)
      mark.appendChild(wrapped)
      wrapped = mark
    }
    if (/font-weight:\s*(?:bold|[6-9]00)/i.test(style)) wrap("strong")
    if (/font-style:\s*italic/i.test(style)) wrap("em")
    if (/text-decoration[^;]*underline/i.test(style)) wrap("u")
    if (/text-decoration[^;]*line-through/i.test(style)) wrap("s")
  }
}

export function cleanOfficeHtml(html: string): string {
  if (typeof DOMParser !== "function") return html
  const document = new DOMParser().parseFromString(html.replace(/<!--\[if[\s\S]*?<!\[endif\]-->/gi, ""), "text/html")
  const body = document.body
  for (const wrapper of Array.from(body.querySelectorAll('b[id^="docs-internal-guid"]'))) unwrap(wrapper)
  for (const office of Array.from(body.getElementsByTagName("*"))) if (office.tagName.includes(":")) office.remove()
  for (const title of Array.from(body.querySelectorAll("p.MsoTitle"))) {
    const heading = document.createElement("h1")
    heading.append(...Array.from(title.childNodes))
    title.replaceWith(heading)
  }
  groupWordLists(body)
  googleMarks(body)
  return body.innerHTML
}

/** The text of an RTF document, for a clipboard that holds only RTF: paragraphs kept, formatting dropped. */
export function rtfToText(rtf: string): string {
  if (!rtf.startsWith("{\\rtf")) return ""
  let out = ""
  let depth = 0
  const skipAt: number[] = []
  for (let i = 0; i < rtf.length; i++) {
    const c = rtf[i]
    if (c === "{") { depth += 1; continue }
    if (c === "}") { if (skipAt.at(-1) === depth) skipAt.pop(); depth -= 1; continue }
    const skipping = skipAt.length > 0
    if (c === "\\") {
      const next = rtf[i + 1]
      if (next === "\\" || next === "{" || next === "}") { if (!skipping) out += next; i += 1; continue }
      if (next === "'") { if (!skipping) out += String.fromCharCode(parseInt(rtf.slice(i + 2, i + 4), 16)); i += 3; continue }
      if (next === "*") { skipAt.push(depth); i += 1; continue }
      const word = /^([a-z]+)(-?\d+)? ?/i.exec(rtf.slice(i + 1))
      if (!word) continue
      i += word[0].length
      const name = word[1]
      if (["fonttbl", "colortbl", "stylesheet", "info", "pict", "header", "footer"].includes(name)) skipAt.push(depth)
      else if (!skipping && (name === "par" || name === "line")) out += "\n"
      else if (!skipping && name === "tab") out += "\t"
      else if (!skipping && name === "u" && word[2]) { out += String.fromCharCode((Number(word[2]) + 65536) % 65536); if (rtf[i + 1] === "?") i += 1 }
      continue
    }
    if (c === "\r" || c === "\n") continue
    if (!skipping) out += c
  }
  return out.replace(/\n{3,}/g, "\n\n").trim()
}
