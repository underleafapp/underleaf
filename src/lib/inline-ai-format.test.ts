import { describe, it, expect } from "vitest"
import {
  serializeTableForAi,
  serializeChartForAi,
  normalizeStructuredData,
  displayTable,
  displayChart,
  bulletsToText,
  textToBullets,
} from "./inline-ai-format"

describe("serializeTableForAi", () => {
  it("serializes headers and rows as JSON", () => {
    expect(serializeTableForAi({ headers: ["A", "B"], rows: [["1", "2"]] })).toBe(
      '{"headers":["A","B"],"rows":[["1","2"]]}',
    )
  })

  it("serializes an empty table", () => {
    expect(serializeTableForAi({ headers: [], rows: [] })).toBe('{"headers":[],"rows":[]}')
  })
})

describe("displayTable", () => {
  it("renders a GFM table with a separator row", () => {
    expect(displayTable({ headers: ["A", "B"], rows: [["1", "2"]] })).toBe(
      "| A | B |\n| --- | --- |\n| 1 | 2 |",
    )
  })

  it("escapes pipes inside cells", () => {
    expect(displayTable({ headers: ["a|b"], rows: [["1"]] })).toBe(
      "| a\\|b |\n| --- |\n| 1 |",
    )
  })

  it("replaces newlines in cells with <br>", () => {
    expect(displayTable({ headers: ["a\nb"], rows: [["1"]] })).toBe(
      "| a<br>b |\n| --- |\n| 1 |",
    )
  })

  it("pads ragged rows to the header width", () => {
    expect(displayTable({ headers: ["A", "B"], rows: [["1"]] })).toBe(
      "| A | B |\n| --- | --- |\n| 1 |  |",
    )
  })

  it("renders a headerless table with an empty header row", () => {
    expect(displayTable({ headers: [], rows: [["x", "y"]] })).toBe(
      "|  |  |\n| --- | --- |\n| x | y |",
    )
  })

  it("returns an empty string for a fully empty table", () => {
    expect(displayTable({ headers: [], rows: [] })).toBe("")
  })
})

describe("serializeChartForAi", () => {
  it("serializes chart fields as JSON", () => {
    expect(
      serializeChartForAi({ title: "Sales", labels: ["A"], datasets: [{ label: "s", data: [1] }] }),
    ).toBe('{"title":"Sales","labels":["A"],"datasets":[{"label":"s","data":[1]}]}')
  })
})

describe("displayChart", () => {
  it("renders title, labels, and series", () => {
    expect(
      displayChart({ title: "Sales", labels: ["Jan", "Feb"], datasets: [{ label: "2024", data: [30, 45] }] }),
    ).toBe("Title: Sales\nLabels: Jan, Feb\n2024: 30, 45")
  })

  it("omits the title line when absent", () => {
    expect(displayChart({ title: "", labels: ["A"], datasets: [{ label: "s", data: [1] }] })).toBe(
      "Labels: A\ns: 1",
    )
  })

  it("falls back to a Series label", () => {
    expect(displayChart({ title: "", labels: ["A"], datasets: [{ label: "", data: [1] }] })).toBe(
      "Labels: A\nSeries: 1",
    )
  })
})

describe("normalizeStructuredData", () => {
  it("trims table headers and cells", () => {
    expect(
      normalizeStructuredData("table", { headers: [" A ", "B"], rows: [[" 1 ", " x "]] }),
    ).toEqual({ headers: ["A", "B"], rows: [["1", "x"]] })
  })

  it("trims chart title, labels, and dataset labels", () => {
    expect(
      normalizeStructuredData("chart", {
        title: " Sales ",
        labels: [" Jan ", "Feb"],
        datasets: [{ label: " 2024 ", data: [1, 2] }],
      }),
    ).toEqual({
      title: "Sales",
      labels: ["Jan", "Feb"],
      datasets: [{ label: "2024", data: [1, 2] }],
    })
  })

  it("keeps numeric data untouched", () => {
    expect(
      normalizeStructuredData("chart", { title: "", labels: ["a"], datasets: [{ label: "s", data: [0, -1.5] }] }),
    ).toEqual({ title: "", labels: ["a"], datasets: [{ label: "s", data: [0, -1.5] }] })
  })

  it("passes through missing or malformed fields unchanged", () => {
    expect(normalizeStructuredData("table", {})).toEqual({ headers: undefined, rows: undefined })
    expect(normalizeStructuredData("table", { headers: "nope", rows: [["a"]] })).toEqual({
      headers: "nope",
      rows: [["a"]],
    })
    expect(normalizeStructuredData("chart", { title: 42, labels: null, datasets: "nope" })).toEqual({
      title: 42,
      labels: null,
      datasets: "nope",
    })
  })

  it("ignores non-string entries inside arrays", () => {
    expect(
      normalizeStructuredData("chart", { title: "", labels: ["a", 1 as unknown as string], datasets: [{ label: "s", data: [1] }] }),
    ).toEqual({ title: "", labels: ["a", 1], datasets: [{ label: "s", data: [1] }] })
  })
})

describe("bulletsToText", () => {
  it("joins bullets with newlines", () => {
    expect(bulletsToText(["one", "two"])).toBe("one\ntwo")
  })

  it("handles the empty default bullet list", () => {
    expect(bulletsToText([""])).toBe("")
  })
})

describe("textToBullets", () => {
  it("splits lines and trims each bullet", () => {
    expect(textToBullets(" one\n  two  ")).toEqual(["one", "two"])
  })

  it("drops trailing empty lines", () => {
    expect(textToBullets("one\ntwo\n\n\n")).toEqual(["one", "two"])
  })

  it("preserves internal empty bullets", () => {
    expect(textToBullets("one\n\ntwo")).toEqual(["one", "", "two"])
  })

  it("returns a single empty bullet for empty input", () => {
    expect(textToBullets("")).toEqual([""])
    expect(textToBullets("   ")).toEqual([""])
    expect(textToBullets("\n\n")).toEqual([""])
  })
})
