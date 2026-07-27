import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"
import {
  setApiKey,
  getApiKey,
  hasApiKey,
  clearApiKey,
  clearAllApiKeys,
} from "./api-key-storage"

async function makeKey(): Promise<CryptoKey> {
  return crypto.subtle.generateKey(
    { name: "AES-GCM", length: 256 },
    true,
    ["encrypt", "decrypt"]
  )
}

beforeEach(() => {
  localStorage.clear()
})

afterEach(() => {
  localStorage.clear()
  vi.restoreAllMocks()
})

const subtleAvailable = typeof crypto !== "undefined" && !!crypto.subtle

describe.runIf(subtleAvailable)("api-key-storage", () => {
  let realKey: CryptoKey

  beforeEach(async () => {
    realKey = await makeKey()
    vi.spyOn(crypto.subtle, "importKey").mockResolvedValue(realKey)
    vi.spyOn(crypto.subtle, "deriveKey").mockResolvedValue(realKey)
  })

  it("stores and retrieves an API key", async () => {
    await setApiKey("openai", "sk-abc123")
    const retrieved = await getApiKey("openai")
    expect(retrieved).toBe("sk-abc123")
  })

  it("returns null for missing key", async () => {
    const retrieved = await getApiKey("gemini")
    expect(retrieved).toBeNull()
  })

  it("hasApiKey returns true when key exists", async () => {
    await setApiKey("gemini", "gemini-key-123")
    expect(await hasApiKey("gemini")).toBe(true)
  })

  it("hasApiKey returns false when key does not exist", async () => {
    expect(await hasApiKey("openai")).toBe(false)
  })

  it("clears a single key", async () => {
    await setApiKey("openai", "sk-abc")
    expect(await hasApiKey("openai")).toBe(true)
    await clearApiKey("openai")
    expect(await hasApiKey("openai")).toBe(false)
  })

  it("clears all keys", async () => {
    await setApiKey("gemini", "gk-1")
    await setApiKey("openai", "sk-1")
    await clearAllApiKeys()
    expect(await hasApiKey("gemini")).toBe(false)
    expect(await hasApiKey("openai")).toBe(false)
  })

  it("keys are isolated per provider", async () => {
    await setApiKey("gemini", "gemini-only")
    expect(await getApiKey("openai")).toBeNull()
    expect(await getApiKey("gemini")).toBe("gemini-only")
  })

  it("overwrites existing key", async () => {
    await setApiKey("openai", "sk-first")
    await setApiKey("openai", "sk-second")
    expect(await getApiKey("openai")).toBe("sk-second")
  })
})

describe("api-key-storage (CRUD without crypto)", () => {
  it("getApiKey returns null for missing provider", async () => {
    expect(await getApiKey("gemini")).toBeNull()
  })

  it("getApiKey returns null when storage is corrupted", async () => {
    localStorage.setItem("underleaf_key_gemini", "not-json")
    expect(await getApiKey("gemini")).toBeNull()
  })

  it("clearApiKey does not throw for missing key", async () => {
    await expect(clearApiKey("gemini")).resolves.not.toThrow()
  })

  it("clearAllApiKeys does not throw on empty store", async () => {
    await expect(clearAllApiKeys()).resolves.not.toThrow()
  })

  it("hasApiKey returns false when no keys stored", async () => {
    expect(await hasApiKey("openai")).toBe(false)
  })
})
