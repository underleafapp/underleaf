import { getSessionUser, type User } from "../utils/auth"
import { getCorsHeaders } from "../utils/response"
import type { ApiEnv, PaymentsEnv } from "../types/environment"
import { getLogger } from "../types/context"
import {
  createDodoClient,
  dodoCustomerListResponseSchema,
  dodoPortalResponseSchema,
  readDodoJson,
} from "./dodo-client"
import type { Logger } from "../utils/logger"

type Env = ApiEnv & PaymentsEnv

export const onRequestOptions: PagesFunction<Env> = async (context) => {
  return new Response(null, { headers: getCorsHeaders(context.request.headers.get("Origin")) })
}

export async function handlePortal(
  request: Request,
  env: Env,
  sessionUser: { user: User } | null,
  logger: Logger,
): Promise<Response> {
  const cors = getCorsHeaders(request.headers.get("Origin"))
  try {
    if (!sessionUser) {
      return new Response(JSON.stringify({ error: "Not authenticated" }), {
        status: 401,
        headers: { "Content-Type": "application/json", ...cors },
      })
    }

    if (!env.DODO_API_KEY) {
      logger.error("DODO_API_KEY not configured")
      return new Response(JSON.stringify({ error: "Payment service not configured" }), {
        status: 500,
        headers: { "Content-Type": "application/json", ...cors },
      })
    }

    const user = sessionUser.user
    let dodoCustomerId: string | null = user.dodo_customer_id || null

    if (!dodoCustomerId) {
      const sub = await env.DB.prepare(
        "SELECT dodo_customer_id FROM subscriptions WHERE user_id = ? AND dodo_customer_id IS NOT NULL AND dodo_customer_id != '' ORDER BY CASE WHEN status = 'active' THEN 0 ELSE 1 END, created_at DESC LIMIT 1"
      ).bind(user.id).first<{ dodo_customer_id: string }>().catch(() => null)
      dodoCustomerId = sub?.dodo_customer_id || null

      if (dodoCustomerId) {
        await env.DB.prepare(
          "UPDATE users SET dodo_customer_id = ?, updated_at = ? WHERE id = ?"
        ).bind(dodoCustomerId, Date.now(), user.id).run().catch((err) => {
          logger.warn("Failed to sync dodo_customer_id from subscription to user", { error: err })
        })
      }
    }

    const dodo = createDodoClient(env)
    if (!dodo) {
      logger.error("DODO_API_KEY not configured")
      return new Response(JSON.stringify({ error: "Payment service not configured" }), {
        status: 500,
        headers: { "Content-Type": "application/json", ...cors },
      })
    }

    const lookupCustomerByEmail = async (): Promise<string | null> => {
      try {
        const listRes = await dodo.listCustomersByEmail(user.email)
        if (listRes.ok) {
          const list = await readDodoJson(listRes, dodoCustomerListResponseSchema)
          if (list.items?.length) {
            const resolvedId = list.items[0].customer_id
            await env.DB.prepare(
              "UPDATE users SET dodo_customer_id = ?, updated_at = ? WHERE id = ?"
            ).bind(resolvedId, Date.now(), user.id).run().catch(() => null)
            return resolvedId
          }
        }
      } catch (err) {
        logger.warn("Customer lookup by email failed", { error: err })
      }
      return null
    }

    if (!dodoCustomerId) {
      dodoCustomerId = await lookupCustomerByEmail()
    }

    if (!dodoCustomerId) {
      return new Response(JSON.stringify({ error: "No Dodo customer ID found" }), {
        status: 400,
        headers: { "Content-Type": "application/json", ...cors },
      })
    }

    const frontendUrl = env.FRONTEND_URL || `${new URL(request.url).protocol}//${new URL(request.url).host}`
    const settingsReturnUrl = `${frontendUrl}/settings`

    const createPortalFetch = (custId: string) => dodo.createPortalSession(custId, settingsReturnUrl)

    let dodoRes = await createPortalFetch(dodoCustomerId)

    if (!dodoRes.ok && dodoRes.status === 404) {
      // Possible stale customer ID in Dodo Payments
      const errText = await dodoRes.text()
      let isStaleCustomer = false
      try {
        const err = JSON.parse(errText) as { code?: string; message?: string }
        isStaleCustomer = err.code === "NOT_FOUND" || (err.message?.toLowerCase().includes("customer") ?? false)
      } catch {
        isStaleCustomer = false
      }

      if (isStaleCustomer) {
        logger.warn("Stale customer ID detected in portal, attempting email recovery", { customerId: dodoCustomerId })
        await env.DB.prepare("UPDATE users SET dodo_customer_id = NULL, updated_at = ? WHERE id = ?").bind(Date.now(), user.id).run().catch(() => null)
        const recoveredId = await lookupCustomerByEmail()
        if (recoveredId && recoveredId !== dodoCustomerId) {
          dodoCustomerId = recoveredId
          dodoRes = await createPortalFetch(dodoCustomerId)
        }
      }
    }

    if (!dodoRes.ok) {
      const errText = await dodoRes.text().catch(() => "Unknown error")
      logger.error("Dodo portal session failed", { status: dodoRes.status, error: errText })
      return new Response(JSON.stringify({ error: "Failed to create portal session" }), {
        status: 502,
        headers: { "Content-Type": "application/json", ...cors },
      })
    }

    const data = await readDodoJson(dodoRes, dodoPortalResponseSchema)

    if (!data.link) {
      logger.error("Dodo portal response missing link", { data })
      return new Response(JSON.stringify({ error: "Failed to create portal session" }), {
        status: 502,
        headers: { "Content-Type": "application/json", ...cors },
      })
    }

    return new Response(JSON.stringify({ portal_url: data.link }), {
      headers: { "Content-Type": "application/json", ...cors },
    })
  } catch (err) {
    logger.error("payments/portal failed", { error: err })
    return new Response(JSON.stringify({ error: "Internal server error" }), {
      status: 500,
      headers: { "Content-Type": "application/json", ...cors },
    })
  }
}

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const sessionUser = await getSessionUser(context.request, context.env)
  return handlePortal(context.request, context.env, sessionUser, getLogger(context))
}
