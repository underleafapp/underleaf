import { describe, expect, it, vi } from "vitest"
import { createAgentRuntime, type LiveEditorBinding } from "./runtime"

function editor(): LiveEditorBinding {
  return {
    isCurrent: () => true,
    port: {} as LiveEditorBinding["port"],
    service: { execute: vi.fn(async (toolName) => ({ success: true, toolName } as never)), cancel: vi.fn(), dispose: vi.fn(), subscribe: () => () => {}, getActivity: () => null },
  }
}

describe("shared external-agent runtime", () => {
  it("advertises only loaded editor tools, and stale cleanup cannot revoke its replacement", async () => {
    const runtime = createAgentRuntime()
    expect(runtime.getDefinitions()).toEqual([])
    const first = editor()
    const release = runtime.bindEditor(first)
    const next = editor()
    runtime.bindEditor(next)
    release()
    expect(runtime.getDefinitions()).toHaveLength(6)
    await runtime.execute("readDocument", { offset: 0 })
    expect(next.service.execute).toHaveBeenCalledWith("readDocument", { offset: 0 }, undefined)
    expect(first.service.execute).not.toHaveBeenCalled()
    next.isCurrent = () => false
    expect(runtime.getDefinitions()).toEqual([])
    await expect(runtime.execute("readDocument", {})).resolves.toMatchObject({ error: { code: "TOOL_UNAVAILABLE" } })
  })

  it("keeps app tools through editor unmount and forwards cancellation to both services", async () => {
    const runtime = createAgentRuntime()
    const application = { definitions: [{ name: "listDocuments", description: "List", inputSchema: {}, annotations: { readOnlyHint: true } }], execute: vi.fn(async () => ({ success: true })), cancel: vi.fn() }
    const releaseApp = runtime.bindApplication(application)
    const binding = editor()
    const releaseEditor = runtime.bindEditor(binding)
    runtime.cancel()
    expect(binding.service.cancel).toHaveBeenCalledOnce()
    expect(application.cancel).toHaveBeenCalledOnce()
    releaseEditor()
    expect(runtime.getDefinitions().map((tool) => tool.name)).toEqual(["listDocuments"])
    const signal = new AbortController().signal
    await runtime.execute("listDocuments", {}, signal)
    expect(application.execute).toHaveBeenCalledWith("listDocuments", {}, signal)
    releaseApp()
    await expect(runtime.execute("listDocuments", {})).resolves.toMatchObject({ error: { code: "UNKNOWN_TOOL" } })
  })

  it("rejects aborted calls before invoking an application service", async () => {
    const runtime = createAgentRuntime()
    const execute = vi.fn()
    runtime.bindApplication({ definitions: [{ name: "createDocument", description: "Create", inputSchema: {}, annotations: { readOnlyHint: false } }], execute })
    const controller = new AbortController()
    controller.abort()
    await expect(runtime.execute("createDocument", {}, controller.signal)).rejects.toMatchObject({ name: "AbortError" })
    expect(execute).not.toHaveBeenCalled()
  })

  it("prevents simultaneous route-changing operations across transports", async () => {
    const runtime = createAgentRuntime()
    let finish!: (value: unknown) => void
    const execute = vi.fn(() => new Promise((resolve) => { finish = resolve }))
    runtime.bindApplication({ definitions: ["createDocument", "openDocument"].map((name) => ({ name, description: name, inputSchema: {}, annotations: { readOnlyHint: false } })), execute })
    const pending = runtime.execute("createDocument", {})
    expect(runtime.isRunning()).toBe(true)
    await expect(runtime.execute("openDocument", {})).resolves.toMatchObject({ error: { code: "BUSY" } })
    expect(execute).toHaveBeenCalledOnce()
    finish({ success: true })
    await pending
    expect(runtime.isRunning()).toBe(false)
  })
})
