import { act, renderHook, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
const mocks = vi.hoisted(() => ({ upload: vi.fn(), desktop: vi.fn(() => false) }))
vi.mock("@/lib/upload-service", async original => ({ ...await original(), uploadWithRetry: mocks.upload }))
vi.mock("@/lib/desktop-env", () => ({ isDesktop: mocks.desktop }))
import { useUploadFile } from "./use-upload-file"
import { resetDocumentStore, useDocumentStore } from "@/editor/document/store"

beforeEach(() => {
  let sequence = 0
  vi.spyOn(crypto, "randomUUID").mockImplementation(() => `00000000-0000-4000-8000-${String(++sequence).padStart(12, "0")}`)
  resetDocumentStore(); useDocumentStore.setState({ id: "A" })
  mocks.upload.mockReset().mockResolvedValue({ url: "/api/uploads/image", contentType: "image/png" })
  mocks.desktop.mockReturnValue(false)
})
afterEach(() => vi.restoreAllMocks())

it("replacement uploads receive distinct valid client UUIDs even for one node", async () => {
  const hook = renderHook(() => useUploadFile("node-key"))
  const file = new File(["bytes"], "image.png", { type: "image/png" })
  act(() => hook.result.current.uploadFile(file))
  await waitFor(() => expect(hook.result.current.isUploading).toBe(false))
  act(() => hook.result.current.uploadFile(file))
  await waitFor(() => expect(hook.result.current.isUploading).toBe(false))
  const keys = mocks.upload.mock.calls.map(call => call[0])
  expect(keys).toHaveLength(2)
  for (const key of keys) expect(key).toMatch(/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i)
  expect(keys[0]).not.toBe(keys[1])
})

it("native editor uploads embed bytes without a cloud draft", async () => {
  mocks.desktop.mockReturnValue(true)
  const hook = renderHook(() => useUploadFile("node-key"))
  act(() => hook.result.current.uploadFile(new File(["bytes"], "image.png", { type: "image/png" })))
  await waitFor(() => expect(hook.result.current.uploadedFile?.url).toMatch(/^data:image\/png;base64,/))
  expect(mocks.upload).not.toHaveBeenCalled()
})
