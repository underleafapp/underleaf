// An Underleaf document (`.underleaf`, V2 JSON: a Plate value plus metadata) read for Quick Look: its
// title, authors and blocks as simple HTML for the preview, and the first lines for the thumbnail.
// Shared by the Quick Look extensions and the test in CI (native/macos/render-test.swift).

import Foundation

struct UnderleafDocument {
  var title: String
  var authors: [String]
  /// Top-level blocks, as Plate stores them.
  var content: [[String: Any]]

  init(data: Data) throws {
    guard let root = try JSONSerialization.jsonObject(with: data) as? [String: Any] else {
      throw NSError(domain: "xyz.underleaf", code: 1, userInfo: [NSLocalizedDescriptionKey: "Not an Underleaf document."])
    }
    title = (root["title"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
    content = (root["content"] as? [Any])?.compactMap { $0 as? [String: Any] } ?? []
    let publishing = root["publishing"] as? [String: Any]
    let front = publishing?["frontMatter"] as? [String: Any]
    authors = (front?["authors"] as? [Any])?.compactMap { author -> String? in
      if let name = author as? String { return name }
      return (author as? [String: Any])?["name"] as? String
    } ?? []
  }

  // MARK: text

  /// The plain text of a node, as Slate reads it, with equations as their TeX.
  static func text(of node: Any) -> String {
    guard let element = node as? [String: Any] else { return "" }
    if let leaf = element["text"] as? String { return leaf }
    if let tex = element["texExpression"] as? String, !tex.isEmpty { return tex }
    let children = element["children"] as? [Any] ?? []
    return children.map { text(of: $0) }.joined()
  }

  /// The first lines of text, for the thumbnail.
  func lines(limit: Int = 24) -> [(text: String, heading: Bool)] {
    var out: [(String, Bool)] = []
    for block in content {
      let type = block["type"] as? String ?? ""
      if type == "pagebreak" || type == "hr" { continue }
      let line = UnderleafDocument.text(of: block).trimmingCharacters(in: .whitespacesAndNewlines)
      if line.isEmpty { continue }
      out.append((line, type.count == 2 && type.hasPrefix("h")))
      if out.count >= limit { break }
    }
    return out
  }

  // MARK: HTML

  static func escape(_ text: String) -> String {
    var out = ""
    out.reserveCapacity(text.count)
    for c in text {
      switch c {
      case "&": out += "&amp;"
      case "<": out += "&lt;"
      case ">": out += "&gt;"
      case "\"": out += "&quot;"
      default: out.append(c)
      }
    }
    return out
  }

  /// Inline content: text leaves with their marks, links, inline equations.
  static func inline(_ nodes: [Any]) -> String {
    var html = ""
    for node in nodes {
      guard let element = node as? [String: Any] else { continue }
      if var leaf = (element["text"] as? String).map(escape) {
        leaf = leaf.replacingOccurrences(of: "\n", with: "<br>")
        if element["code"] as? Bool == true { leaf = "<code>\(leaf)</code>" }
        if element["bold"] as? Bool == true { leaf = "<strong>\(leaf)</strong>" }
        if element["italic"] as? Bool == true { leaf = "<em>\(leaf)</em>" }
        if element["underline"] as? Bool == true { leaf = "<u>\(leaf)</u>" }
        if element["strikethrough"] as? Bool == true { leaf = "<s>\(leaf)</s>" }
        if element["subscript"] as? Bool == true { leaf = "<sub>\(leaf)</sub>" }
        if element["superscript"] as? Bool == true { leaf = "<sup>\(leaf)</sup>" }
        html += leaf
        continue
      }
      let type = element["type"] as? String ?? ""
      let children = element["children"] as? [Any] ?? []
      switch type {
      case "a":
        html += "<a>\(inline(children))</a>"
      case "inline_equation":
        html += "<code class=math>\(escape(text(of: element)))</code>"
      case "cite":
        html += "[\(escape((element["keys"] as? [String])?.joined(separator: ", ") ?? text(of: element)))]"
      default:
        html += inline(children)
      }
    }
    return html
  }

  static func block(_ element: [String: Any]) -> String {
    let type = element["type"] as? String ?? "p"
    let children = element["children"] as? [Any] ?? []
    let inner = inline(children)
    if let list = element["listStyleType"] as? String {
      let indent = max(0, (element["indent"] as? Int ?? 1) - 1)
      let marker = list == "decimal" || list.contains("alpha") || list.contains("roman") ? "ol" : "ul"
      return "<\(marker) style=\"margin-left:\(indent * 24)px\"><li>\(inner)</li></\(marker)>"
    }
    switch type {
    case "h1", "h2", "h3", "h4", "h5", "h6":
      return "<\(type)>\(inner)</\(type)>"
    case "blockquote":
      return "<blockquote>\(inner)</blockquote>"
    case "code_block":
      let lines = children.map { text(of: $0) }.joined(separator: "\n")
      return "<pre><code>\(escape(lines))</code></pre>"
    case "equation":
      return "<pre class=math>\(escape(text(of: element)))</pre>"
    case "hr", "pagebreak":
      return "<hr>"
    case "table":
      let rows = children.compactMap { $0 as? [String: Any] }.map { row -> String in
        let cells = (row["children"] as? [Any] ?? []).compactMap { $0 as? [String: Any] }.map { cell -> String in
          let tag = cell["type"] as? String == "th" ? "th" : "td"
          let content = (cell["children"] as? [Any] ?? []).compactMap { $0 as? [String: Any] }.map { inline($0["children"] as? [Any] ?? []) }.joined(separator: "<br>")
          return "<\(tag)>\(content)</\(tag)>"
        }.joined()
        return "<tr>\(cells)</tr>"
      }.joined()
      return "<table>\(rows)</table>"
    case "img":
      let caption = text(of: ["children": element["caption"] ?? []])
      return "<figure class=media>Image\(caption.isEmpty ? "" : ": \(escape(caption))")</figure>"
    case "mermaid", "drawing", "barchart", "plot", "terminal", "web", "file", "toc", "bibliography", "entry":
      let name = ["mermaid": "Diagram", "drawing": "Drawing", "barchart": "Chart", "plot": "Graph", "terminal": "Terminal", "web": "Embed", "file": "File", "toc": "Table of contents", "bibliography": "References", "entry": "Block"][type] ?? "Block"
      return "<figure class=media>\(name)</figure>"
    case "callout", "theorem", "column_group", "column", "toggle":
      let nested = children.compactMap { $0 as? [String: Any] }
      if nested.contains(where: { $0["type"] != nil }) {
        return "<div class=\(type == "callout" ? "callout" : "group")>\(nested.map(block).joined())</div>"
      }
      return "<div class=callout>\(inner)</div>"
    default:
      return "<p>\(inner)</p>"
    }
  }

  /// The whole preview as one HTML page, in the system's light or dark appearance.
  func html() -> String {
    let byline = authors.isEmpty ? "" : "<p class=byline>\(UnderleafDocument.escape(authors.joined(separator: ", ")))</p>"
    let heading = title.isEmpty ? "" : "<h1 class=title>\(UnderleafDocument.escape(title))</h1>"
    let body = content.map(UnderleafDocument.block).joined(separator: "\n")
    return """
    <!doctype html><html><head><meta charset="utf-8"><meta name="color-scheme" content="light dark"><style>
    :root { color-scheme: light dark; }
    body { font: 15px/1.55 -apple-system, "Helvetica Neue", sans-serif; margin: 0; background: Canvas; color: CanvasText; }
    main { max-width: 680px; margin: 0 auto; padding: 48px 40px 64px; }
    h1, h2, h3, h4 { font-family: ui-serif, "New York", Georgia, serif; font-weight: 600; line-height: 1.25; margin: 1.4em 0 0.5em; }
    h1.title { font-size: 2em; margin-top: 0; }
    .byline { color: GrayText; margin-top: -0.4em; }
    p { margin: 0 0 0.8em; }
    ul, ol { margin: 0 0 0.3em; padding-left: 1.4em; }
    blockquote { margin: 0 0 0.8em; padding-left: 1em; border-left: 3px solid color-mix(in srgb, CanvasText 20%, transparent); color: color-mix(in srgb, CanvasText 75%, transparent); }
    pre { font: 12.5px/1.5 ui-monospace, Menlo, monospace; background: color-mix(in srgb, CanvasText 6%, transparent); padding: 12px 14px; border-radius: 6px; overflow-x: auto; white-space: pre-wrap; }
    code { font: 0.9em ui-monospace, Menlo, monospace; }
    table { border-collapse: collapse; margin: 0 0 1em; width: 100%; }
    th, td { border: 1px solid color-mix(in srgb, CanvasText 18%, transparent); padding: 5px 8px; text-align: left; vertical-align: top; }
    .callout, .group { margin: 0 0 0.8em; padding: 10px 14px; border-radius: 6px; background: color-mix(in srgb, CanvasText 5%, transparent); }
    figure.media { margin: 0 0 0.8em; padding: 18px; border-radius: 6px; text-align: center; color: GrayText; background: color-mix(in srgb, CanvasText 4%, transparent); }
    hr { border: 0; border-top: 1px solid color-mix(in srgb, CanvasText 15%, transparent); margin: 1.4em 0; }
    </style></head><body><main>
    \(heading)\(byline)
    \(body)
    </main></body></html>
    """
  }
}
