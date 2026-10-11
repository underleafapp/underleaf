import { useEffect, useMemo, useSyncExternalStore } from "react"
import { useNavigate } from "@tanstack/react-router"
import { useAuth } from "@/lib/auth"
import { createApplicationToolPort } from "./application-adapter"
import { createApplicationToolService } from "./application-service"
import { APPLICATION_TOOL_DEFINITIONS } from "./application-definitions"
import { registerWebMCPDocumentTools } from "./browser-adapter"
import { getDirectAgentConnectionUrl, getTopLevelModelContext } from "./model-context"
import { startDirectAgentConnection } from "./direct-connection"
import { agentRuntime } from "./runtime"
import { createFileToolService, FILE_TOOL_DEFINITIONS } from "./file-tools"
import { useRegisterCommands, type Command } from "@/components/command-menu-context"

/** App-wide tools survive document navigation; no visible panel is mounted. */
export function ApplicationTools() {
  const navigate = useNavigate()
  const { loading, effectiveUserId } = useAuth()
  const running = useSyncExternalStore(agentRuntime.subscribe, agentRuntime.isRunning, () => false)
  const commands = useMemo<Command[]>(() => [{ id: "stop-external-agent-work", label: "Stop external agent work", keywords: ["codex", "stop", "cancel", "external", "agent"], disabled: !running, onSelect: agentRuntime.cancel }], [running])
  useRegisterCommands("External agents", commands)
  useEffect(() => {
    if (loading) return
    let active = true
    const port = createApplicationToolPort(async (id) => {
      await navigate({ to: "/new", search: { draft: id } })
    })
    const application = createApplicationToolService(port)
    const files = createFileToolService(port)
    const definitions = [...APPLICATION_TOOL_DEFINITIONS, ...FILE_TOOL_DEFINITIONS]
    const service = {
      execute: (name: string, args?: unknown, signal?: AbortSignal) => FILE_TOOL_DEFINITIONS.some((tool) => tool.name === name) ? files.execute(name, args, signal) : application.execute(name, args, signal),
      cancel: () => { application.cancel(); files.cancel() },
    }
    const unbind = agentRuntime.bindApplication({ definitions, ...service })
    const registration = registerWebMCPDocumentTools(agentRuntime, getTopLevelModelContext(), () => active, definitions)
    const url = getDirectAgentConnectionUrl()
    const direct = url ? startDirectAgentConnection(agentRuntime, { url }) : null
    return () => {
      active = false
      direct?.dispose()
      unbind()
      void registration.dispose()
      application.dispose()
      files.dispose()
    }
  }, [loading, effectiveUserId, navigate])
  return null
}
