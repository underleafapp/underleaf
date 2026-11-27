import { createNodeRenderService } from "../render/service"
import type { JobRequest } from "./requests"
import type { JobWork } from "./store"

type RenderJobRequest = Extract<JobRequest, { kind: "render" }>
type RenderJobAsset = Omit<RenderJobRequest["assets"][number], "bytes"> & { bytes: Uint8Array }

/** One captured render, shared by the detached worker and attached CLI runs. */
export type RenderJobInput = Omit<RenderJobRequest, "kind" | "root" | "directory" | "assets"> & { assets: readonly RenderJobAsset[] }

export async function runRenderJob(input: RenderJobInput, context: Parameters<JobWork>[0]): ReturnType<JobWork> {
  const service = createNodeRenderService({ fontDirectory: input.fontDirectory, chromiumExecutablePath: input.chromiumExecutablePath, cacheDirectory: input.cacheDirectory })
  try {
    const result = await service.render({ target: input.target, format: input.format, options: input.options, pages: input.pages, ppi: input.ppi, capture: { document: input.document, revision: input.revision, assets: input.assets } }, context)
    return {
      artifacts: [result.artifact],
      diagnostics: [...result.diagnostics],
      provenance: { ...result.provenance, assets: result.provenance.assets.map(asset => ({ ...asset })) },
    }
  } finally { await service.close() }
}
