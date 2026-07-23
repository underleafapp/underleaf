import { useState, useCallback, useEffect } from "react"

const DB_NAME = "underleaf-keys"
const DB_VERSION = 1

function openKeyDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains("keys")) {
        db.createObjectStore("keys")
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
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
  const db = await openKeyDB()
  const encrypted = await encrypt(key)
  db.transaction("keys", "readwrite").objectStore("keys").put(encrypted, provider)
  db.close()
}

export async function getApiKey(provider: "gemini" | "openai"): Promise<string | null> {
  const db = await openKeyDB()
  const stored: { iv: string; ciphertext: string } | undefined = await new Promise((resolve, reject) => {
    const req = db.transaction("keys", "readonly").objectStore("keys").get(provider)
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
  db.close()
  if (!stored) return null
  try {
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
  const db = await openKeyDB()
  db.transaction("keys", "readwrite").objectStore("keys").delete(provider)
  db.close()
}

export async function clearAllApiKeys(): Promise<void> {
  const db = await openKeyDB()
  db.transaction("keys", "readwrite").objectStore("keys").clear()
  db.close()
}

export function useApiKeys() {
  const [keys, setKeys] = useState<{ gemini: string | null; openai: string | null }>({
    gemini: null,
    openai: null,
  })
  const [isLoaded, setIsLoaded] = useState(false)

  const loadKeys = useCallback(async () => {
    const gemini = await getApiKey("gemini")
    const openai = await getApiKey("openai")
    setKeys({ gemini, openai })
    setIsLoaded(true)
  }, [])

  useEffect(() => {
    loadKeys()
  }, [loadKeys])

  const setKey = useCallback(async (provider: "gemini" | "openai", key: string) => {
    await setApiKey(provider, key)
    setKeys((prev) => ({ ...prev, [provider]: key }))
  }, [])

  const clearKey = useCallback(async (provider: "gemini" | "openai") => {
    await clearApiKey(provider)
    setKeys((prev) => ({ ...prev, [provider]: null }))
  }, [])

  return {
    geminiApiKey: keys.gemini,
    openAiApiKey: keys.openai,
    isLoaded,
    setKey,
    clearKey,
    reload: loadKeys,
  }
}
