function decodeBase64(str: string): ArrayBuffer | null {
  try {
    const binaryStr = atob(str)
    const bytes = new Uint8Array(binaryStr.length)
    for (let i = 0; i < binaryStr.length; i++) {
      bytes[i] = binaryStr.charCodeAt(i)
    }
    return bytes.buffer
  } catch {
    return null
  }
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let result = 0
  for (let i = 0; i < a.length; i++) {
    result |= a.charCodeAt(i) ^ b.charCodeAt(i)
  }
  return result === 0
}

/** Verify a Dodo signed delivery without parsing or mutating its payload. */
export async function verifyWebhook(
  rawBody: string,
  webhookId: string | null,
  webhookTimestamp: string | null,
  webhookSignature: string | null,
  secret: string,
): Promise<boolean> {
  if (!webhookId || !webhookTimestamp || !webhookSignature || !secret) return false

  const ts = Number(webhookTimestamp)
  if (!Number.isFinite(ts)) return false

  const tsMillis = ts < 1_000_000_000_000 ? ts * 1000 : ts
  if (Math.abs(Date.now() - tsMillis) > 5 * 60 * 1000) return false

  const signedContent = `${webhookId}.${webhookTimestamp}.${rawBody}`
  const rawKey = secret.startsWith("whsec_") ? secret.slice(6) : secret
  const keyBytes = decodeBase64(rawKey)
  if (!keyBytes) return false

  try {
    const encoder = new TextEncoder()
    const key = await crypto.subtle.importKey(
      "raw",
      keyBytes,
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    )
    const signatureBytes = await crypto.subtle.sign("HMAC", key, encoder.encode(signedContent))
    const computedSignature = btoa(String.fromCharCode(...new Uint8Array(signatureBytes)))
    const expectedSignatures = webhookSignature.split(" ").map((signature) => {
      const parts = signature.split(",")
      return parts.length === 2 ? parts[1] : null
    }).filter(Boolean) as string[]

    return expectedSignatures.some((signature) => constantTimeEqual(signature, computedSignature))
  } catch {
    return false
  }
}
