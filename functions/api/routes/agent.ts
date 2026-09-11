import * as agent from "../agent/index"
import * as cancel from "../agent/[sessionId]/turns/[turnId]/cancel"
import * as steer from "../agent/[sessionId]/turns/[turnId]/steer"
import { createRouter, honoHandler, registerRoute } from "./route"

export const agentRouter = createRouter()

registerRoute(agentRouter, "/agent/:sessionId/turns/:turnId/cancel", { POST: honoHandler(cancel.onRequestPost) })
registerRoute(agentRouter, "/agent/:sessionId/turns/:turnId/steer", { POST: honoHandler(steer.onRequestPost) })
registerRoute(agentRouter, "/agent", { POST: honoHandler(agent.onRequestPost) })

