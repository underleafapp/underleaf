import { createElement, type ReactNode } from "react"

/** Project processor markup onto a limited set of elements. Bibliography fields
 * are document text, so we never mount the processor's raw HTML. */
function content(nodes: NodeListOf<ChildNode>): ReactNode[] {
  return Array.from(nodes, (node, key) => {
    if (node.nodeType === Node.TEXT_NODE) return node.textContent
    if (!(node instanceof HTMLElement) || node.matches("script, style")) return null
    const children = content(node.childNodes)
    if (node instanceof HTMLAnchorElement && /^(?:https?):\/\//i.test(node.getAttribute("href") ?? "")) {
      return <a key={key} href={node.href} target="_blank" rel="noreferrer">{children}</a>
    }
    const tag = node.localName
    if (tag === "i" || tag === "b" || tag === "em" || tag === "strong" || tag === "sup" || tag === "sub") {
      return createElement(tag, { key }, children)
    }
    if (node.style.fontVariant === "small-caps") {
      return <span key={key} style={{ fontVariant: "small-caps" }}>{children}</span>
    }
    return createElement("span", { key }, children)
  })
}

export function bibliographyContent(html: string) {
  const template = document.createElement("template")
  template.innerHTML = html
  return {
    label: template.content.querySelector(".csl-left-margin")?.textContent?.trim(),
    body: content((template.content.querySelector(".csl-right-inline") ?? template.content.querySelector(".csl-entry") ?? template.content).childNodes),
  }
}
