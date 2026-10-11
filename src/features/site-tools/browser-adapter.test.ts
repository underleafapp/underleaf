import { describe, expect, it, vi } from "vitest"

import { DOCUMENT_TOOL_DEFINITIONS } from "./definitions"
import { registerWebMCPDocumentTools, type WebMCPModelContext, type WebMCPTool } from "./browser-adapter"
import { getTopLevelModelContext } from "./model-context"
import type { DocumentToolService } from "./types"

function makeService(): DocumentToolService {
  return {
    execute: vi.fn(async (toolName) => ({ success: true, toolName } as const)),
    subscribe: () => () => undefined,
    getActivity: () => null,
    cancel: vi.fn(),
    dispose: vi.fn(),
  }
}

function makeTarget() {
  const tools = new Map<string, WebMCPTool>()
  const target: WebMCPModelContext = {
    registerTool: vi.fn((tool) => { tools.set(tool.name, tool) }),
    unregisterTool: vi.fn((name) => { tools.delete(name) }),
  }
  return { target, tools }
}

describe("WebMCP document adapter", () => {
  it("registers only the guarded document tools with read-only hints and unregisters on cleanup", async () => {
    const service = makeService()
    const { target, tools } = makeTarget()
    const registration = registerWebMCPDocumentTools(service, target)
    expect(await registration.ready).toEqual({ supported: true })
    expect([...tools.keys()]).toEqual(DOCUMENT_TOOL_DEFINITIONS.map((definition) => definition.name))
    expect(tools.get("getDocumentContext")?.annotations.readOnlyHint).toBe(true)
    expect(tools.get("applyDocumentChanges")?.annotations.readOnlyHint).toBe(false)

    const retainedRead = tools.get("getDocumentContext")!
    await expect(retainedRead.execute({})).resolves.toMatchObject({ success: true, toolName: "getDocumentContext" })
    expect(service.execute).toHaveBeenCalledWith("getDocumentContext", {})

    await registration.dispose()
    expect(tools.size).toBe(0)
    await expect(retainedRead.execute({})).resolves.toMatchObject({
      success: false,
      error: { code: "TOOL_UNAVAILABLE" },
    })
    expect(service.execute).toHaveBeenCalledTimes(1)
  })

  it("rolls back partial registration when a browser rejects a tool", async () => {
    const service = makeService()
    const { target, tools } = makeTarget()
    vi.mocked(target.registerTool).mockImplementation((tool) => {
      if (tool.name === "applyDocumentChanges") throw new Error("registration refused")
      tools.set(tool.name, tool)
    })

    const registration = registerWebMCPDocumentTools(service, target)
    await expect(registration.ready).resolves.toEqual({ supported: false, error: "registration refused" })
    expect(tools.size).toBe(0)
    expect(target.unregisterTool).toHaveBeenCalledWith("getDocumentContext")
    expect(target.unregisterTool).toHaveBeenCalledWith("readDocument")
  })

  it("serializes delayed cleanup before a new same-name registration", async () => {
    const service = makeService()
    const tools = new Map<string, WebMCPTool>()
    const events: string[] = []
    let releaseFirst!: () => void
    let markFirstStarted!: () => void
    let call = 0
    let oldTool: WebMCPTool | undefined
    const firstStarted = new Promise<void>((resolve) => { markFirstStarted = resolve })
    const firstRegistration = new Promise<void>((resolve) => { releaseFirst = resolve })
    const target: WebMCPModelContext = {
      registerTool: vi.fn(async (tool) => {
        call += 1
        if (call === 1) oldTool = tool
        if (call === 1) {
          markFirstStarted()
          await firstRegistration
        }
        events.push(`register:${tool.name}`)
        tools.set(tool.name, tool)
      }),
      unregisterTool: vi.fn(async (name) => {
        events.push(`unregister:${name}`)
        tools.delete(name)
      }),
    }

    const oldRegistration = registerWebMCPDocumentTools(service, target)
    await firstStarted
    const cleanup = oldRegistration.dispose()
    const nextRegistration = registerWebMCPDocumentTools(service, target)
    releaseFirst()

    await oldRegistration.ready
    await cleanup
    await expect(nextRegistration.ready).resolves.toEqual({ supported: true })
    expect(events[0]).toBe("register:getDocumentContext")
    expect(events[1]).toBe("unregister:getDocumentContext")
    expect([...tools.keys()]).toEqual(DOCUMENT_TOOL_DEFINITIONS.map((definition) => definition.name))
    await expect(oldTool!.execute({})).resolves.toMatchObject({ success: false, error: { code: "TOOL_UNAVAILABLE" } })
    await nextRegistration.dispose()
  })

  it("requires only registration support and a top-level document", () => {
    const target = makeTarget().target
    const pageDocument = { modelContext: target } as unknown as Document
    const topWindow = { top: null } as unknown as Window
    Object.defineProperty(topWindow, "top", { value: topWindow })
    expect(getTopLevelModelContext(pageDocument, topWindow)).toBe(target)

    const childWindow = { top: {} } as unknown as Window
    expect(getTopLevelModelContext(pageDocument, childWindow)).toBeNull()
    expect(getTopLevelModelContext({ modelContext: { registerTool: vi.fn() } } as unknown as Document, topWindow)).not.toBeNull()
    expect(getTopLevelModelContext({ modelContext: {} } as unknown as Document, topWindow)).toBeNull()
  })

  it("rebinds dormant tools to the next document without duplicate registration", async () => {
    const service = makeService()
    const tools = new Map<string, WebMCPTool>()
    const target: WebMCPModelContext = { registerTool: vi.fn((tool) => { tools.set(tool.name, tool) }) }
    const registration = registerWebMCPDocumentTools(service, target)
    await expect(registration.ready).resolves.toEqual({ supported: true })
    const retained = tools.get("getDocumentContext")!

    await registration.dispose()
    await expect(retained.execute({})).resolves.toMatchObject({ success: false, error: { code: "TOOL_UNAVAILABLE" } })
    const nextService = makeService()
    const reconnect = registerWebMCPDocumentTools(nextService, target)
    await expect(reconnect.ready).resolves.toEqual({ supported: true })
    await expect(retained.execute({})).resolves.toMatchObject({ success: true })
    expect(nextService.execute).toHaveBeenCalledOnce()
    expect(service.execute).not.toHaveBeenCalled()
    expect(target.registerTool).toHaveBeenCalledTimes(DOCUMENT_TOOL_DEFINITIONS.length)
    await registration.dispose()
    await expect(retained.execute({})).resolves.toMatchObject({ success: true })
    await reconnect.dispose()
    await expect(retained.execute({})).resolves.toMatchObject({ error: { code: "TOOL_UNAVAILABLE" } })
  })

  it("marks partial registration as requiring reload when the host cannot clean up", async () => {
    const service = makeService()
    const tools = new Map<string, WebMCPTool>()
    const target: WebMCPModelContext = {
      registerTool: vi.fn((tool) => {
        if (tool.name === "readDocument") throw new Error("duplicate tool")
        tools.set(tool.name, tool)
      }),
    }
    const registration = registerWebMCPDocumentTools(service, target)
    await expect(registration.ready).resolves.toMatchObject({ supported: false, error: "Reload this page to reconnect the document tools." })
    expect(tools.size).toBe(1)
    const reconnect = registerWebMCPDocumentTools(service, target)
    await expect(reconnect.ready).resolves.toMatchObject({ supported: false, error: "Reload this page to reconnect the document tools." })
    expect(target.registerTool).toHaveBeenCalledTimes(2)
  })

  it("uses a cleanup handle returned by hosts without unregisterTool", async () => {
    const service = makeService()
    const tools = new Map<string, WebMCPTool>()
    const target: WebMCPModelContext = {
      registerTool: vi.fn((tool) => {
        tools.set(tool.name, tool)
        return { unregister() { tools.delete(tool.name) } }
      }),
    }
    const registration = registerWebMCPDocumentTools(service, target)
    await expect(registration.ready).resolves.toEqual({ supported: true })
    await registration.dispose()
    expect(tools.size).toBe(0)
    const reconnect = registerWebMCPDocumentTools(service, target)
    await expect(reconnect.ready).resolves.toEqual({ supported: true })
    await reconnect.dispose()
  })

  it("requires reload after an asynchronous unregister failure", async () => {
    const service = makeService()
    const { target } = makeTarget()
    vi.mocked(target.unregisterTool!).mockRejectedValue(new Error("host detached"))
    const registration = registerWebMCPDocumentTools(service, target)
    await registration.ready
    await registration.dispose()
    const reconnect = registerWebMCPDocumentTools(service, target)
    await expect(reconnect.ready).resolves.toMatchObject({
      supported: false,
      error: "Reload this page to reconnect the document tools.",
    })
  })
})
