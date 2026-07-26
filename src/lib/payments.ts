import { getApiUrl } from "@/lib/api-url"

interface CheckoutResponse {
  checkout_url: string
  session_id: string
}

interface PortalResponse {
  portal_url: string
}

interface DocxExportResponse {
  allowed: boolean
  remaining: number
}

export async function createCheckoutSession(plan: "monthly" | "quarterly"): Promise<string> {
  const res = await fetch(getApiUrl("/api/payments/create-checkout"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ plan }),
  })
  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    throw new Error(body.error || "Failed to create checkout session")
  }
  const data = (await res.json()) as CheckoutResponse
  return data.checkout_url
}

export async function createPortalSession(): Promise<string> {
  const res = await fetch(getApiUrl("/api/payments/portal"), {
    method: "POST",
  })
  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    throw new Error(body.error || "Failed to create portal session")
  }
  const data = (await res.json()) as PortalResponse
  return data.portal_url
}

export async function checkDocxExport(): Promise<DocxExportResponse> {
  const res = await fetch(getApiUrl("/api/exports/docx"), {
    method: "POST",
  })
  if (!res.ok) return { allowed: false, remaining: 0 }
  return res.json() as Promise<DocxExportResponse>
}
