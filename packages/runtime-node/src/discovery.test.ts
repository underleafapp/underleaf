import { describe, expect, it } from "vitest"
import { createDiscovery } from "./discovery"

describe("agent node discovery", () => {
  it("returns canonical type-specific schema and editable fields instead of a generic node label", () => {
    const chart = createDiscovery().nodeSchema("barchart")
    expect(chart).toMatchObject({
      id: "barchart",
      schema: {
        properties: {
          type: { const: "barchart" },
          labels: { type: "array", items: { type: "string" } },
          datasets: { type: "array" },
        },
      },
      example: { type: "barchart", chartType: "bar", labels: ["Q1", "Q2", "Q3"] },
      editableProperties: {
        labels: { type: "array", items: { type: "string" } },
        datasets: { type: "array" },
      },
    })
    expect(createDiscovery().nodeSchema("unsupported-node")).toBeNull()
  })
})
