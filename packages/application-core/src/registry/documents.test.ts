import { describe, expect, it } from "vitest"
import { NATIVE_DOCUMENT_OPERATION_NAMES } from "@underleaf/document-core/operations"
import { OPERATION_REGISTRY, createCapabilityManifest } from "./documents"

describe("shared document operation registry", () => {
  it("keeps every advertised example valid against the operation interpreter schema", () => {
    expect(Object.keys(OPERATION_REGISTRY).sort()).toEqual([...NATIVE_DOCUMENT_OPERATION_NAMES].sort())
    for (const operation of Object.values(OPERATION_REGISTRY)) {
      expect(operation.argsSchema.safeParse(operation.inputExample).success, operation.id).toBe(true)
    }
  })

  it("builds target-filtered manifests from the same operation definitions", () => {
    const manifest = createCapabilityManifest({ supportedTargets: ["local"] })
    expect(manifest.document).toMatchObject({ format: "UnderleafDocument", version: 2, schemaRevision: 2 })
    expect(manifest.operations.length).toBe(Object.keys(OPERATION_REGISTRY).length)
    expect(manifest.operations.every((operation) => operation.targets.length === 1 && operation.targets[0] === "local")).toBe(true)
    expect(manifest.operations.find((operation) => operation.id === "removeTableColumn")).toMatchObject({ destructive: true, mutates: true })
    expect(manifest.operations.find((operation) => operation.id === "replaceDocumentState")).toMatchObject({ destructive: true, maxPayloadBytes: 20 * 1024 * 1024 })
    expect(manifest.operations.find((operation) => operation.id === "setTitle")?.inputSchema).toMatchObject({
      type: "object",
      properties: { title: { type: "string" } },
      required: ["title"],
    })
    expect(manifest.limits).toEqual({ maxBatchOperations: 100, maxReadBytes: 2_000_000, maxReadItems: 100 })
  })

  it("does not advertise an operation for an adapter the runtime did not wire", () => {
    expect(createCapabilityManifest({ supportedTargets: [] }).operations).toEqual([])
  })
})
