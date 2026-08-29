import type { Value } from "platejs"
import type { Block, HeadingLevel } from "@/types/block"

function extractText(node: unknown): string {
  if (!node || typeof node !== "object") return ""
  if ("text" in node && typeof (node as { text?: unknown }).text === "string") {
    return (node as { text: string }).text
  }
  if ("children" in node && Array.isArray((node as { children?: unknown[] }).children)) {
    return ((node as { children: unknown[] }).children)
      .map(extractText)
      .join("")
  }
  return ""
}

/**
 * Converts Plate editor AST nodes to Block[] representation for the AI Agent.
 */
export function plateNodesToBlocks(nodes: Value): Block[] {
  const blocks: Block[] = []

  for (const node of nodes) {
    const id = (node as { id?: string }).id || crypto.randomUUID()
    const type = (node as { type?: string }).type || "p"

    switch (type) {
      case "h1":
      case "h2":
      case "h3":
      case "h4":
      case "h5":
      case "h6": {
        const level = parseInt(type.slice(1), 10) as HeadingLevel
        blocks.push({
          id,
          type: "heading",
          name: "Heading",
          data: {
            text: extractText(node),
            level: (level >= 1 && level <= 6 ? level : 1) as HeadingLevel,
            variant: "plain",
          },
        } as unknown as Block)
        break
      }

      case "blockquote": {
        blocks.push({
          id,
          type: "blockquote",
          name: "Blockquote",
          data: {
            quote: extractText(node),
          },
        } as unknown as Block)
        break
      }

      case "callout": {
        blocks.push({
          id,
          type: "callout",
          name: "Callout",
          data: {
            content: extractText(node),
            type: "info",
          },
        } as unknown as Block)
        break
      }

      case "code_block": {
        const lang = (node as { lang?: string }).lang || "text"
        const children = (node as { children?: Array<{ text?: string; children?: Array<{ text?: string }> }> }).children || []
        const code = children
          .map((line) => extractText(line))
          .join("\n")
        blocks.push({
          id,
          type: "code",
          name: "Code",
          data: {
            code,
            language: lang,
            variant: "default",
          },
        } as unknown as Block)
        break
      }

      case "equation": {
        const tex = (node as { texExpression?: string }).texExpression || extractText(node)
        blocks.push({
          id,
          type: "math",
          name: "Math",
          data: {
            content: tex,
            display: "block",
          },
        } as unknown as Block)
        break
      }

      case "mermaid": {
        const code = (node as { source?: string; value?: string }).source || (node as { value?: string }).value || extractText(node)
        blocks.push({
          id,
          type: "mermaid",
          name: "Mermaid",
          data: {
            code,
          },
        } as unknown as Block)
        break
      }

      case "hr": {
        blocks.push({
          id,
          type: "hr",
          name: "Divider",
          data: {
            variant: "line",
          },
        } as unknown as Block)
        break
      }

      case "table": {
        const rowsNode = (node as { children?: unknown[] }).children || []
        const headers: string[] = []
        const rows: string[][] = []

        rowsNode.forEach((rowNode, rowIndex) => {
          if (!rowNode || typeof rowNode !== "object") return
          const cells = (rowNode as { children?: unknown[] }).children || []
          const cellTexts = cells.map((cell) => extractText(cell))
          if (rowIndex === 0) {
            headers.push(...cellTexts)
          } else {
            rows.push(cellTexts)
          }
        })

        blocks.push({
          id,
          type: "table",
          name: "Table",
          data: {
            headers,
            rows,
          },
        } as unknown as Block)
        break
      }

      case "p":
      default: {
        blocks.push({
          id,
          type: "paragraph",
          name: "Paragraph",
          data: {
            content: extractText(node),
            alignment: "left",
          },
        } as unknown as Block)
        break
      }
    }
  }

  return blocks
}

/**
 * Converts Block[] representation from the AI Agent back into Plate editor AST nodes.
 */
export function blocksToPlateNodes(blocks: Block[]): Value {
  if (!blocks || blocks.length === 0) {
    return [{ id: crypto.randomUUID(), type: "p", children: [{ text: "" }] }]
  }

  return blocks.map((b) => {
    const id = b.id || crypto.randomUUID()
    const data = (b.data || {}) as Record<string, any>

    // Importers can emit newer block discriminants before the legacy Block
    // union is updated; keep the bridge forward-compatible and let unknown
    // values fall back to a paragraph.
    switch ((b as { type?: string }).type) {
      case "heading": {
        const level = data.level || 1
        const type = `h${Math.min(6, Math.max(1, level))}`
        return {
          id,
          type,
          children: [{ text: String(data.text || "") }],
        }
      }

      case "blockquote": {
        return {
          id,
          type: "blockquote",
          children: [{ type: "p", children: [{ text: String(data.quote || "") }] }],
        }
      }

      case "callout": {
        return {
          id,
          type: "callout",
          children: [{ type: "p", children: [{ text: String(data.content || "") }] }],
        }
      }

      case "code": {
        const codeLines = String(data.code || "").split("\n")
        return {
          id,
          type: "code_block",
          lang: data.language || "text",
          children: codeLines.map((line) => ({
            type: "code_line",
            children: [{ text: line }],
          })),
        }
      }

      case "math": {
        return {
          id,
          type: "equation",
          texExpression: String(data.content || ""),
          children: [{ text: "" }],
        }
      }

      case "mermaid": {
        const code = String(data.code || (data as { source?: string }).source || "")
        return {
          id,
          type: "mermaid",
          source: code,
          value: code,
          children: [{ text: "" }],
        }
      }

      case "image": {
        const url = String(data.imageUrl || data.url || data.preview || "")
        return {
          id,
          type: "img",
          url,
          caption: String(data.caption || ""),
          children: [{ text: "" }],
        }
      }

      case "pagebreak":
      case "page_break": {
        return {
          id,
          type: "page_break",
          children: [{ text: "" }],
        }
      }

      case "toc": {
        return {
          id,
          type: "toc",
          title: String(data.title || "Table of Contents"),
          children: [{ text: "" }],
        }
      }

      case "hr": {
        return {
          id,
          type: "hr",
          children: [{ text: "" }],
        }
      }

      case "table": {
        const headers: string[] = Array.isArray(data.headers) ? data.headers : []
        const rows: string[][] = Array.isArray(data.rows) ? data.rows : []

        const children: Array<{ type: string; children: Array<{ type: string; children: Array<{ type: string; children: Array<{ text: string }> }> }> }> = []

        if (headers.length > 0) {
          children.push({
            type: "tr",
            children: headers.map((h) => ({
              type: "th",
              children: [{ type: "p", children: [{ text: String(h) }] }],
            })),
          })
        }

        rows.forEach((row) => {
          children.push({
            type: "tr",
            children: (Array.isArray(row) ? row : []).map((cell) => ({
              type: "td",
              children: [{ type: "p", children: [{ text: String(cell) }] }],
            })),
          })
        })

        if (children.length === 0) {
          children.push({
            type: "tr",
            children: [{ type: "td", children: [{ type: "p", children: [{ text: "" }] }] }],
          })
        }

        return {
          id,
          type: "table",
          children,
        }
      }

      case "paragraph":
      case "section":
      default: {
        const text = String(data.content || data.heading || data.text || "")
        return {
          id,
          type: "p",
          children: [{ text }],
        }
      }
    }
  })
}
