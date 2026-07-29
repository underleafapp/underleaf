import { useState, useEffect } from "react"
import { logger } from "@/lib/client-logger"

function storageKey(provider: string): string {
  return `underleaf_key_${provider}`
}

async function getEncryptionKey(): Promise<CryptoKey> {
  let salt = localStorage.getItem("underleaf_key_salt")
  if (!salt) {
    const bytes = crypto.getRandomValues(new Uint8Array(16))
    salt = btoa(String.fromCharCode(...bytes))
    localStorage.setItem("underleaf_key_salt", salt)
  }
  const saltBytes = Uint8Array.from(atob(salt), (c) => c.charCodeAt(0))
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode("underleaf-api-key-encryption"),
    "PBKDF2",
    false,
    ["deriveKey"],
  )
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: saltBytes, iterations: 100000, hash: "SHA-256" },
    keyMaterial,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  )
}

async function encrypt(plaintext: string): Promise<{ iv: string; ciphertext: string }> {
  const key = await getEncryptionKey()
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    new TextEncoder().encode(plaintext),
  )
  return {
    iv: btoa(String.fromCharCode(...iv)),
    ciphertext: btoa(String.fromCharCode(...new Uint8Array(encrypted))),
  }
}

async function decrypt(data: { iv: string; ciphertext: string }): Promise<string> {
  const key = await getEncryptionKey()
  const iv = Uint8Array.from(atob(data.iv), (c) => c.charCodeAt(0))
  const ciphertext = Uint8Array.from(atob(data.ciphertext), (c) => c.charCodeAt(0))
  const decrypted = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ciphertext)
  return new TextDecoder().decode(decrypted)
}

export async function setApiKey(provider: "gemini" | "openai", key: string): Promise<void> {
  try {
    const encrypted = await encrypt(key)
    localStorage.setItem(storageKey(provider), JSON.stringify(encrypted))
  } catch {}
}

export async function getApiKey(provider: "gemini" | "openai"): Promise<string | null> {
  const raw = localStorage.getItem(storageKey(provider))
  if (!raw) return null
  try {
    const stored = JSON.parse(raw) as { iv: string; ciphertext: string }
    return await decrypt(stored)
  } catch {
    return null
  }
}

export async function hasApiKey(provider: "gemini" | "openai"): Promise<boolean> {
  const key = await getApiKey(provider)
  return key !== null && key.length > 0
}

export async function clearApiKey(provider: "gemini" | "openai"): Promise<void> {
  try { localStorage.removeItem(storageKey(provider)) } catch {}
}

export async function clearAllApiKeys(): Promise<void> {
  try { localStorage.removeItem(storageKey("gemini")) } catch {}
  try { localStorage.removeItem(storageKey("openai")) } catch {}
}

// Module-level shared store so all useApiKeys() callers see the same state
let sharedKeys: { gemini: string | null; openai: string | null } = { gemini: null, openai: null }
let sharedLoaded = false
const listeners = new Set<() => void>()
let loadingPromise: Promise<void> | null = null

function notify() {
  listeners.forEach((l) => l())
}

async function loadFromDb() {
  if (loadingPromise) return loadingPromise
  loadingPromise = (async () => {
    try {
      const gemini = await getApiKey("gemini")
      const openai = await getApiKey("openai")
      sharedKeys = { gemini, openai }
    } catch (err) {
      logger.warn(`[api-key-storage] failed to load keys: ${err instanceof Error ? err.message : String(err)}`)
      sharedKeys = { gemini: null, openai: null }
    }
    sharedLoaded = true
    notify()
  })()
  return loadingPromise
}

export function useApiKeys() {
  const [, forceRender] = useState(0)

  useEffect(() => {
    if (!sharedLoaded) loadFromDb()
  }, [])

  useEffect(() => {
    const cb = () => forceRender((n) => n + 1)
    listeners.add(cb)
    return () => { listeners.delete(cb) }
  }, [])

  const setKey = async (provider: "gemini" | "openai", key: string) => {
    await setApiKey(provider, key)
    sharedKeys = { ...sharedKeys, [provider]: key }
    sharedLoaded = true
    notify()
  }

  const clearKey = async (provider: "gemini" | "openai") => {
    await clearApiKey(provider)
    sharedKeys = { ...sharedKeys, [provider]: null }
    notify()
  }

  return {
    geminiApiKey: sharedKeys.gemini,
    openAiApiKey: sharedKeys.openai,
    isLoaded: sharedLoaded,
    setKey,
    clearKey,
    reload: loadFromDb,
  }
}
