import { handleTemplateDelete } from "../templates/[id]"
import { handleTemplateList, handleTemplateSave } from "../templates/index"
import {
  handleMarketplaceTemplateDelete,
  handleMarketplaceTemplateGet,
  handleMarketplaceTemplateUpdate,
} from "../templates/marketplace/[id]/index"
import { handleMarketplaceList, handleMarketplacePublish } from "../templates/marketplace/index"
import { handleMarketplaceUpvote } from "../templates/marketplace/[id]/upvote"
import { createRouter, registerRoute, withDatabase } from "./route"

export const templatesRouter = createRouter()

const templateList = withDatabase<Parameters<typeof handleTemplateList>[1]>(
  ({ request, env, sessionUser, logger }) => handleTemplateList(request, env, sessionUser, logger),
)

const templateSave = withDatabase<Parameters<typeof handleTemplateSave>[1]>(
  ({ request, env, sessionUser, logger }) => handleTemplateSave(request, env, sessionUser, logger),
)

const templateDelete = withDatabase<Parameters<typeof handleTemplateDelete>[1]>(
  ({ request, env, param, sessionUser, logger }) => handleTemplateDelete(request, env, param("id"), sessionUser, logger),
)

const marketplaceList = withDatabase<Parameters<typeof handleMarketplaceList>[1]>(
  ({ request, env, logger, sessionUser }) => handleMarketplaceList(request, env, logger, sessionUser),
)

const marketplaceTemplateGet = withDatabase<Parameters<typeof handleMarketplaceTemplateGet>[1]>(
  ({ request, env, param, sessionUser, logger }) => handleMarketplaceTemplateGet(request, env, param("id"), sessionUser, logger),
)

const marketplaceTemplateUpdate = withDatabase<Parameters<typeof handleMarketplaceTemplateUpdate>[1]>(
  ({ request, env, param, sessionUser, logger }) => handleMarketplaceTemplateUpdate(request, env, param("id"), sessionUser, logger),
)

const marketplaceTemplateDelete = withDatabase<Parameters<typeof handleMarketplaceTemplateDelete>[1]>(
  ({ request, env, param, sessionUser, logger }) => handleMarketplaceTemplateDelete(request, env, param("id"), sessionUser, logger),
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
  PUT: marketplaceTemplateUpdate,
  DELETE: marketplaceTemplateDelete,
})
registerRoute(templatesRouter, "/templates/marketplace", {
  GET: marketplaceList,
  POST: marketplacePublish,
})
registerRoute(templatesRouter, "/templates/:id", { DELETE: templateDelete })
registerRoute(templatesRouter, "/templates", {
  GET: templateList,
  POST: templateSave,
})
