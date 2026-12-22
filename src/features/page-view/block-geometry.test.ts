import { describe, expect, it } from "vitest"
import { applyRowGaps, clearRowGaps, headerRowHeight } from "./block-geometry"

/** A table of a header row and two rows; while editing, each row starts with its drag handle's cell. */
function table(editing: boolean): HTMLElement {
  const handle = editing ? '<td role="presentation"></td>' : ""
  const inner = document.createElement("div")
  inner.innerHTML = `<table><tbody><tr>${handle}<th>Name</th><th>Size</th></tr><tr>${handle}<td>a</td><td>1</td></tr><tr>${handle}<td>b</td><td>2</td></tr></tbody></table>`
  inner.querySelector("tr")!.getBoundingClientRect = () => ({ height: 30 }) as DOMRect
  return inner
}

describe("a table's repeated header row", () => {
  it.each([["the editor", true], ["the PDF", false]])("is found and drawn over its own columns in %s", (_, editing) => {
    const inner = table(editing)
    expect(headerRowHeight(inner, 1)).toBe(30)
    const rows = Array.from(inner.querySelectorAll("tr"))
    applyRowGaps(inner, [{ offset: 60, size: 200 }], { rows, tops: [0, 30, 60], baseStyles: ["5px", "5px", "5px"] }, 30)
    const drawn = Array.from(inner.querySelectorAll<HTMLElement>("[data-pv-head]"))
    expect(drawn.map((cell) => [cell.textContent, cell.dataset.pvHead])).toEqual([["b", "Name"], ["2", "Size"]])
    clearRowGaps(inner)
    expect(inner.querySelector("[data-pv-head]")).toBeNull()
  })

  it("is not looked for in a table without one", () => {
    const inner = table(true)
    inner.querySelector("tr")!.remove()
    expect(headerRowHeight(inner, 1)).toBe(0)
  })
})
