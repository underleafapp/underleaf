import { isLocalMode } from "./product-mode"
import { apiClient, ApiError } from "@/lib/api-client"
import type { CheckoutResponse, DocxExportResponse, PortalResponse } from "@/lib/api-client"

export async function createCheckoutSession(plan: "monthly"): Promise<string> {
  let body: CheckoutResponse
  try {
    body = await apiClient.payments.createCheckout(plan)
  } catch (error) {
    if (error instanceof ApiError && error.code === "MALFORMED_RESPONSE") {
      throw new Error("Invalid checkout response from server", { cause: error })
    }
    if (error instanceof ApiError && error.message.startsWith("Request failed")) {
      throw new Error("Failed to create checkout session")
    }
    throw error
  }
  const checkoutUrl = body.checkout_url
  if (!checkoutUrl || typeof checkoutUrl !== "string") {
    throw new Error("Invalid checkout response from server")
  }
  return checkoutUrl
}

export async function createPortalSession(): Promise<string> {
  let body: PortalResponse
  try {
    body = await apiClient.payments.createPortal()
  } catch (error) {
    if (error instanceof ApiError && error.code === "MALFORMED_RESPONSE") {
      throw new Error("Invalid portal response from server", { cause: error })
    }
    if (error instanceof ApiError && error.message.startsWith("Request failed")) {
      throw new Error("Failed to create portal session")
    }
    throw error
  }
  const portalUrl = body.portal_url
  if (!portalUrl || typeof portalUrl !== "string") {
    throw new Error("Invalid portal response from server")
  }
  return portalUrl
}

export async function checkDocxExport(): Promise<DocxExportResponse> {
  // Local files export on this machine, so the cloud's weekly quota doesn't apply.
  if (isLocalMode()) return { allowed: true, remaining: Number.MAX_SAFE_INTEGER }
  try {
    return await apiClient.exports.docx()
  } catch (error) {
    // A server response (including malformed JSON) means the export is not
    // available right now. Preserve network failures so callers can surface
    // connectivity issues and retry intentionally.
    if ((error instanceof ApiError && error.code !== "NETWORK_ERROR") || error instanceof SyntaxError) {
      return { allowed: false, remaining: 0 }
    }
    throw error
  }
}
