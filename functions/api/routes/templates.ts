import * as template from "../templates/[id]"
import * as templates from "../templates/index"
import { handleMarketplaceTemplateGet } from "../templates/marketplace/[id]/index"
import * as marketplaceTemplate from "../templates/marketplace/[id]/index"
import { handleMarketplaceList, handleMarketplacePublish } from "../templates/marketplace/index"
import { handleMarketplaceUpvote } from "../templates/marketplace/[id]/upvote"
import { createRouter, honoHandler, registerRoute } from "./route"
import type { ApiHandler } from "../types/hono"
import { problem } from "../utils/response"

export const templatesRouter = createRouter()

const marketplaceList: ApiHandler = (c) => {
  if (!c.env.DB) return problem("Database unavailable", 503, "DATABASE_UNAVAILABLE")
  const user = c.get("user")
  return handleMarketplaceList(
    c.req.raw,
    c.env as Parameters<typeof handleMarketplaceList>[1],
    c.get("logger"),
    user ? { user } : null,
  )
}

const marketplaceTemplateGet: ApiHandler = (c) => {
  if (!c.env.DB) return problem("Database unavailable", 503, "DATABASE_UNAVAILABLE")
  const user = c.get("user")
  return handleMarketplaceTemplateGet(
    c.req.raw,
    c.env as Parameters<typeof handleMarketplaceTemplateGet>[1],
    c.req.param("id"),
    user ? { user } : null,
    c.get("logger"),
  )
}

const marketplacePublish: ApiHandler = (c) => {
  if (!c.env.DB) return problem("Database unavailable", 503, "DATABASE_UNAVAILABLE")
  const user = c.get("user")
  return handleMarketplacePublish(
    c.req.raw,
    c.env as Parameters<typeof handleMarketplacePublish>[1],
    user ? { user } : null,
    c.get("logger"),
  )
}

const marketplaceUpvote: ApiHandler = (c) => {
  if (!c.env.DB) return problem("Database unavailable", 503, "DATABASE_UNAVAILABLE")
  const user = c.get("user")
  return handleMarketplaceUpvote(
    c.req.raw,
    c.env as Parameters<typeof handleMarketplaceUpvote>[1],
    c.req.param("id"),
    user ? { user } : null,
    c.get("logger"),
  )
}

registerRoute(templatesRouter, "/templates/marketplace/:id/upvote", { POST: marketplaceUpvote })
registerRoute(templatesRouter, "/templates/marketplace/:id", {
  GET: marketplaceTemplateGet,
  PUT: honoHandler(marketplaceTemplate.onRequestPut),
  DELETE: honoHandler(marketplaceTemplate.onRequestDelete),
})
registerRoute(templatesRouter, "/templates/marketplace", {
  GET: marketplaceList,
  POST: marketplacePublish,
})
registerRoute(templatesRouter, "/templates/:id", { DELETE: honoHandler(template.onRequestDelete) })
registerRoute(templatesRouter, "/templates", {
  GET: honoHandler(templates.onRequestGet),
  POST: honoHandler(templates.onRequestPost),
})
