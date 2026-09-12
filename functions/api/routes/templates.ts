import * as template from "../templates/[id]"
import * as templates from "../templates/index"
import { handleMarketplaceTemplateGet } from "../templates/marketplace/[id]/index"
import * as marketplaceTemplate from "../templates/marketplace/[id]/index"
import { handleMarketplaceList, handleMarketplacePublish } from "../templates/marketplace/index"
import { handleMarketplaceUpvote } from "../templates/marketplace/[id]/upvote"
import { createRouter, honoHandler, registerRoute, withDatabase } from "./route"

export const templatesRouter = createRouter()

const marketplaceList = withDatabase<Parameters<typeof handleMarketplaceList>[1]>(
  ({ request, env, logger, sessionUser }) => handleMarketplaceList(request, env, logger, sessionUser),
)

const marketplaceTemplateGet = withDatabase<Parameters<typeof handleMarketplaceTemplateGet>[1]>(
  ({ request, env, param, sessionUser, logger }) => handleMarketplaceTemplateGet(request, env, param("id"), sessionUser, logger),
)

const marketplacePublish = withDatabase<Parameters<typeof handleMarketplacePublish>[1]>(
  ({ request, env, sessionUser, logger }) => handleMarketplacePublish(request, env, sessionUser, logger),
)

const marketplaceUpvote = withDatabase<Parameters<typeof handleMarketplaceUpvote>[1]>(
  ({ request, env, param, sessionUser, logger }) => handleMarketplaceUpvote(request, env, param("id"), sessionUser, logger),
)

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
