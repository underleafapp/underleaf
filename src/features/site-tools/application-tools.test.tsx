import { act, cleanup, render, waitFor } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { agentRuntime } from "./runtime"

const mocks = vi.hoisted(() => ({
  execute: vi.fn(), cancel: vi.fn(), dispose: vi.fn(), register: vi.fn(), fileCancel: vi.fn(), fileDispose: vi.fn(),
  navigate: vi.fn(),
}))
vi.mock("@tanstack/react-router", () => ({ useNavigate: () => mocks.navigate }))
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ loading: false, effectiveUserId: "test" }) }))
vi.mock("@/components/command-menu-context", () => ({ useRegisterCommands: mocks.register }))
vi.mock("./application-adapter", () => ({ createApplicationToolPort: () => ({}) }))
vi.mock("./application-service", () => ({ createApplicationToolService: () => ({ execute: mocks.execute, cancel: mocks.cancel, dispose: mocks.dispose }) }))
vi.mock("./application-definitions", () => ({ APPLICATION_TOOL_DEFINITIONS: [{ name: "listDocuments", description: "List", inputSchema: { type: "object" }, annotations: { readOnlyHint: true } }] }))
vi.mock("./file-tools", () => ({ FILE_TOOL_DEFINITIONS: [], createFileToolService: () => ({ execute: vi.fn(), cancel: mocks.fileCancel, dispose: mocks.fileDispose }) }))
vi.mock("./model-context", () => ({ getTopLevelModelContext: () => null, getDirectAgentConnectionUrl: () => null }))

import { ApplicationTools } from "./application-tools"

afterEach(() => { cleanup(); vi.clearAllMocks() })

describe("headless application integration", () => {
  it("offers Stop in the command palette during app work and revokes tools on unmount", async () => {
    let finish!: (value: unknown) => void
    mocks.execute.mockImplementation(() => new Promise((resolve) => { finish = resolve }))
    const { container, unmount } = render(<ApplicationTools />)
    expect(container).toBeEmptyDOMElement()
    let pending!: Promise<unknown>
    act(() => { pending = agentRuntime.execute("listDocuments", {}) })
    await waitFor(() => expect(mocks.register.mock.calls.at(-1)?.[1][0]).toMatchObject({ id: "stop-external-agent-work", disabled: false }))
    act(() => mocks.register.mock.calls.at(-1)![1][0].onSelect())
    expect(mocks.cancel).toHaveBeenCalledOnce()
    expect(mocks.fileCancel).toHaveBeenCalledOnce()
    await act(async () => { finish({ success: true }); await pending })
    expect(mocks.register.mock.calls.at(-1)?.[1][0].disabled).toBe(true)
    unmount()
    expect(agentRuntime.getDefinitions()).toEqual([])
    expect(mocks.dispose).toHaveBeenCalledOnce()
    expect(mocks.fileDispose).toHaveBeenCalledOnce()
  })
})
