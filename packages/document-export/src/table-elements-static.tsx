import * as React from "react"
import type { TTableCellElement, TTableElement } from "platejs"
import { BaseTablePlugin, getTableColumnCount } from "@platejs/table"
import { SlateElement, type SlateElementProps } from "platejs/static"
import { cellBorderStyles } from "./html-node-properties"
import { mediaCaptionText } from "./media-caption"
import { tableColumnFractions } from "./table-widths"

export function TableElementStatic({ children, ...props }: SlateElementProps<TTableElement>) {
  const { disableMarginLeft } = props.editor.getOptions(BaseTablePlugin)
  const marginLeft = disableMarginLeft ? 0 : props.element.marginLeft
  const captionText = mediaCaptionText((props.element as TTableElement & { caption?: unknown }).caption)
  const fractions = tableColumnFractions(props.element.colSizes ?? [], getTableColumnCount(props.element))
  return (
    <SlateElement
      {...props}
      className="overflow-x-auto py-5"
      style={{ paddingLeft: marginLeft, overflowX: "auto", maxWidth: "100%" }}
    >
      <div className="group/table relative w-full">
        <table style={{ borderCollapse: "collapse", width: "100%", tableLayout: fractions.length ? "fixed" : "auto" }}>
          {captionText ? <caption>{captionText}</caption> : null}
          {fractions.length > 0 && <colgroup>
            {fractions.map((fraction, index) => <col key={index} style={{ width: `${fraction * 100}%` }} />)}
          </colgroup>}
          <tbody className="min-w-full">{children}</tbody>
        </table>
      </div>
    </SlateElement>
  )
}

export function TableRowElementStatic(props: SlateElementProps) {
  return <SlateElement
    {...props}
    as="tr"
    className="h-full"
    style={{ height: typeof props.element.size === "number" ? props.element.size : undefined }}
  >{props.children}</SlateElement>
}

export function TableCellElementStatic({ isHeader, ...props }: SlateElementProps<TTableCellElement> & { isHeader?: boolean }) {
  const { editor, element } = props
  const { api } = editor.getPlugin(BaseTablePlugin)
  const { minHeight } = api.table.getCellSize({ element })
  const borders = api.table.getCellBorders({ element })
  const className = [
    "h-full overflow-visible border-none bg-background p-0",
    element.background ? "bg-(--cellBackground)" : "bg-background",
    isHeader ? "text-left font-normal *:m-0" : "",
    "before:size-full",
    "before:absolute before:box-border before:select-none before:content-['']",
    borders?.bottom?.size ? "before:border-b before:border-b-border" : "",
    borders?.right?.size ? "before:border-r before:border-r-border" : "",
    borders?.left?.size ? "before:border-l before:border-l-border" : "",
    borders?.top?.size ? "before:border-t before:border-t-border" : "",
  ].filter(Boolean).join(" ")
  return (
    <SlateElement
      {...props}
      as={isHeader ? "th" : "td"}
      className={className}
      style={{
        ...cellBorderStyles(element.borders),
        textAlign: element.align as React.CSSProperties["textAlign"],
        backgroundColor: element.background,
        "--cellBackground": element.background,
      } as React.CSSProperties}
      attributes={{
        ...props.attributes,
        colSpan: api.table.getColSpan(element),
        rowSpan: api.table.getRowSpan(element),
      }}
    >
      <div className="relative z-20 box-border h-full px-4 py-2" style={{ minHeight }}>{props.children}</div>
    </SlateElement>
  )
}

export function TableCellHeaderElementStatic(props: SlateElementProps<TTableCellElement>) {
  return <TableCellElementStatic {...props} isHeader />
}
