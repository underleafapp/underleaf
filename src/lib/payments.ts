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

export async function createCheckoutSession(plan: "monthly"): Promise<string> {
  const res = await fetch(getApiUrl("/api/payments/create-checkout"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ plan }),
  })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) {
    throw new Error(body.error || "Failed to create checkout session")
  }
  return (body as CheckoutResponse).checkout_url
}

export async function createPortalSession(): Promise<string> {
  const res = await fetch(getApiUrl("/api/payments/portal"), {
    method: "POST",
    credentials: "include",
  })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) {
    throw new Error(body.error || "Failed to create portal session")
  }
  return (body as PortalResponse).portal_url
}

export async function checkDocxExport(): Promise<DocxExportResponse> {
  const res = await fetch(getApiUrl("/api/exports/docx"), {
    method: "POST",
    credentials: "include",
  })
  if (!res.ok) return { allowed: false, remaining: 0 }
  return res.json().catch(() => ({ allowed: false, remaining: 0 })) as Promise<DocxExportResponse>
}
