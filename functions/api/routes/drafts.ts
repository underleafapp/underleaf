import * as draft from "../drafts/[id]"
import * as metadata from "../drafts/metadata"
import * as snapshots from "../drafts/[id]/snapshots/index"
import * as index from "../drafts/index"
import { createRouter, honoHandler, registerRoute } from "./route"

export const draftsRouter = createRouter()

// Register the static metadata route before the :id routes to document that
// `metadata` is not interpreted as a draft id.
registerRoute(draftsRouter, "/drafts/metadata", { PATCH: honoHandler(metadata.onRequestPatch) })
registerRoute(draftsRouter, "/drafts", {
  GET: honoHandler(index.onRequestGet),
  DELETE: honoHandler(index.onRequestDelete),
})
registerRoute(draftsRouter, "/drafts/:id/snapshots", {
  GET: honoHandler(snapshots.onRequestGet),
  POST: honoHandler(snapshots.onRequestPost),
  DELETE: honoHandler(snapshots.onRequestDelete),
})
registerRoute(draftsRouter, "/drafts/:id", {
  GET: honoHandler(draft.onRequestGet),
  PUT: honoHandler(draft.onRequestPut),
  DELETE: honoHandler(draft.onRequestDelete),
})

