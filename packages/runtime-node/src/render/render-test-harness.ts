import { resolve } from "node:path"
import { documentRevision } from "@underleaf/document-core/digest"
import { UNDERLEAF_DOCUMENT_SCHEMA, type UnderleafDocument } from "@underleaf/document-core/schema"
import type { RenderRequest } from "@underleaf/application-core/render"
import { createNodeRenderService } from "./service"

// Shared by the render service integration files, which are split so their
// Chromium-heavy cases run in parallel workers.
export const TINY_PNG = Uint8Array.from(Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
))
export const FONT_DIRECTORY = resolve(import.meta.dirname, "../../../../public/fonts")
const services: Array<Awaited<ReturnType<typeof createNodeRenderService>>> = []

export function makeDocument(content: UnderleafDocument["content"], title = "Headless export proof"): UnderleafDocument {
  return UNDERLEAF_DOCUMENT_SCHEMA.parse({
    version: 2,
    schemaRevision: 2,
    id: "headless-render-proof",
    title,
    content,
    variables: [],
    publishing: { paperSize: "A4", margin: "normal", fontFamily: "source-serif-4" },
    createdAt: "2026-10-11T04:00:00.000Z",
    updatedAt: "2026-10-11T04:00:00.000Z",
  })
}

export async function requestFor(document: UnderleafDocument, format: RenderRequest["format"], assets: RenderRequest["capture"]["assets"] = []): Promise<RenderRequest> {
  return {
    target: { kind: "local", path: "/tmp/headless-render-proof.underleaf.json" },
    capture: { document, revision: await documentRevision(document), assets },
    format,
    ...(format === "pdf" || format === "png" ? { options: { creationTimestamp: Math.floor(Date.UTC(2026, 9, 11) / 1000) } } : {}),
    ...(format === "png" ? { pages: [1], ppi: 72 } : {}),
  }
}

export function hasBytes(bytes: Uint8Array, signature: readonly number[]): boolean {
  return signature.every((byte, index) => bytes[index] === byte)
}

/** Starts a render service that closeRenderServices() shuts down after the test. */
export function trackedRenderService(): Awaited<ReturnType<typeof createNodeRenderService>> {
  const service = createNodeRenderService({ fontDirectory: FONT_DIRECTORY })
  services.push(service)
  return service
}

export async function closeRenderServices(): Promise<void> {
  await Promise.all(services.splice(0).map((service) => service.close()))
}
