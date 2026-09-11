import type { Value } from "platejs"
import type { PublishingSettings } from "@/editor/document/schema"
import { resolvePlateMedia, type ResolvePlateMediaResult } from "./media"

/** Public media boundary consumed by Typst compilation and export jobs. */
export interface MediaResolver {
  resolve(value: Value, publishing?: Partial<PublishingSettings>, signal?: AbortSignal): Promise<ResolvePlateMediaResult>
}

/** Default browser resolver: discovery, fetch, rendering, rasterization, and caching. */
export const mediaResolver: MediaResolver = {
  resolve: resolvePlateMedia,
}
