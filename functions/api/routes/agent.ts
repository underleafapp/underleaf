import * as agent from "../agent/index"
import * as cancel from "../agent/[sessionId]/turns/[turnId]/cancel"
import * as steer from "../agent/[sessionId]/turns/[turnId]/steer"
import {
  handleAgentCapabilities,
  handleAgentDocumentList,
  handleAgentDocumentOperations,
  handleAgentDocumentRead,
  handleAgentOperationReceipt,
} from "../agent/cloud-routes"
import {
  handleAgentDocumentCreate,
  handleAgentDocumentDelete,
  handleAgentDocumentLifecycleAction,
} from "../agent/cloud-lifecycle-routes"
import type { CloudDocumentLifecycleEnv } from "../agent/cloud-lifecycle"
import { handleChangeFeed } from "../agent/change-feed"
import { createRouter, honoHandler, registerRoute, withDatabaseAndStorage } from "./route"
import type { ApiEnv } from "../types/environment"
import type { CloudDocumentEnv } from "../agent/cloud-repository"
import { withDatabase } from "./route"

export const agentRouter = createRouter()

const capabilities = withDatabase<ApiEnv>(({ request, sessionUser }) => handleAgentCapabilities(request, sessionUser))
const changes = withDatabase<ApiEnv>(({ request, env, sessionUser, logger }) => handleChangeFeed(request, env, sessionUser, logger))
const documents = withDatabaseAndStorage<CloudDocumentEnv>(({ request, env, sessionUser, logger }) => (
  handleAgentDocumentList(request, env, sessionUser, logger)
))
const documentCreate = withDatabaseAndStorage<CloudDocumentLifecycleEnv>(({ request, env, sessionUser, logger }) => (
  handleAgentDocumentCreate(request, env, sessionUser, logger)
))
const documentLifecycleAction = (action: "rename" | "duplicate" | "star" | "trash" | "restore") =>
  withDatabaseAndStorage<CloudDocumentLifecycleEnv>(({ request, env, param, sessionUser, logger }) => (
    handleAgentDocumentLifecycleAction(request, env, param("id"), action, sessionUser, logger)
  ))
const documentDelete = withDatabaseAndStorage<CloudDocumentLifecycleEnv>(({ request, env, param, sessionUser, logger }) => (
  handleAgentDocumentDelete(request, env, param("id"), sessionUser, logger)
))
const documentRead = withDatabaseAndStorage<CloudDocumentEnv>(({ request, env, param, sessionUser, logger }) => (
  handleAgentDocumentRead(request, env, param("id"), sessionUser, logger)
))
const documentOperations = withDatabaseAndStorage<CloudDocumentEnv>(({ request, env, param, sessionUser, logger }) => (
  handleAgentDocumentOperations(request, env, param("id"), sessionUser, logger)
))
const operationReceipt = withDatabaseAndStorage<CloudDocumentEnv>(({ request, env, param, sessionUser }) => (
  handleAgentOperationReceipt(request, env, param("operationId"), sessionUser)
))

registerRoute(agentRouter, "/agent/capabilities", { GET: capabilities })
registerRoute(agentRouter, "/agent/documents", { GET: documents, POST: documentCreate })
registerRoute(agentRouter, "/agent/documents/:id/rename", { POST: documentLifecycleAction("rename") })
registerRoute(agentRouter, "/agent/documents/:id/duplicate", { POST: documentLifecycleAction("duplicate") })
registerRoute(agentRouter, "/agent/documents/:id/star", { POST: documentLifecycleAction("star") })
registerRoute(agentRouter, "/agent/documents/:id/trash", { POST: documentLifecycleAction("trash") })
registerRoute(agentRouter, "/agent/documents/:id/restore", { POST: documentLifecycleAction("restore") })
registerRoute(agentRouter, "/agent/documents/:id", { GET: documentRead, DELETE: documentDelete })
registerRoute(agentRouter, "/agent/documents/:id/operations", { POST: documentOperations })
registerRoute(agentRouter, "/agent/operations/:operationId", { GET: operationReceipt })
registerRoute(agentRouter, "/changes", { GET: changes })

registerRoute(agentRouter, "/agent/:sessionId/turns/:turnId/cancel", { POST: honoHandler(cancel.onRequestPost) })
registerRoute(agentRouter, "/agent/:sessionId/turns/:turnId/steer", { POST: honoHandler(steer.onRequestPost) })
registerRoute(agentRouter, "/agent", { POST: honoHandler(agent.onRequestPost) })
