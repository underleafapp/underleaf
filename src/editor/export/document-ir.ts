import type { Value } from "platejs"

/**
 * Codec-neutral document representation used at import/export seams.  The IR
 * deliberately has no Plate, DOM, or provider fields in its core shape;
 * transient assets are opaque handles resolved by the asset service at the
 * boundary that owns them.
 */
export interface IrText {
  readonly kind: "text"
  readonly text: string
}

export interface IrAssetReference {
  readonly uri?: string
  readonly handle?: unknown
}

interface IrBase {
  readonly id: string
}

export type IrBlock =
  | (IrBase & { readonly kind: "paragraph"; readonly children: readonly IrText[] })
  | (IrBase & { readonly kind: "heading"; readonly level: 1 | 2 | 3 | 4 | 5 | 6; readonly children: readonly IrText[] })
  | (IrBase & { readonly kind: "list-item"; readonly ordered: boolean; readonly children: readonly IrText[] })
  | (IrBase & { readonly kind: "code"; readonly language: string; readonly lines: readonly string[] })
  | (IrBase & { readonly kind: "equation"; readonly expression: string })
  | (IrBase & { readonly kind: "table"; readonly headers: readonly string[]; readonly rows: readonly (readonly string[])[] })
  | (IrBase & { readonly kind: "image"; readonly asset: IrAssetReference; readonly caption?: string })
  | (IrBase & { readonly kind: "blockquote"; readonly children: readonly IrText[] })
  | (IrBase & { readonly kind: "footnote"; readonly label?: string; readonly children: readonly IrText[] })
  | (IrBase & { readonly kind: "horizontal-rule" })
  | (IrBase & { readonly kind: "page-break" })

export type DocumentIr = readonly IrBlock[]

function textChildren(children: readonly IrText[]): Array<{ text: string }> {
  return children.length > 0 ? children.map((child) => ({ text: child.text })) : [{ text: "" }]
}

/** Convert the codec-neutral IR to the canonical Plate value at one adapter boundary. */
export function documentIrToPlateValue(ir: DocumentIr): Value {
  return ir.map((node) => {
    switch (node.kind) {
      case "paragraph":
        return { id: node.id, type: "p", children: textChildren(node.children) }
      case "heading":
        return { id: node.id, type: `h${node.level}`, children: textChildren(node.children) }
      case "list-item":
        return {
          id: node.id,
          type: "p",
          listStyleType: node.ordered ? "decimal" : "disc",
          indent: 1,
          children: textChildren(node.children),
        }
      case "code":
        return {
          id: node.id,
          type: "code_block",
          lang: node.language,
          children: node.lines.map((line) => ({ type: "code_line", children: [{ text: line }] })),
        }
      case "equation":
        return { id: node.id, type: "equation", texExpression: node.expression, children: [{ text: "" }] }
      case "table":
        return {
          id: node.id,
          type: "table",
          children: [
            ...(node.headers.length > 0
              ? [{ type: "tr", children: node.headers.map((header) => ({ type: "th", children: [{ text: header }] })) }]
              : []),
            ...node.rows.map((row) => ({
              type: "tr",
              children: row.map((cell) => ({ type: "td", children: [{ text: cell }] })),
            })),
          ],
        }
      case "image":
        return {
          id: node.id,
          type: "img",
          ...(node.asset.uri ? { url: node.asset.uri } : {}),
          ...(node.asset.handle !== undefined ? { file: node.asset.handle } : {}),
          ...(node.asset.uri ? { preview: node.asset.uri } : {}),
          ...(node.caption ? { caption: textChildren([{ kind: "text", text: node.caption }]) } : {}),
          children: [{ text: "" }],
        }
      case "blockquote":
        return { id: node.id, type: "blockquote", children: [{ id: `${node.id}-text`, type: "p", children: textChildren(node.children) }] }
      case "footnote":
        return {
          id: node.id,
          type: "footnote",
          ...(node.label ? { label: node.label } : {}),
          children: textChildren(node.children),
        }
      case "horizontal-rule":
        return { id: node.id, type: "hr", children: [{ text: "" }] }
      case "page-break":
        return { id: node.id, type: "pagebreak", children: [{ text: "" }] }
    }
  }) as Value
}

