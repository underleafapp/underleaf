import * as template from "../templates/[id]"
import * as templates from "../templates/index"
import * as marketplaceTemplate from "../templates/marketplace/[id]/index"
import * as marketplaceTemplates from "../templates/marketplace/index"
import * as upvote from "../templates/marketplace/[id]/upvote"
import { createRouter, honoHandler, registerRoute } from "./route"

export const templatesRouter = createRouter()

registerRoute(templatesRouter, "/templates/marketplace/:id/upvote", { POST: honoHandler(upvote.onRequestPost) })
registerRoute(templatesRouter, "/templates/marketplace/:id", {
  GET: honoHandler(marketplaceTemplate.onRequestGet),
  PUT: honoHandler(marketplaceTemplate.onRequestPut),
  DELETE: honoHandler(marketplaceTemplate.onRequestDelete),
})
registerRoute(templatesRouter, "/templates/marketplace", {
  GET: honoHandler(marketplaceTemplates.onRequestGet),
  POST: honoHandler(marketplaceTemplates.onRequestPost),
})
registerRoute(templatesRouter, "/templates/:id", { DELETE: honoHandler(template.onRequestDelete) })
registerRoute(templatesRouter, "/templates", {
  GET: honoHandler(templates.onRequestGet),
  POST: honoHandler(templates.onRequestPost),
})

